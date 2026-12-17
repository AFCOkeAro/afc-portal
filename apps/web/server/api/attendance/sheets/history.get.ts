import {
  assertWeeklyViewAccess,
  resolveWeeklyAccess,
  weeklyFetch,
} from '../../../utils/attendance-weekly'
import { throwStoreUnavailable } from '../../../utils/portal'

interface SheetHistoryRow {
  id: string
  kind: string
  service_date: string
  special_program: string | null
  special_note: string | null
  source: string | null
  created_at: string | null
  updated_at: string | null
}

/**
 * GET /api/attendance/sheets/history?branch=&limit=
 * Recent saved sheets for a branch (all kinds), for the weekly page's Past
 * attendance list. Access: staff or branch/zone PIN.
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in or enter your branch PIN to open attendance sheets',
      data: { code: 'weekly_access_required' },
    })
  }
  const query = getQuery(event)
  const branch = typeof query.branch === 'string' ? query.branch : ''
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A branch is required',
      data: { code: 'branch_required' },
    })
  }
  await assertWeeklyViewAccess(event, access, branch)
  const limit = Math.min(60, Math.max(1, Number(query.limit) || 24))
  try {
    const rows = await weeklyFetch<{ data: SheetHistoryRow[] }>(
      event,
      access.token,
      '/items/attendance_sheets',
      {
        query: {
          filter: { branch: { _eq: branch } },
          fields:
            'id,kind,service_date,special_program,special_note,source,created_at,updated_at',
          sort: '-service_date,-updated_at',
          limit,
        },
      },
    )
    const ids = rows.data.map((r) => String(r.id))
    let servicesCount = new Map<string, number>()
    if (ids.length > 0) {
      const sessions = await weeklyFetch<{
        data: Array<{ sheet_id: string | null }>
      }>(event, access.token, '/items/attendance_sessions', {
        query: {
          filter: { sheet_id: { _in: ids } },
          fields: 'sheet_id',
          limit: -1,
        },
      }).catch(() => ({ data: [] as Array<{ sheet_id: string | null }> }))
      servicesCount = new Map<string, number>()
      for (const session of sessions.data) {
        if (!session.sheet_id) continue
        const key = String(session.sheet_id)
        servicesCount.set(key, (servicesCount.get(key) ?? 0) + 1)
      }
    }
    return {
      data: rows.data.map((row) => ({
        id: String(row.id),
        kind: row.kind,
        service_date: row.service_date,
        special_program: row.special_program,
        special_note: row.special_note,
        source: row.source,
        services_count: servicesCount.get(String(row.id)) ?? 0,
        updated_at: row.updated_at,
      })),
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})
