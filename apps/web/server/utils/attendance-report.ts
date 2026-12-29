import type { H3Event } from 'h3'
import { attendanceReportQuerySchema, optionalText } from '@afc/shared'
import type { AttendanceReport, AttendanceSplitRow } from '../../types/portal'
import {
  branchNames,
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  requireZoneInScope,
  scopeFilter,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
  zoneScopeFilter,
  type PortalScope,
} from './portal'

/**
 * Split-contract report (AFC-468 US-A3). Aggregates branch|zone x category x
 * sex x date bucket over `attendance_sessions` joined to `attendance_counts`
 * in the route layer: sessions are read in bounded chunks (200 per page, the
 * chunked cursor the CSV shares), counts are read per chunk, and grouping
 * happens in memory over the grouped cardinality — never over a full-buffer
 * of both tables at once.
 *
 * Permission scope is fail-closed via getPortalScope/scopeFilter: a branch
 * admin's report holds only their own branch (a foreign `branch` is a 403, a
 * foreign `zone` is a 403), a zone grant holds only its zone, area sees all.
 * The HTTP 403/empty half lives here, not in SQL (suite 71 states the split).
 */

interface SessionRow {
  id: string | number
  branch: string | null
  zone: string | null
  session_date: string
  session_type: string
  headcount_total: number | null
}

interface CountRow {
  session: string | number
  category: string
  category_other_label: string | null
  sex: string
  count: number | null
}

interface ZoneRow {
  id: string | number
  name: string
}

const SESSION_CHUNK = 200
const DAY_MS = 86_400_000

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10)
}

function parseDay(value: string): Date {
  return new Date(`${value}T00:00:00Z`)
}

function shiftYear(value: string, delta: number): string {
  const date = parseDay(value)
  date.setUTCFullYear(date.getUTCFullYear() + delta)
  return isoDay(date)
}

/** Period preset onto an explicit range anchored at `to`. */
function periodRange(
  period: string,
  from: string | undefined,
  to: string,
): { from: string; to: string } {
  if (period === 'custom') {
    if (!from) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A custom period needs both date_from and date_to',
        data: { code: 'validation_error' },
      })
    }
    if (from > to) {
      throw createError({
        statusCode: 400,
        statusMessage: 'date_from must be on or before date_to',
        data: { code: 'validation_error' },
      })
    }
    return { from, to }
  }
  const anchor = parseDay(to)
  if (period === 'weekly') {
    return { from: isoDay(new Date(anchor.getTime() - 6 * DAY_MS)), to }
  }
  if (period === 'monthly') {
    const first = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1))
    return { from: isoDay(first), to }
  }
  if (period === 'quarterly') {
    const firstMonth = Math.floor(anchor.getUTCMonth() / 3) * 3
    const first = new Date(Date.UTC(anchor.getUTCFullYear(), firstMonth, 1))
    return { from: isoDay(first), to }
  }
  const first = new Date(Date.UTC(anchor.getUTCFullYear(), 0, 1))
  return { from: isoDay(first), to }
}

/** Date bucket key for the period (weekly buckets start Monday). */
function bucketFor(date: string, period: string): string {
  if (period === 'monthly') return date.slice(0, 7)
  if (period === 'yearly') return date.slice(0, 4)
  if (period === 'quarterly') {
    const month = Number(date.slice(5, 7))
    return `${date.slice(0, 4)}-Q${Math.floor((month - 1) / 3) + 1}`
  }
  if (period === 'weekly') {
    const day = parseDay(date)
    const offset = (day.getUTCDay() + 6) % 7
    return isoDay(new Date(day.getTime() - offset * DAY_MS))
  }
  return date
}

async function zoneNames(
  event: H3Event,
  scope: PortalScope,
): Promise<Map<string, string>> {
  const rows = await listItems<ZoneRow>(event, scope, 'zones', {
    fields: ['id', 'name'],
    limit: -1,
  })
  return new Map(rows.data.map((row) => [String(row.id), row.name]))
}

export interface SplitAggregateOptions {
  scope?: PortalScope
  groupBy: 'branch' | 'zone'
  sessionType?: string
  specialProgram?: string
  worshipOnly?: boolean
  branch?: string | null
  zone?: string | null
  zoneIds?: string[] | null
  from: string
  to: string
  period: string
}

/** Unhandled grouped rows plus the distinct session count behind them. */
export interface SplitAggregate {
  rows: AttendanceSplitRow[]
  sessions: number
  /** Distinct dates recorded per branch/zone group (for per-branch averages). */
  sessionsByGroup: Record<string, number>
}

/**
 * The one filtered aggregate the report and the CSV share: same sessions
 * predicate, same chunked reads, same grouping. Row-equality between the two
 * outputs is structural — the CSV serialises exactly these rows.
 */
export async function collectSplitAggregate(
  event: H3Event,
  scope: PortalScope,
  options: Omit<SplitAggregateOptions, 'scope'>,
): Promise<SplitAggregate> {
  const names = await branchNames(event, scope)
  const zones = await zoneNames(event, scope)

  // Special-programme filter: resolve the special attendance sheets first,
  // then restrict sessions to those sheets.
  let specialSheetFilter: Record<string, unknown> | undefined
  if (options.specialProgram) {
    try {
      const sheetRows = await listItems<{ id: string | number }>(
        event,
        scope,
        'attendance_sheets',
        {
          filter: mergeFilters(
            { kind: { _eq: 'special' } },
            { special_program: { _eq: options.specialProgram } },
            { service_date: { _gte: options.from, _lte: options.to } },
            options.branch ? { branch: { _eq: options.branch } } : undefined,
            options.zone ? { zone: { _eq: options.zone } } : undefined,
            options.zoneIds ? { zone: { _in: options.zoneIds } } : undefined,
            scopeFilter(scope),
            zoneScopeFilter(scope),
          ),
          fields: ['id'],
          limit: -1,
        },
      )
      const ids = sheetRows.data.map((row) => String(row.id))
      specialSheetFilter = ids.length
        ? { sheet_id: { _in: ids } }
        : { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
    } catch {
      specialSheetFilter = { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
    }
  }

  const grouped = new Map<string, AttendanceSplitRow>()
  const seenSessions = new Set<string>()
  // Frequency counts unique Sundays, not branch rows (board Dec 2026): one
  // Sunday has ~30 branch rows; counting rows reads as ~147 for 5 Sundays.
  const seenDates = new Set<string>()
  const datesByGroup = new Map<string, Set<string>>()
  let page = 1

  for (;;) {
    // AFC-566: the chunked reads below hit the 0023 sessions register
    // (counts ride the 0003 table). A missing/unreadable store maps to
    // the named error, never a bare 500 -- this hardens report.get,
    // report.csv.get and every future caller of the shared collector.
    let sessions: { data: SessionRow[] }
    let counts: { data: CountRow[] }
    try {
      sessions = await listItems<SessionRow>(event, scope, 'attendance_sessions', {
        filter: mergeFilters(
          // Church attendance only: event sessions and not-held services out.
          { event: { _null: true } },
          { held: { _eq: true } },
          ...(options.sessionType
            ? []
            : [{ session_type: { _nin: ['prayer_room', 'bible_study'] } }]),
          { session_date: { _gte: options.from, _lte: options.to } },
          options.sessionType
            ? { session_type: { _eq: options.sessionType } }
            : undefined,
          options.worshipOnly ? { session_type: { _neq: 'special' } } : undefined,
          specialSheetFilter,
          options.branch ? { branch: { _eq: options.branch } } : undefined,
          options.zone ? { zone: { _eq: options.zone } } : undefined,
          options.zoneIds ? { zone: { _in: options.zoneIds } } : undefined,
          scopeFilter(scope),
          zoneScopeFilter(scope),
        ),
        fields: [
          'id',
          'branch',
          'zone',
          'session_date',
          'session_type',
          'headcount_total',
        ],
        sort: 'session_date,id',
        page,
        limit: SESSION_CHUNK,
      })
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error
      throwStoreUnavailable(error, 'attendance_store', '0023')
    }
    if (sessions.data.length === 0) break

    for (const row of sessions.data) {
      seenDates.add(String(row.session_date))
      const groupId =
        options.groupBy === 'zone'
          ? (row.zone ?? 'unassigned')
          : (row.branch ?? 'unassigned')
      const dates = datesByGroup.get(groupId) ?? new Set<string>()
      dates.add(String(row.session_date).slice(0, 10))
      datesByGroup.set(groupId, dates)
    }
    const ids = sessions.data.map((row) => String(row.id))
    const byId = new Map(sessions.data.map((row) => [String(row.id), row]))
    for (const id of ids) seenSessions.add(id)

    try {
      counts = await listItems<CountRow>(event, scope, 'attendance_counts', {
        filter: { session: { _in: ids } },
        fields: ['session', 'category', 'category_other_label', 'sex', 'count'],
        limit: -1,
      })
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error
      throwStoreUnavailable(error, 'attendance_store', '0023')
    }
    const labelOf = (count: CountRow): string | null => {
      const label = (count.category_other_label ?? '').trim()
      return label === '' ? null : label
    }
    const displayCategory = (category: string, label: string | null): string =>
      label ? `${category} (${label})` : category
    const countedSessions = new Set<string>()
    for (const count of counts.data) {
      const session = byId.get(String(count.session))
      if (!session) continue
      countedSessions.add(String(session.id))
      const groupId =
        options.groupBy === 'zone'
          ? (session.zone ?? 'unassigned')
          : (session.branch ?? 'unassigned')
      const label = labelOf(count)
      const key = [
        groupId,
        session.session_type,
        bucketFor(session.session_date, options.period),
        count.category,
        label ?? '',
      ].join('|')
      const row = grouped.get(key) ?? {
        branch: session.branch,
        branch_name: session.branch ? (names.get(String(session.branch)) ?? null) : null,
        zone: session.zone,
        zone_name: session.zone ? (zones.get(String(session.zone)) ?? null) : null,
        service: session.session_type,
        date: bucketFor(session.session_date, options.period),
        category: displayCategory(count.category, label),
        male: 0,
        female: 0,
        total: 0,
      }
      const value = Number(count.count ?? 0)
      // Historical backfilled rows carry sex = unspecified (suite 71 §71.3):
      // they count toward the category total but toward neither sex column.
      if (count.sex === 'male') row.male += value
      else if (count.sex === 'female') row.female += value
      row.total += value
      grouped.set(key, row)
    }
    // Headcount-only sessions (imports, kiosk totals) have no count rows:
    // without this they aggregate to zero and the report shows nothing.
    // Synthesised as a labelled `other` row so altar-response rows (their
    // own label) never merge into the same bucket.
    for (const session of sessions.data) {
      const headcount = Number(session.headcount_total ?? 0)
      if (headcount <= 0 || countedSessions.has(String(session.id))) continue
      const groupId =
        options.groupBy === 'zone'
          ? (session.zone ?? 'unassigned')
          : (session.branch ?? 'unassigned')
      const key = [
        groupId,
        session.session_type,
        bucketFor(session.session_date, options.period),
        'other',
        'Unsplit headcount',
      ].join('|')
      const row = grouped.get(key) ?? {
        branch: session.branch,
        branch_name: session.branch ? (names.get(String(session.branch)) ?? null) : null,
        zone: session.zone,
        zone_name: session.zone ? (zones.get(String(session.zone)) ?? null) : null,
        service: session.session_type,
        date: bucketFor(session.session_date, options.period),
        category: 'other (Unsplit headcount)',
        male: 0,
        female: 0,
        total: 0,
      }
      row.total += headcount
      grouped.set(key, row)
    }

    if (sessions.data.length < SESSION_CHUNK) break
    page += 1
  }

  const rowKey = (row: AttendanceSplitRow): string =>
    [row.branch ?? row.zone ?? '', row.service, row.date, row.category].join('|')
  const rows = [...grouped.values()].sort((left, right) =>
    rowKey(left).localeCompare(rowKey(right)),
  )
  return {
    rows,
    sessions: seenDates.size,
    sessionsByGroup: Object.fromEntries(
      [...datesByGroup.entries()].map(([key, dates]) => [key, dates.size]),
    ),
  }
}

interface ReportAdditionFilters {
  branch: string | null
  zone: string | null
  zoneIds: string[] | null
  from: string
  to: string
}

/**
 * Phase 3 report additions: child dedications recorded on the Sunday sheet,
 * plus distinct branch Sundays carrying Extended Sunday School or a combined
 * class marker. They stay beside attendance totals (never mixed with souls
 * counts) and obey the same date/branch/zone/scope predicates as the split.
 */
async function collectReportAdditions(
  event: H3Event,
  scope: PortalScope,
  filters: ReportAdditionFilters,
): Promise<{
  child_dedications: number
  extended_sunday_school_sessions: number
  combined_class_sessions: number
}> {
  const dateAndScope = (
    dateColumn: string,
    branchColumn = 'branch',
    zoneColumn = 'zone',
  ): Record<string, unknown> | undefined =>
    mergeFilters(
      { [dateColumn]: { _gte: filters.from, _lte: filters.to } },
      filters.branch ? { [branchColumn]: { _eq: filters.branch } } : undefined,
      filters.zone ? { [zoneColumn]: { _eq: filters.zone } } : undefined,
      filters.zoneIds ? { [zoneColumn]: { _in: filters.zoneIds } } : undefined,
      scopeFilter(scope),
      zoneScopeFilter(scope),
    )
  const keyOf = (row: { branch?: unknown; service_date?: unknown }): string =>
    `${String(row.branch ?? '')}|${String(row.service_date ?? '').slice(0, 10)}`

  let child_dedications = 0
  if (can(scope, 'attendance_sheets', 'read')) {
    try {
      const sheets = await listItems<{ child_dedication_count?: number | null }>(
        event,
        scope,
        'attendance_sheets',
        {
          filter: mergeFilters({ kind: { _eq: 'sunday' } }, dateAndScope('service_date')),
          fields: ['child_dedication_count'],
          limit: -1,
        },
      ).catch(() => ({ data: [] as Array<{ child_dedication_count?: number | null }> }))
      child_dedications = sheets.data.reduce(
        (sum, row) => sum + Number(row.child_dedication_count ?? 0),
        0,
      )
    } catch {
      child_dedications = 0
    }
  }

  const extendedKeys = new Set<string>()
  if (can(scope, 'sunday_school_registers', 'read')) {
    try {
      const regs = await listItems<{ branch?: unknown; service_date?: unknown }>(
        event,
        scope,
        'sunday_school_registers',
        {
          filter: mergeFilters(
            { extended_into_devotional: { _eq: true } },
            dateAndScope('service_date'),
          ),
          fields: ['branch', 'service_date'],
          limit: -1,
        },
      ).catch(() => ({ data: [] as Array<{ branch?: unknown; service_date?: unknown }> }))
      for (const row of regs.data) extendedKeys.add(keyOf(row))
    } catch {
      /* additions are best-effort when a role lacks the register read */
    }
  }
  try {
    const sessions = await listItems<{ branch?: unknown; service_date?: unknown }>(
      event,
      scope,
      'attendance_sessions',
      {
        filter: mergeFilters(
          { event: { _null: true }, special_note: { _eq: 'Extended Sunday School' } },
          dateAndScope('session_date'),
        ),
        fields: ['branch', 'service_date'],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<{ branch?: unknown; service_date?: unknown }> }))
    for (const row of sessions.data) extendedKeys.add(keyOf(row))
  } catch {
    /* leave registers-only count */
  }

  const combinedKeys = new Set<string>()
  if (can(scope, 'sunday_school_registers', 'read')) {
    try {
      const regs = await listItems<{ branch?: unknown; service_date?: unknown }>(
        event,
        scope,
        'sunday_school_registers',
        {
          filter: mergeFilters(
            { combined_class: { _eq: true } },
            dateAndScope('service_date'),
          ),
          fields: ['branch', 'service_date'],
          limit: -1,
        },
      ).catch(() => ({ data: [] as Array<{ branch?: unknown; service_date?: unknown }> }))
      for (const row of regs.data) combinedKeys.add(keyOf(row))
    } catch {
      /* additions remain readable from the sheet rows below */
    }
  }
  try {
    const elementarySessions = await listItems<{
      id: string
      branch?: unknown
      service_date?: unknown
    }>(event, scope, 'attendance_sessions', {
      filter: mergeFilters(
        { event: { _null: true }, session_type: { _eq: 'elementary' } },
        dateAndScope('session_date'),
      ),
      fields: ['id', 'branch', 'service_date'],
      limit: -1,
    }).catch(() => ({
      data: [] as Array<{ id: string; branch?: unknown; service_date?: unknown }>,
    }))
    const byId = new Map(
      elementarySessions.data.map((row) => [String(row.id), row] as const),
    )
    const ids = [...byId.keys()]
    for (let i = 0; i < ids.length; i += SESSION_CHUNK) {
      const chunk = ids.slice(i, i + SESSION_CHUNK)
      const counts = await listItems<{ session?: unknown }>(
        event,
        scope,
        'attendance_counts',
        {
          filter: {
            session: { _in: chunk },
            category_other_label: { _eq: 'Combined class' },
            count: { _gt: 0 },
          },
          fields: ['session'],
          limit: -1,
        },
      ).catch(() => ({ data: [] as Array<{ session?: unknown }> }))
      for (const count of counts.data) {
        const session = byId.get(String(count.session ?? ''))
        if (session) combinedKeys.add(keyOf(session))
      }
    }
  } catch {
    /* register markers still feed the combined count */
  }

  return {
    child_dedications,
    extended_sunday_school_sessions: extendedKeys.size,
    combined_class_sessions: combinedKeys.size,
  }
}

export async function buildAttendanceReport(
  event: H3Event,
  scope?: PortalScope,
): Promise<AttendanceReport> {
  const activeScope = scope ?? (await getPortalScope(event))
  requireCan(activeScope, 'attendance_sessions', 'read')
  requireCan(activeScope, 'attendance_counts', 'read')

  const raw = getQuery(event)
  const compareRaw = raw.compare_prior_year
  const search = optionalText(120).parse(raw.search)?.toLowerCase() ?? ''
  const parsed = attendanceReportQuerySchema
    .extend({
      branch: optionalText(36),
      zone: optionalText(36),
      area: optionalText(36),
      search: optionalText(120),
    })
    .safeParse({
      ...raw,
      branch: raw.branch === 'all' ? undefined : raw.branch,
      zone: raw.zone === 'all' ? undefined : raw.zone,
      compare_prior_year:
        compareRaw === true || compareRaw === 'true' || compareRaw === '1',
    })
  if (!parsed.success) throwValidation(parsed.error)
  const query = parsed.data as typeof parsed.data & {
    branch?: unknown
    zone?: unknown
  }
  const requestedBranch =
    typeof query.branch === 'string' && query.branch.length > 0 ? query.branch : null
  const requestedZone =
    typeof query.zone === 'string' && query.zone.length > 0 ? query.zone : null
  const requestedArea =
    typeof query.area === 'string' && query.area.length > 0 ? query.area : null
  if (requestedArea && !activeScope.isArea && requestedArea !== activeScope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }

  if (
    requestedBranch &&
    !activeScope.isArea &&
    !activeScope.branchIds.includes(requestedBranch)
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const visibleZones = await scopeZoneIds(event, activeScope)
  requireZoneInScope(activeScope, requestedZone, visibleZones)
  let areaZoneIds: string[] | null = null
  if (requestedArea) {
    try {
      const zoneRows = await listItems<{ id: string | number }>(
        event,
        activeScope,
        'zones',
        { filter: { area: { _eq: requestedArea } }, fields: ['id'], limit: -1 },
      )
      areaZoneIds = zoneRows.data
        .map((row) => String(row.id))
        .filter((id) => activeScope.isArea || visibleZones.includes(id))
    } catch {
      // Unreadable register: fail-closed empty, never foreign rows.
      areaZoneIds = []
    }
  }

  const today = isoDay(new Date())
  const to = query.date_to ?? today
  const { from } = periodRange(query.period, query.date_from, to)

  const zoneContradictsArea =
    requestedZone !== null && areaZoneIds !== null && !areaZoneIds.includes(requestedZone)
  const effectiveZone = zoneContradictsArea ? null : requestedZone
  const effectiveZoneIds = zoneContradictsArea
    ? []
    : requestedZone !== null
      ? null
      : areaZoneIds

  const aggregate = await collectSplitAggregate(event, activeScope, {
    groupBy: query.group_by,
    sessionType: query.session_type,
    specialProgram: query.special_program,
    worshipOnly: query.worship_only,
    branch: requestedBranch,
    zone: effectiveZone,
    zoneIds: effectiveZoneIds,
    from,
    to,
    period: query.period,
  })
  const additions = await collectReportAdditions(event, activeScope, {
    branch: requestedBranch,
    zone: effectiveZone,
    zoneIds: effectiveZoneIds,
    from,
    to,
  })

  let compare: AttendanceReport['compare'] = null
  if (query.compare_prior_year) {
    const prior = await collectSplitAggregate(event, activeScope, {
      groupBy: query.group_by,
      sessionType: query.session_type,
      specialProgram: query.special_program,
      worshipOnly: query.worship_only,
      branch: requestedBranch,
      zone: effectiveZone,
      zoneIds: effectiveZoneIds,
      from: shiftYear(from, -1),
      to: shiftYear(to, -1),
      period: query.period,
    })
    const male = prior.rows.reduce((sum, row) => sum + row.male, 0)
    const female = prior.rows.reduce((sum, row) => sum + row.female, 0)
    const total = prior.rows.reduce((sum, row) => sum + row.total, 0)
    compare = {
      from: shiftYear(from, -1),
      to: shiftYear(to, -1),
      sessions: prior.sessions,
      male,
      female,
      total,
      has_data: prior.sessions > 0,
      mode: 'prior_year',
    }
    if (!compare.has_data) {
      // Fallback (board Dec 2026): the default range starts 2024, so the
      // prior year is empty forever. Compare against the immediately
      // preceding equal-length window instead, labelled as such.
      const lengthMs = parseDay(to).getTime() - parseDay(from).getTime()
      const prevTo = isoDay(new Date(parseDay(from).getTime() - DAY_MS))
      const prevFrom = isoDay(new Date(parseDay(prevTo).getTime() - lengthMs))
      const prev = await collectSplitAggregate(event, activeScope, {
        groupBy: query.group_by,
        sessionType: query.session_type,
        specialProgram: query.special_program,
        worshipOnly: query.worship_only,
        branch: requestedBranch,
        zone: effectiveZone,
        zoneIds: effectiveZoneIds,
        from: prevFrom,
        to: prevTo,
        period: query.period,
      })
      compare = {
        from: prevFrom,
        to: prevTo,
        sessions: prev.sessions,
        male: prev.rows.reduce((sum, row) => sum + row.male, 0),
        female: prev.rows.reduce((sum, row) => sum + row.female, 0),
        total: prev.rows.reduce((sum, row) => sum + row.total, 0),
        has_data: prev.sessions > 0,
        mode: 'previous_period',
      }
    }
  }

  const filteredRows = search
    ? aggregate.rows.filter((row) =>
        [row.branch_name, row.zone_name, row.service, row.date, row.category]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(search)),
      )
    : aggregate.rows
  const male = filteredRows.reduce((sum, row) => sum + row.male, 0)
  const female = filteredRows.reduce((sum, row) => sum + row.female, 0)
  const total = filteredRows.reduce((sum, row) => sum + row.total, 0)

  // One row per branch (all visible branches once) with sum and average, so
  // the full district can be read at a glance without paginating duplicates.
  const branchRowsRes = await listItems<{
    id: string
    name: string
    zone?: string | null
    status?: string | null
  }>(event, activeScope, 'branches', {
    fields: ['id', 'name', 'zone', 'status'],
    sort: 'name',
    limit: -1,
  }).catch(() => ({
    data: [] as Array<{
      id: string
      name: string
      zone?: string | null
      status?: string | null
    }>,
  }))
  let branchList = branchRowsRes.data.filter(
    (row) => !row.status || String(row.status) === 'active',
  )
  if (!activeScope.isArea) {
    branchList = branchList.filter((row) =>
      activeScope.branchIds.includes(String(row.id)),
    )
  }
  if (requestedBranch) {
    branchList = branchList.filter((row) => String(row.id) === requestedBranch)
  }
  const zoneRowsRes = await listItems<{ id: string; name: string }>(
    event,
    activeScope,
    'zones',
    { fields: ['id', 'name'], limit: -1 },
  ).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const zoneNames = new Map(zoneRowsRes.data.map((row) => [String(row.id), row.name]))
  if (effectiveZoneIds) {
    const allowed = new Set(effectiveZoneIds)
    branchList = branchList.filter((row) => allowed.has(String(row.zone ?? '')))
  } else if (effectiveZone) {
    branchList = branchList.filter((row) => String(row.zone ?? '') === effectiveZone)
  }
  if (requestedArea) {
    branchList = branchList.filter((row) => {
      const zoneId = String(row.zone ?? '')
      return Boolean(zoneId) && zoneNames.has(zoneId)
    })
  }
  const rowsByBranch = new Map<string, AttendanceSplitRow[]>()
  for (const row of filteredRows) {
    if (!row.branch) continue
    const list = rowsByBranch.get(row.branch) ?? []
    list.push(row)
    rowsByBranch.set(row.branch, list)
  }
  const summaries = branchList
    .map((branch) => {
      const branchId = String(branch.id)
      const rowsForBranch = rowsByBranch.get(branchId) ?? []
      const branchMale = rowsForBranch.reduce((sum, row) => sum + row.male, 0)
      const branchFemale = rowsForBranch.reduce((sum, row) => sum + row.female, 0)
      const branchTotal = rowsForBranch.reduce((sum, row) => sum + row.total, 0)
      const sessions = aggregate.sessionsByGroup[branchId] ?? 0
      const zoneId = branch.zone ? String(branch.zone) : null
      return {
        branch: branchId,
        branch_name: branch.name,
        zone: zoneId,
        zone_name: zoneId ? (zoneNames.get(zoneId) ?? null) : null,
        sessions,
        male: branchMale,
        female: branchFemale,
        total: branchTotal,
        average: sessions > 0 ? Math.round(branchTotal / sessions) : 0,
      }
    })
    .filter((row) =>
      !search
        ? true
        : [row.branch_name, row.zone_name]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(search)),
    )

  const start = (query.page - 1) * query.limit
  const rows = filteredRows.slice(start, start + query.limit)

  return {
    rows,
    summaries,
    totals: { sessions: aggregate.sessions, male, female, total },
    additions,
    compare,
    meta: { total: filteredRows.length, page: query.page, limit: query.limit },
    filters: {
      from,
      to,
      branch: requestedBranch,
      zone: effectiveZone,
      zoneIds: effectiveZoneIds,
      area: requestedArea,
      session_type: query.session_type ?? null,
      special_program: query.special_program ?? null,
      group_by: query.group_by,
      period: query.period,
      search,
      worship_only: query.worship_only,
    },
  }
}
