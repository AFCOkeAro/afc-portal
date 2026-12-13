import { z } from 'zod'
import {
  setBranchCookie,
  verifyAttendancePin,
  weeklyFetch,
} from '../../../utils/attendance-weekly'
import { throwValidation } from '../../../utils/portal'

const schema = z.object({
  branch: z.string().trim().min(1),
  pin: z.string().trim().min(4).max(32),
})

const attempts = new Map<string, number[]>()

/**
 * POST /api/attendance/sheets/branch-access — exchange a standing branch
 * PIN for a 30-day scoped cookie (branch ushers, no weekly codes).
 * Rate-limited per IP+branch; the PIN hash never leaves the server.
 */
export default defineEventHandler(async (event) => {
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const { branch, pin } = parsed.data

  const ip = getRequestIP(event) ?? 'unknown'
  const key = `${ip}:${branch}`
  const now = Date.now()
  const windowMs = 10 * 60_000
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= 8) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many PIN attempts — wait a few minutes and try again',
      data: { code: 'pin_rate_limited' },
    })
  }
  attempts.set(key, [...recent, now])

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  const row = await weeklyFetch<{ data: { attendance_pin_hash: string | null } }>(
    event,
    token,
    `/items/branches/${branch}`,
    { query: { fields: 'attendance_pin_hash' } },
  ).catch(() => null)
  const stored = row?.data?.attendance_pin_hash ?? null
  if (!stored || !verifyAttendancePin(pin, stored)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That PIN is not right for this branch',
      data: { code: 'invalid_branch_pin' },
    })
  }
  attempts.delete(key)
  setBranchCookie(event, branch)
  return { data: { branch, via: 'pin' } }
})
