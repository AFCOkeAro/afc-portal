import type { AttendanceSessionRow } from '../../../types/portal'
import {
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  requireZoneInScope,
  scopeZoneIds,
} from '../../utils/portal'
import { directusAdminToken } from '../../utils/directus-admin'
import { readSessionSpeakers } from '../../utils/session-speakers'

const FIELDS = [
  'id',
  'branch',
  'bsc',
  'event',
  'session_date',
  'session_type',
  'sheet_service_key',
  'sheet_id',
  'service',
  'event',
  'session_name',
  'start_time',
  'end_time',
  'venue',
  'speaker',
  'join_url',
  'headcount_total',
  'headcount_men',
  'headcount_women',
  'headcount_children',
  'public_visible',
  'requires_checkout',
  'summary',
  'recorded_by',
  'recorded_at',
]

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  // Event Schedule/Reports ask for every session with limit=-1. Clamping
  // that to 1 silently hid all but one session (owner report 2026-12-02).
  const limit =
    String(query.limit ?? '') === '-1'
      ? -1
      : Math.min(100, Math.max(1, Number(query.limit) || 25))
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  const branch = typeof query.branch === 'string' ? query.branch : undefined
  // Zone/area picks (worship dashboard filter bar): sessions carry a zone
  // denorm, so zone filters directly and area resolves to its zones
  // (fail-closed, board Dec 2026 audit).
  const zone =
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined
  const area =
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined
  requireZoneInScope(scope, zone, await scopeZoneIds(event, scope))
  if (area && !scope.isArea && area !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
  let areaZoneIds: string[] | undefined
  if (area) {
    try {
      const zones = await listItems<{ id: string | number }>(event, scope, 'zones', {
        filter: { area: { _eq: area } },
        fields: ['id'],
        limit: -1,
      })
      areaZoneIds = zones.data.map((row) => String(row.id))
    } catch {
      areaZoneIds = []
    }
  }
  const sessionType =
    typeof query.session_type === 'string' ? query.session_type : undefined
  const specialProgram =
    typeof query.special_program === 'string' && query.special_program !== ''
      ? query.special_program
      : undefined
  // Exact drill-down windows (dashboard cards): session_date range.
  const isoDateParam = (value: unknown): string | undefined =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined
  const dateFrom = isoDateParam(query.date_from)
  const dateTo = isoDateParam(query.date_to)
  // AFC-826: the Schedule tab lists one event's sessions.
  const eventId = typeof query.event === 'string' ? query.event : undefined

  let specialSheetFilter: Record<string, unknown> | undefined
  if (specialProgram) {
    try {
      const sheets = await listItems<{ id: string | number }>(
        event,
        scope,
        'attendance_sheets',
        {
          filter: mergeFilters(
            { kind: { _eq: 'special' } },
            { special_program: { _eq: specialProgram } },
            branch ? { branch: { _eq: branch } } : undefined,
            zone ? { zone: { _eq: zone } } : undefined,
            areaZoneIds ? { zone: { _in: areaZoneIds } } : undefined,
            dateFrom ? { service_date: { _gte: dateFrom } } : undefined,
            dateTo ? { service_date: { _lte: dateTo } } : undefined,
            scopeFilter(scope),
          ),
          fields: ['id'],
          limit: -1,
        },
      )
      const ids = sheets.data.map((row) => String(row.id))
      specialSheetFilter = ids.length
        ? { sheet_id: { _in: ids } }
        : { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
    } catch {
      specialSheetFilter = { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
    }
  }

  // AFC-566: both reads hit 0023 registers. A missing table and a
  // missing read grant both arrive as DirectusAuthError — map to the named
  // store error, never a bare 500. Deliberate 4xx pass through untouched.
  let result: {
    data: AttendanceSessionRow[]
    meta: { total: number; page: number; limit: number }
  }
  const counts = new Map<string, number>()
  const includeEvent =
    Boolean(eventId) || query.include_event === '1' || query.include_event === 'true'
  // Event sessions belong to their event, never to church attendance
  // (board Dec 2026): excluded unless the event itself asks for them.
  const eventFilter = includeEvent ? undefined : { event: { _null: true } }
  const aggregates = { total: 0, men: 0, women: 0, children: 0 }
  try {
    result = await listItems<AttendanceSessionRow>(event, scope, 'attendance_sessions', {
      filter: mergeFilters(
        eventFilter,
        branch ? { branch: { _eq: branch } } : undefined,
        zone ? { zone: { _eq: zone } } : undefined,
        areaZoneIds ? { zone: { _in: areaZoneIds } } : undefined,
        sessionType ? { session_type: { _eq: sessionType } } : undefined,
        specialSheetFilter,
        dateFrom ? { session_date: { _gte: dateFrom } } : undefined,
        dateTo ? { session_date: { _lte: dateTo } } : undefined,
        eventId ? { event: { _eq: eventId } } : undefined,
        scopeFilter(scope),
      ),
      fields: FIELDS,
      sort: '-session_date,-id',
      page,
      limit,
      search: search || undefined,
    })

    const ids = result.data.map((row) => String(row.id))
    if (ids.length > 0) {
      const records = await listItems<{ session: string }>(
        event,
        scope,
        'attendance_records',
        {
          filter: { session: { _in: ids } },
          fields: ['session'],
          limit: -1,
        },
      )
      for (const record of records.data) {
        const key = String(record.session)
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_store', '0023')
  }

  // AFC-859: split-aggregate display totals. One batched attendance_counts
  // read (session _in listed ids, fields session/count), summed per session.
  // Best-effort on purpose: roles without attendance_counts read (e.g.
  // volunteer CU) keep the stored headcount_total view instead of losing the
  // whole sessions list, so a denial here degrades to split_total null
  // rather than failing the request. No new endpoint, no DDL.
  const splitTotals = new Map<string, number>()
  const newcomersBySession = new Map<string, number>()
  {
    const ids = result.data.map((row) => String(row.id))
    if (ids.length > 0) {
      try {
        const splits = await listItems<{
          session: unknown
          count: unknown
          category?: unknown
        }>(event, scope, 'attendance_counts', {
          filter: { session: { _in: ids } },
          fields: ['session', 'count', 'category'],
          limit: -1,
        })
        for (const split of splits.data) {
          const key = String(split.session)
          const amount = Number(split.count)
          const value = Number.isFinite(amount) ? amount : 0
          splitTotals.set(key, (splitTotals.get(key) ?? 0) + value)
          if (String(split.category ?? '') === 'newcomers') {
            newcomersBySession.set(key, (newcomersBySession.get(key) ?? 0) + value)
          }
        }
      } catch {
        // Deliberate degradation: split_total stays null below.
      }
    }
  }

  // Blessings per session + conference centres per branch + BSC names
  // (best-effort enrichments for the services table columns).
  const blessingsBySession = new Map<string, number>()
  const centresByBranch = new Map<string, string[]>()
  const bscNames = new Map<string, string>()
  {
    const ids = result.data.map((row) => String(row.id))
    const branchIds = [
      ...new Set(
        result.data
          .map((row) => row.branch)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    ]
    const bscIds = [
      ...new Set(
        result.data
          .map((row) => (row as { bsc?: string | null }).bsc)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    ]
    const jobs: Promise<unknown>[] = []
    if (ids.length > 0) {
      jobs.push(
        listItems<{
          session: string | null
          total_count: number | null
          count: number | null
        }>(event, scope, 'blessings', {
          filter: { session: { _in: ids } },
          fields: ['session', 'total_count', 'count'],
          limit: -1,
        })
          .then((res) => {
            for (const b of res.data) {
              if (!b.session) continue
              blessingsBySession.set(
                String(b.session),
                (blessingsBySession.get(String(b.session)) ?? 0) +
                  Number(b.total_count ?? b.count ?? 0),
              )
            }
          })
          .catch(() => undefined),
      )
    }
    if (branchIds.length > 0) {
      jobs.push(
        listItems<{ branch: string | null; name: string }>(
          event,
          scope,
          'conference_centres',
          {
            filter: { branch: { _in: branchIds }, status: { _eq: 'active' } },
            fields: ['branch', 'name'],
            limit: -1,
          },
        )
          .then((res) => {
            for (const c of res.data) {
              if (!c.branch) continue
              const list = centresByBranch.get(String(c.branch)) ?? []
              if (!list.includes(c.name)) list.push(c.name)
              centresByBranch.set(String(c.branch), list)
            }
          })
          .catch(() => undefined),
      )
    }
    if (bscIds.length > 0) {
      jobs.push(
        listItems<{ id: string | number; name: string }>(
          event,
          scope,
          'bible_study_centres',
          {
            filter: { id: { _in: bscIds } },
            fields: ['id', 'name'],
            limit: bscIds.length,
          },
        )
          .then((res) => {
            for (const b of res.data) bscNames.set(String(b.id), b.name)
          })
          .catch(() => undefined),
      )
    }
    await Promise.all(jobs)
    for (const list of centresByBranch.values()) list.sort((a, b) => a.localeCompare(b))
  }

  // Filtered-set aggregates for the strip cards (one light read).
  try {
    const light = await listItems<{
      headcount_total: number | null
      headcount_men: number | null
      headcount_women: number | null
      headcount_children: number | null
    }>(event, scope, 'attendance_sessions', {
      filter: mergeFilters(
        eventFilter,
        branch ? { branch: { _eq: branch } } : undefined,
        zone ? { zone: { _eq: zone } } : undefined,
        areaZoneIds ? { zone: { _in: areaZoneIds } } : undefined,
        sessionType ? { session_type: { _eq: sessionType } } : undefined,
        specialSheetFilter,
        dateFrom ? { session_date: { _gte: dateFrom } } : undefined,
        dateTo ? { session_date: { _lte: dateTo } } : undefined,
        eventId ? { event: { _eq: eventId } } : undefined,
        scopeFilter(scope),
      ),
      fields: [
        'headcount_total',
        'headcount_men',
        'headcount_women',
        'headcount_children',
      ],
      limit: -1,
    })
    for (const row of light.data) {
      aggregates.total += Number(row.headcount_total ?? 0)
      aggregates.men += Number(row.headcount_men ?? 0)
      aggregates.women += Number(row.headcount_women ?? 0)
      aggregates.children += Number(row.headcount_children ?? 0)
    }
  } catch {
    // Aggregates are strip aids; the list itself already succeeded.
  }

  const names = await branchNames(event, scope)
  // Only the branch that actually serves as a conference centre carries the
  // centre label; connected branches do not masquerade as centres in the
  // services list.
  for (const [branchId, list] of [...centresByBranch.entries()]) {
    const branchName = (names.get(branchId) ?? '').trim().toLowerCase()
    const matching = list.filter((centre) => centre.trim().toLowerCase() === branchName)
    if (matching.length > 0) centresByBranch.set(branchId, matching)
    else centresByBranch.delete(branchId)
  }
  // Multi-speaker (0130): one junction read for the whole page. Best-effort
  // like the split totals below — a missing grant degrades to the legacy
  // single speaker column, never a failed list.
  let speakerSets = new Map<string, string[]>()
  try {
    speakerSets = await readSessionSpeakers(
      event,
      await directusAdminToken(event),
      result.data.map((row) => String(row.id)),
    )
  } catch {
    speakerSets = new Map<string, string[]>()
  }
  // Official newcomers come from the newcomer markers register (visitors bio
  // records) for the branch/date; legacy manual attendance_counts remain a
  // fallback for older sessions.
  const registeredNewcomers = new Map<string, number>()
  try {
    const visitorBranches = [
      ...new Set(
        result.data
          .map((row) => row.branch)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    ]
    const visitorDates = [
      ...new Set(
        result.data
          .map((row) => String(row.session_date ?? '').slice(0, 10))
          .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)),
      ),
    ]
    if (visitorBranches.length > 0 && visitorDates.length > 0) {
      const visitors = await listItems<{
        branch?: string | null
        visit_date?: string | null
      }>(event, scope, 'visitors', {
        filter: {
          _and: [
            { branch: { _in: visitorBranches } },
            { visit_date: { _in: visitorDates } },
            { event: { _null: true } },
          ],
        },
        fields: ['branch', 'visit_date'],
        limit: -1,
      }).catch(() => ({
        data: [] as Array<{ branch?: string | null; visit_date?: string | null }>,
      }))
      for (const visitor of visitors.data ?? []) {
        if (!visitor.branch || !visitor.visit_date) continue
        const key = `${String(visitor.branch)}|${String(visitor.visit_date).slice(0, 10)}`
        registeredNewcomers.set(key, (registeredNewcomers.get(key) ?? 0) + 1)
      }
    }
  } catch {
    // Best-effort enrichment; legacy newcomer counts still show.
  }

  const sheetProgrammeById = new Map<
    string,
    { kind: string; special_program: string | null }
  >()
  {
    const sheetIds = [
      ...new Set(
        result.data
          .map((row) => (row as { sheet_id?: string | null }).sheet_id)
          .filter(
            (value): value is string => typeof value === 'string' && value.length > 0,
          ),
      ),
    ]
    if (sheetIds.length > 0) {
      const sheets = await listItems<{
        id: string
        kind: string
        special_program: string | null
      }>(event, scope, 'attendance_sheets', {
        filter: { id: { _in: sheetIds } },
        fields: ['id', 'kind', 'special_program'],
        limit: sheetIds.length,
      }).catch(() => ({
        data: [] as Array<{ id: string; kind: string; special_program: string | null }>,
      }))
      for (const sheet of sheets.data) {
        sheetProgrammeById.set(String(sheet.id), {
          kind: String(sheet.kind ?? ''),
          special_program: sheet.special_program ? String(sheet.special_program) : null,
        })
      }
    }
  }

  const rows = result.data.map((row) => {
    const branchKey = row.branch ? String(row.branch) : ''
    const dateKey = String(row.session_date ?? '').slice(0, 10)
    const sessionTypeValue = String(row.session_type ?? '')
    const serviceKeyValue = String(
      (row as { sheet_service_key?: string | null }).sheet_service_key ?? '',
    )
    const newcomerEligible =
      sessionTypeValue === 'devotional' ||
      serviceKeyValue === 'devotional_adults' ||
      sessionTypeValue === 'elementary' ||
      serviceKeyValue === 'elementary' ||
      sessionTypeValue === 'special' ||
      serviceKeyValue === 'conf_conference' ||
      /^conference/i.test(String(row.session_name ?? ''))
    const registered =
      newcomerEligible && branchKey
        ? (registeredNewcomers.get(`${branchKey}|${dateKey}`) ?? 0)
        : 0
    const legacyNewcomers = newcomersBySession.get(String(row.id)) ?? 0
    const sheetId = (row as { sheet_id?: string | null }).sheet_id
    const sheetInfo = sheetId ? sheetProgrammeById.get(String(sheetId)) : undefined
    const specialProgram =
      sheetInfo?.kind === 'special'
        ? (sheetInfo.special_program ?? 'other')
        : String(row.session_type ?? '') === 'special'
          ? 'other'
          : null
    const programType = specialProgram
      ? specialProgram
      : sheetInfo?.kind
        ? sheetInfo.kind
        : String(row.session_type ?? '') || null
    return {
      ...row,
      id: String(row.id),
      special_program: specialProgram,
      program_type: programType,
      branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
      records_count: counts.get(String(row.id)) ?? 0,
      split_total: splitTotals.get(String(row.id)) ?? null,
      newcomers_count: registered > 0 ? registered : legacyNewcomers,
      blessings_count: blessingsBySession.get(String(row.id)) ?? 0,
      conference_centres: row.branch
        ? (centresByBranch.get(String(row.branch)) ?? [])
        : [],
      bsc_name: (row as { bsc?: string | null }).bsc
        ? (bscNames.get(String((row as { bsc?: string | null }).bsc)) ?? null)
        : null,
      speakers: speakerSets.get(String(row.id)) ?? [],
    }
  })

  return { data: rows, meta: result.meta, aggregates }
})
