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
  salvation?: number | null
  sanctification?: number | null
  baptism_holy_ghost?: number | null
  healing?: number | null
  reanointing?: number | null
  other_count?: number | null
  approval_status?: string | null
  approval_note?: string | null
  total_cost?: number | null
  is_quarterly_combined?: boolean | null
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
            'id,kind,service_date,special_program,special_note,source,created_at,updated_at,salvation,sanctification,baptism_holy_ghost,healing,reanointing,other_count,approval_status,approval_note,total_cost,is_quarterly_combined',
          sort: '-service_date,-updated_at',
          limit,
        },
      },
    )
    const ids = rows.data.map((r) => String(r.id))
    const servicesCount = new Map<string, number>()
    const totalAttendance = new Map<string, number>()
    const sessionsBySheet = new Map<string, string[]>()
    const sessionToSheet = new Map<string, string>()
    if (ids.length > 0) {
      const sessions = await weeklyFetch<{
        data: Array<{
          id: string
          sheet_id: string | null
          headcount_total: number | null
        }>
      }>(event, access.token, '/items/attendance_sessions', {
        query: {
          filter: { sheet_id: { _in: ids } },
          fields: 'id,sheet_id,headcount_total',
          limit: -1,
        },
      }).catch(() => ({
        data: [] as Array<{
          id: string
          sheet_id: string | null
          headcount_total: number | null
        }>,
      }))
      for (const session of sessions.data) {
        if (!session.sheet_id) continue
        const key = String(session.sheet_id)
        servicesCount.set(key, (servicesCount.get(key) ?? 0) + 1)
        totalAttendance.set(
          key,
          (totalAttendance.get(key) ?? 0) + Number(session.headcount_total ?? 0),
        )
        const list = sessionsBySheet.get(key) ?? []
        list.push(String(session.id))
        sessionsBySheet.set(key, list)
        sessionToSheet.set(String(session.id), key)
      }
    }
    const newcomersBySheet = new Map<string, number>()
    const visitorCountByDate = new Map<string, number>()
    try {
      const visitors = await weeklyFetch<{
        data: Array<{ visit_date: string | null }>
      }>(event, access.token, '/items/visitors', {
        query: {
          filter: {
            _and: [
              { branch: { _eq: branch } },
              { event: { _null: true } },
              { visit_date: { _nnull: true } },
            ],
          },
          fields: 'visit_date',
          limit: -1,
        },
      })
      for (const visitor of visitors.data ?? []) {
        const date = visitor.visit_date ? String(visitor.visit_date).slice(0, 10) : ''
        if (!date) continue
        visitorCountByDate.set(date, (visitorCountByDate.get(date) ?? 0) + 1)
      }
    } catch {
      // Visitor bio records are an enrichment; legacy counts still show.
    }
    const allSessionIds = [...sessionToSheet.keys()]
    if (allSessionIds.length > 0) {
      const counts = await weeklyFetch<{
        data: Array<{
          session: string | null
          category: string | null
          count: number | null
        }>
      }>(event, access.token, '/items/attendance_counts', {
        query: {
          filter: { session: { _in: allSessionIds }, category: { _eq: 'newcomers' } },
          fields: 'session,category,count',
          limit: -1,
        },
      }).catch(() => ({
        data: [] as Array<{
          session: string | null
          category: string | null
          count: number | null
        }>,
      }))
      for (const count of counts.data) {
        if (!count.session) continue
        const sheetId = sessionToSheet.get(String(count.session))
        if (!sheetId) continue
        newcomersBySheet.set(
          sheetId,
          (newcomersBySheet.get(sheetId) ?? 0) + Number(count.count ?? 0),
        )
      }
    }
    const mapped = rows.data.map((row) => {
      const blessingsTotal =
        Number(row.salvation ?? 0) +
        Number(row.sanctification ?? 0) +
        Number(row.baptism_holy_ghost ?? 0) +
        Number(row.healing ?? 0) +
        Number(row.reanointing ?? 0) +
        Number(row.other_count ?? 0)
      const key = String(row.id)
      const visitorsForDate = visitorCountByDate.get(String(row.service_date)) ?? 0
      const legacyNewcomers = newcomersBySheet.get(key) ?? 0
      return {
        id: key,
        kind: row.kind,
        service_date: row.service_date,
        special_program: row.special_program,
        special_note: row.special_note,
        source: row.source,
        services_count: servicesCount.get(key) ?? 0,
        total_attendance: totalAttendance.get(key) ?? 0,
        blessings_total: blessingsTotal,
        newcomers_total:
          visitorsForDate > 0
            ? visitorsForDate
            : Math.max(visitorsForDate, legacyNewcomers),
        updated_at: row.updated_at,
        approval_status: row.approval_status ?? 'approved',
        approval_note: row.approval_note ?? null,
        total_cost: Number(row.total_cost ?? 0),
        is_quarterly_combined: row.is_quarterly_combined === true,
      }
    })
    // Sudden increase/decrease signal: compare each Sunday sheet total with
    // the average of up to four previous Sunday sheets for the same branch.
    for (let index = 0; index < mapped.length; index += 1) {
      const current = mapped[index]!
      if (current.kind !== 'sunday' || current.total_attendance <= 0) continue
      const previous = mapped
        .slice(index + 1)
        .filter((row) => row.kind === 'sunday' && row.total_attendance > 0)
        .slice(0, 4)
      if (previous.length < 2) continue
      const average =
        previous.reduce((sum, row) => sum + row.total_attendance, 0) / previous.length
      const diff = current.total_attendance - average
      const ratio = diff / average
      if (Math.abs(ratio) >= 0.35 && Math.abs(diff) >= 15) {
        Object.assign(current, {
          anomaly_direction: ratio > 0 ? 'increase' : 'decrease',
          anomaly_percent: Math.round(ratio * 100),
          anomaly_average: Math.round(average),
        })
      }
    }
    return { data: mapped }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})
