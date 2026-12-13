import { attendanceSheetPutSchema } from '@afc/shared'
import {
  assertWeeklyBranchAccess,
  legacyHeadcounts,
  resolveWeeklyAccess,
  WEEKLY_SERVICES,
  weeklyFetch,
  type WeeklyCountRow,
} from '../../../utils/attendance-weekly'
import { assembleWeeklySheet } from './index.get'
import { throwStoreUnavailable, throwValidation } from '../../../utils/portal'

const SERVICE_BY_KEY = new Map(WEEKLY_SERVICES.map((s) => [s.key, s]))

/**
 * PUT /api/attendance/sheets — upsert one weekly sheet with all services
 * and counts in a single save (the usher-friendly path). Sunday and
 * Bible Study sheets are unique per branch+date; special-program sheets
 * create new unless an id is supplied. Each service syncs a legacy
 * attendance_sessions row (held/special flags + headcounts) so dashboards
 * and reports keep reading one grain. Counts replace per session;
 * total-only rows never coexist with a sex split (server drops total
 * when male/female figures exist, per the board rule).
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in or enter your branch PIN to save attendance',
      data: { code: 'weekly_access_required' },
    })
  }

  const parsed = attendanceSheetPutSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertWeeklyBranchAccess(access, form.branch)

  const token = access.token
  try {
    // Resolve/create the sheet row.
    let sheetId: string | null = form.id ?? null
    let sheetZone: string | null = null
    if (!sheetId && form.kind !== 'special') {
      const existing = await weeklyFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        token,
        '/items/attendance_sheets',
        {
          query: {
            filter: {
              _and: [
                { branch: { _eq: form.branch } },
                { service_date: { _eq: form.service_date } },
                { kind: { _eq: form.kind } },
              ],
            },
            limit: 1,
          },
        },
      )
      sheetId = existing.data[0] ? String(existing.data[0].id) : null
      sheetZone = existing.data[0]?.zone ? String(existing.data[0].zone) : null
    }
    if (!sheetZone) {
      const branchRow = await weeklyFetch<{ data: Array<{ zone: string | null }> }>(
        event,
        token,
        `/items/branches/${form.branch}`,
        { query: { fields: 'zone' } },
      ).catch(() => ({ data: [] as Array<{ zone: string | null }> }))
      sheetZone = branchRow.data[0]?.zone ?? null
    }

    const sheetBody: Record<string, unknown> = {
      branch: form.branch,
      zone: sheetZone,
      kind: form.kind,
      service_date: form.service_date,
      special_program: form.kind === 'special' ? (form.special_program ?? 'other') : null,
      special_note: form.special_note ?? null,
      source: access.via,
      submitted_by: access.via === 'staff' ? access.userId : null,
      bible_study_submitted: form.bible_study_submitted ?? false,
      teachers_conference_submitted: form.teachers_conference_submitted ?? false,
      salvation: form.blessings?.salvation ?? null,
      sanctification: form.blessings?.sanctification ?? null,
      baptism_holy_ghost: form.blessings?.baptism_holy_ghost ?? null,
      healing: form.blessings?.healing ?? null,
      reanointing: form.blessings?.reanointing ?? null,
      other_count: form.blessings?.other_count ?? null,
      updated_at: new Date().toISOString(),
    }

    if (sheetId) {
      await weeklyFetch(event, token, `/items/attendance_sheets/${sheetId}`, {
        method: 'PATCH',
        body: sheetBody,
      })
    } else {
      const created = await weeklyFetch<{ data: { id: string } }>(
        event,
        token,
        '/items/attendance_sheets',
        { method: 'POST', body: sheetBody },
      )
      sheetId = created.data.id
    }

    // Services → sessions + counts.
    for (const service of form.services) {
      const def =
        SERVICE_BY_KEY.get(service.service_key) ??
        (service.service_key === 'bible_study'
          ? {
              key: 'bible_study',
              label: 'Bible Study',
              sessionType: 'bible_study',
              sessionName: 'Bible Study',
            }
          : service.service_key === 'special'
            ? {
                key: 'special',
                label: 'Special Program',
                sessionType: 'special',
                sessionName: 'Special Program',
              }
            : null)
      if (!def) continue

      const rows: WeeklyCountRow[] = service.rows.map((r) => ({
        category: r.category,
        label: r.label ?? null,
        male: r.male ?? null,
        female: r.female ?? null,
        total: r.total ?? null,
      }))
      const headcounts = legacyHeadcounts(service.service_key, rows)
      const specialNote =
        service.special_note ??
        (service.service_key === 'special' ? (form.special_note ?? null) : null)

      const existingSessions = await weeklyFetch<{ data: Array<{ id: string }> }>(
        event,
        token,
        '/items/attendance_sessions',
        {
          query: {
            filter: {
              _and: [
                { sheet_id: { _eq: sheetId } },
                { sheet_service_key: { _eq: service.service_key } },
              ],
            },
            fields: 'id',
            limit: 1,
          },
        },
      )
      const sessionBody: Record<string, unknown> = {
        branch: form.branch,
        zone: sheetZone,
        session_date: form.service_date,
        session_type: def.sessionType,
        session_name:
          service.is_special && specialNote
            ? `${def.sessionName} — ${specialNote}`
            : def.sessionName,
        sheet_id: sheetId,
        sheet_service_key: service.service_key,
        held: service.held,
        is_special: service.is_special,
        special_note: specialNote,
        public_visible: false,
        requires_checkout: false,
        recorded_at: new Date().toISOString(),
        ...headcounts,
      }
      let sessionId: string
      const existingSession = existingSessions.data[0]
      if (existingSession) {
        sessionId = String(existingSession.id)
        await weeklyFetch(event, token, `/items/attendance_sessions/${sessionId}`, {
          method: 'PATCH',
          body: sessionBody,
        })
      } else {
        const created = await weeklyFetch<{ data: { id: string } }>(
          event,
          token,
          '/items/attendance_sessions',
          {
            method: 'POST',
            body: {
              ...sessionBody,
              recorded_by: access.via === 'staff' ? access.userId : null,
            },
          },
        )
        sessionId = created.data.id
      }

      // Counts: replace wholesale for this session.
      const oldCounts = await weeklyFetch<{ data: Array<{ id: string }> }>(
        event,
        token,
        '/items/attendance_counts',
        {
          query: {
            filter: { session: { _eq: sessionId } },
            fields: 'id',
            limit: -1,
          },
        },
      )
      for (const old of oldCounts.data) {
        await weeklyFetch(event, token, `/items/attendance_counts/${old.id}`, {
          method: 'DELETE',
        })
      }
      if (service.held) {
        for (const row of rows) {
          const hasSplit = row.male != null || row.female != null
          const entries: Array<{ sex: string; count: number }> = []
          if (hasSplit) {
            if (row.male != null) entries.push({ sex: 'male', count: row.male })
            if (row.female != null) entries.push({ sex: 'female', count: row.female })
          } else if (row.total != null) {
            entries.push({ sex: 'unspecified', count: row.total })
          }
          for (const entry of entries) {
            await weeklyFetch(event, token, '/items/attendance_counts', {
              method: 'POST',
              body: {
                session: sessionId,
                category: row.category,
                category_other_label: row.label,
                sex: entry.sex,
                count: entry.count,
                branch: form.branch,
                zone: sheetZone,
              },
            })
          }
        }
      }
    }

    const fresh = await weeklyFetch<{ data: Record<string, unknown> }>(
      event,
      token,
      `/items/attendance_sheets/${sheetId}`,
    )
    return { data: await assembleWeeklySheet(event, access, fresh.data) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})
