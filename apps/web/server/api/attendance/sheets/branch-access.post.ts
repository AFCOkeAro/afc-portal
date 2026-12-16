import { z } from 'zod'
import {
  setBranchCookie,
  setZoneCookie,
  verifyAttendancePin,
  weeklyFetch,
} from '../../../utils/attendance-weekly'
import { throwValidation } from '../../../utils/portal'

const schema = z.object({
  branch: z.string().trim().min(1).optional(),
  /** Branch unique code (branches.code, e.g. OKE-ARO) — resolves the branch. */
  branch_code: z.string().trim().min(1).max(64).optional(),
  zone: z.string().trim().min(1).optional(),
  /** Zone unique code (zones.code) — resolves the zone. */
  zone_code: z.string().trim().min(1).max(64).optional(),
  /** Zone PINs record for one home branch inside their zone. */
  record_branch: z.string().trim().min(1).optional(),
  pin: z.string().trim().min(4).max(32),
})

const attempts = new Map<string, number[]>()

function rateLimited(key: string): boolean {
  const now = Date.now()
  const windowMs = 10 * 60_000
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= 8) return true
  attempts.set(key, [...recent, now])
  return false
}

/**
 * POST /api/attendance/sheets/branch-access — exchange a standing branch
 * or zone code (PIN) for a 30-day scoped cookie.
 *
 * Branch flow: branch (or its unique code) + PIN -> record+view that branch.
 * Zone flow: zone (or its unique code) + PIN + record_branch -> record for
 * that home branch, VIEW every branch in the zone (read-only).
 * Rate-limited per IP+target; hashes never leave the server.
 */
export default defineEventHandler(async (event) => {
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  const ip = getRequestIP(event) ?? 'unknown'
  const isZoneFlow = Boolean(form.zone || form.zone_code)
  if (!isZoneFlow && !form.branch && !form.branch_code) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter your branch code or choose a branch',
      data: { code: 'validation_error', fields: { branch: 'Required' } },
    })
  }

  try {
    if (isZoneFlow) {
      let zoneId = form.zone ?? ''
      if (!zoneId && form.zone_code) {
        const zones = await weeklyFetch<{
          data: Array<{ id: string | number; code: string | null }>
        }>(event, token, '/items/zones', { query: { fields: 'id,code', limit: -1 } })
        const match = zones.data.find(
          (z) =>
            String(z.code ?? '')
              .trim()
              .toUpperCase() === form.zone_code?.trim().toUpperCase(),
        )
        if (!match) {
          throw createError({
            statusCode: 404,
            statusMessage: 'No zone has that code',
            data: { code: 'zone_code_not_found' },
          })
        }
        zoneId = String(match.id)
      }
      if (rateLimited(`${ip}:zone:${zoneId}`)) {
        throw createError({
          statusCode: 429,
          statusMessage: 'Too many PIN attempts — wait a few minutes and try again',
          data: { code: 'pin_rate_limited' },
        })
      }
      const zoneRow = await weeklyFetch<{ data: { attendance_pin_hash: string | null } }>(
        event,
        token,
        `/items/zones/${zoneId}`,
        { query: { fields: 'attendance_pin_hash' } },
      )
      if (
        !zoneRow.data.attendance_pin_hash ||
        !verifyAttendancePin(form.pin, zoneRow.data.attendance_pin_hash)
      ) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That PIN is not right for this zone',
          data: { code: 'invalid_zone_pin' },
        })
      }
      let recordBranchId = form.record_branch ?? ''
      if (recordBranchId) {
        const branchRow = await weeklyFetch<{ data: { zone: string | null } }>(
          event,
          token,
          `/items/branches/${recordBranchId}`,
          { query: { fields: 'zone' } },
        )
        if (!branchRow.data.zone || String(branchRow.data.zone) !== zoneId) {
          throw createError({
            statusCode: 422,
            statusMessage: 'That branch is not in this zone',
            data: { code: 'branch_not_in_zone' },
          })
        }
      } else {
        const firstBranch = await weeklyFetch<{
          data: Array<{ id: string | number }>
        }>(event, token, '/items/branches', {
          query: {
            filter: { zone: { _eq: zoneId }, status: { _eq: 'active' } },
            fields: 'id',
            sort: 'name',
            limit: 1,
          },
        })
        if (!firstBranch.data[0]) {
          throw createError({
            statusCode: 422,
            statusMessage: 'This zone has no active branches to open',
            data: { code: 'zone_has_no_branches' },
          })
        }
        recordBranchId = String(firstBranch.data[0].id)
      }
      setZoneCookie(event, zoneId, recordBranchId)
      return {
        data: {
          zone: zoneId,
          record_branch: recordBranchId,
          via: 'pin',
          pinKind: 'zone',
        },
      }
    }

    let branchId = form.branch ?? ''
    if (!branchId && form.branch_code) {
      const branches = await weeklyFetch<{
        data: Array<{ id: string | number; code: string | null }>
      }>(event, token, '/items/branches', { query: { fields: 'id,code', limit: -1 } })
      const match = branches.data.find(
        (b) =>
          String(b.code ?? '')
            .trim()
            .toUpperCase() === form.branch_code?.trim().toUpperCase(),
      )
      if (!match) {
        throw createError({
          statusCode: 404,
          statusMessage: 'No branch has that code',
          data: { code: 'branch_code_not_found' },
        })
      }
      branchId = String(match.id)
    }
    if (rateLimited(`${ip}:branch:${branchId}`)) {
      throw createError({
        statusCode: 429,
        statusMessage: 'Too many PIN attempts — wait a few minutes and try again',
        data: { code: 'pin_rate_limited' },
      })
    }
    const row = await weeklyFetch<{ data: { attendance_pin_hash: string | null } }>(
      event,
      token,
      `/items/branches/${branchId}`,
      { query: { fields: 'attendance_pin_hash' } },
    )
    if (
      !row.data.attendance_pin_hash ||
      !verifyAttendancePin(form.pin, row.data.attendance_pin_hash)
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That PIN is not right for this branch',
        data: { code: 'invalid_branch_pin' },
      })
    }
    setBranchCookie(event, branchId)
    return { data: { branch: branchId, via: 'pin', pinKind: 'branch' } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw error
  }
})
