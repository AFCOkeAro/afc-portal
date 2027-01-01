import type { H3Event } from 'h3'
import {
  branchNames,
  can,
  listItems,
  mergeFilters,
  scopeFilter,
  zoneScopeFilter,
  type PortalScope,
} from './portal'

/**
 * Hierarchy profile (board request Dec 2026) — the "progress report" for a
 * branch, zone or area on one screen: people, attendance with growth,
 * blessings by type, workers by ministry, departmental heads, conference
 * centres (zone/area), outreach, newcomers, finance (role-gated), events +
 * expenses (role-gated), frontage/history/timeline.
 *
 * The collector reads the SAME registers the list routes read, under the
 * caller's scope (fail-closed): a branch caller profiles only their branch,
 * a zone caller their zone, area staff anything. Year windows default to the
 * latest year that has attendance data (never a zero current-year view).
 */

export type ProfileKind = 'branch' | 'zone' | 'area'

export interface ProfileUnitRow {
  id: string
  name: string
  zoneId: string | null
  zoneName: string | null
  pastorId: string | null
  pastorName: string | null
  pastorActing: boolean
  typeLabel: string
  branchType: string
  typeLabelRaw: string | null
  address: string | null
  city: string | null
  state: string | null
  geoLat: number | null
  geoLng: number | null
  phone: string | null
  email: string | null
  yearFounded: number | null
  prayerRoomTime1: string
  prayerRoomTime2: string
  quarters: number[]
  priorQuarters: number[]
  growthPct: number | null
  compareQuarters: number[] | null
  compareGrowthPct: number | null
  newcomers: number
  compareNewcomers: number | null
  worshipSessions: number
}

export interface ProfileBlessingBranch {
  branch: string
  branchId: string | null
  zoneId: string | null
  zoneName: string | null
  salvation: number
  sanctification: number
  baptismHolyGhost: number
  reanointing: number
  healing: number
  other: number
  total: number
  compareTotal: number | null
}

export interface ProfileWorkerBranch {
  branch: string
  branchId: string | null
  zoneId: string | null
  zoneName: string | null
  ministers: number
  teachers: number
  ushers: number
  choristers: number
  altarWorkers: number
  pastors: number
  total: number
}

export interface ProfileOutreachBranch {
  branch: string
  branchId: string | null
  zoneId: string | null
  zoneName: string | null
  primary: number
  secondary: number
  other: number
  total: number
}

export interface ProfileFinanceBranch {
  branch: string
  branchId: string | null
  zoneId: string | null
  zoneName: string | null
  income: number
  compareIncome: number | null
}

export interface ProfileEventBranch {
  branch: string
  branchId: string | null
  zoneId: string | null
  zoneName: string | null
  count: number
  upcoming: number
  recent: number
  expensesTotal: number | null
  compareCount: number | null
}

export function branchTypeLabel(type: unknown, label?: unknown): string {
  const value = String(type ?? '').trim()
  const rawLabel = String(label ?? '').trim()
  if (value === 'full_fledged' || value === 'branch' || value === 'main') {
    return 'FFC (Full-fledged)'
  }
  if (value === 'semi_formed' || value === 'preaching_station' || value === 'semi') {
    return 'Semi-formed'
  }
  if (value === 'afwc') return rawLabel || 'AFWC'
  if (value === 'worship_centre') return 'Worship Centre'
  if (value === 'satellite') return 'Satellite'
  return rawLabel || value || 'Branch'
}

export interface ProfileAvsBranch {
  branch: string
  branchId: string | null
  zoneId: string | null
  zoneName: string | null
  avsLeader: string | null
  secretaries: number
  bsc: number
  primary: number
  secondary: number
  other: number
  total: number
}

export interface ProfileConferenceCentre {
  id: string
  centre: string
  zoneId: string | null
  zoneName: string | null
  mainLocation: string | null
  branches: string[]
  leaderId: string | null
  leaderName: string | null
  avsCoordinatorId: string | null
  avsCoordinatorName: string | null
  elementarySuperintendentId: string | null
  elementarySuptName: string | null
  yearStarted: number | null
  address: string | null
  location: string | null
  avgAttendance: number | null
}

export interface ProfileBibleStudyCentre {
  id: string
  name: string
  code: string | null
  branchId: string | null
  branch: string | null
  zoneId: string | null
  zoneName: string | null
  leaderId: string | null
  leaderName: string | null
  address: string | null
  location: string | null
  status: string | null
}

export interface ProfileLeadershipEntry {
  personId: string
  personName: string
  departmentId: string
  department: string
  role: string
  level: 'branch' | 'zone' | 'area'
  scopeLabel: string
}

export interface ProfileManagementHead {
  departmentId: string
  department: string
  type: string
  leaderName: string | null
}

export interface ProfileTimelineItem {
  date: string
  kind: 'founded' | 'bsc' | 'conference' | 'event' | 'transfer'
  title: string
  detail: string | null
}

export interface HierarchyProfile {
  kind: ProfileKind
  id: string
  name: string
  subtitle: string | null
  code: string | null
  year: number
  priorYear: number
  from: string
  to: string
  compare: { from: string; to: string; year: number } | null
  unitAreaId: string | null
  unitZoneId: string | null
  unitBranchId: string | null
  /** Configured leader pointer for this unit (area overseer / zonal pastor / branch pastor). */
  leadership: {
    roleLabel: string
    personId: string | null
    personName: string | null
    acting: boolean
  }
  overview: {
    branches: number
    fullyFormed: number
    semiFormed: number
    worshipCentres: number
    bscs: number
    conferenceCentres: number
    conferenceBranches: number
    newcomers: number
    compareNewcomers: number | null
    people: number
    active: number
    youth: number
    minors: number
  }
  attendance: {
    avg: number | null
    priorAvg: number | null
    growthPct: number | null
    lastSunday: number | null
    frequency: number
    devotionalAvg: number | null
    quarters: number[]
    priorQuarters: number[]
    compareAvg: number | null
    compareGrowthPct: number | null
    compareQuarters: number[] | null
  }
  blessings: {
    salvation: number
    sanctification: number
    baptismHolyGhost: number
    reanointing: number
    healing: number
    other: number
    total: number
    compareTotal: number | null
    perBranch: ProfileBlessingBranch[]
  }
  workers: {
    ministers: number
    teachers: number
    ushers: number
    choristers: number
    altarWorkers: number
    pastors: number
    avs: number
    total: number
    perBranch: ProfileWorkerBranch[]
  }
  avs: {
    leaders: string[]
    perBranch: ProfileAvsBranch[]
  }
  outreach: {
    primary: number
    secondary: number
    other: number
    compareTotal: number | null
    perBranch: ProfileOutreachBranch[]
  }
  branchesDetails: ProfileUnitRow[]
  bibleStudyCentres: ProfileBibleStudyCentre[]
  conferenceCentres: ProfileConferenceCentre[]
  managementTeam: ProfileManagementHead[]
  leadershipCoverage: ProfileLeadershipEntry[]
  finance: {
    visible: boolean
    incomeTotal: number | null
    compareIncomeTotal: number | null
    monthly: Array<{ month: string; income: number }>
    perBranch: ProfileFinanceBranch[]
  }
  events: {
    visible: boolean
    expensesTotal: number | null
    compareCount: number | null
    upcoming: Array<{ id: string; title: string; startAt: string }>
    recent: Array<{ id: string; title: string; startAt: string }>
    perBranch: ProfileEventBranch[]
  }
  transfers: {
    inCount: number
    outCount: number
  }
  history: string | null
  frontagePhoto: string | null
  timeline: ProfileTimelineItem[]
  warnings: Array<{ section: string; code: string }>
}

type WorkerUnitKey = 'ministers' | 'teachers' | 'ushers' | 'choristers' | 'altarWorkers'

const UNITS: Array<{
  key: WorkerUnitKey
  code: string
  match: RegExp
}> = [
  { key: 'ministers', code: 'MINISTERS', match: /^minister(\s|$|\()/i },
  { key: 'teachers', code: 'TEACHERS', match: /^teacher/i },
  { key: 'ushers', code: 'USHERS', match: /^usher/i },
  { key: 'choristers', code: 'CHORISTERS', match: /^chorister/i },
  { key: 'altarWorkers', code: 'ALTAR_WORKERS', match: /^altar\s+worker/i },
]

interface SessionRow {
  id?: string
  session_date: string
  headcount_total: number | null
  headcount_visitors?: number | null
  branch: string | null
  session_type?: string | null
  sheet_service_key?: string | null
  session_name?: string | null
}

interface BlessingRow {
  branch: string | null
  blessing_type: string
  other_label: string | null
  count: number | null
  service_date: string | null
}

interface PersonRow {
  id: string
  branch: string | null
  worker_roles: string[] | null
  is_youth: boolean | null
  is_minor: boolean | null
  status: string | null
}

function quarterOf(date: string): number {
  return Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1
}

function growthPct(current: number | null, prior: number | null): number | null {
  if (current === null || prior === null || prior === 0) return null
  return Math.round(((current - prior) / prior) * 100)
}

/** Person display name by uuid (best-effort, null on unreadable register). */
async function resolvePersonName(
  event: H3Event,
  scope: PortalScope,
  personId: unknown,
): Promise<string | null> {
  if (!personId) return null
  try {
    const person = await listItems<{ first_name: string; last_name: string }>(
      event,
      scope,
      'people',
      {
        filter: { id: { _eq: String(personId) } },
        fields: ['first_name', 'last_name'],
        limit: 1,
      },
    )
    const first = person.data[0]
    if (!first) return null
    return `${first.first_name ?? ''} ${first.last_name ?? ''}`.trim() || null
  } catch {
    return null
  }
}

/** Chunked read helper (1000/page) over a base filter. */
async function readAll<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  base: { filter?: Record<string, unknown>; fields: string[]; sort?: string },
): Promise<T[]> {
  const rows: T[] = []
  let page = 1
  for (;;) {
    const result = await listItems<T>(event, scope, collection, {
      filter: base.filter,
      fields: base.fields,
      sort: base.sort,
      page,
      limit: 1000,
    })
    rows.push(...(result.data as T[]))
    if ((result.data as T[]).length < 1000) break
    page += 1
  }
  return rows
}

export async function buildHierarchyProfile(
  event: H3Event,
  scope: PortalScope,
  kind: ProfileKind,
  id: string,
  requestedYear?: number,
  requestedBranches?: string[],
  requestedWindow?: { from: string; to: string },
  requestedCompareYear?: number,
): Promise<HierarchyProfile> {
  const warnings: Array<{ section: string; code: string }> = []
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())

  // ---- resolve the root + branch set (fail-closed) ----
  let rootName: string
  let rootCode: string | null
  let unitAreaId: string | null
  let unitZoneId: string | null = null
  let unitBranchId: string | null = null
  // rootSubtitle / history keep null initializers: not every kind assigns
  // them (a zone has no notable_history field), so the value IS read.
  let rootSubtitle: string | null = null
  let history: string | null = null
  let frontagePhoto: string | null
  let branchIds: string[]
  let leadership: HierarchyProfile['leadership']

  if (kind === 'branch') {
    const rows = await readAll<Record<string, unknown>>(event, scope, 'branches', {
      filter: { id: { _eq: id } },
      fields: [
        'id',
        'name',
        'code',
        'branch_type',
        'type_label',
        'zone',
        'area',
        'pastor',
        'pastor_acting',
        'address',
        'city',
        'state',
        'year_founded',
        'notable_history',
        'outdoor_photo',
        'headquarters_type',
        'status',
      ],
    })
    const row = rows[0]
    if (!row || (!scope.isArea && !scope.branchIds.includes(String(row.id)))) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Branch not found in your scope',
        data: { code: 'branch_not_found' },
      })
    }
    rootName = String(row.name)
    rootCode = row.code ? String(row.code) : null
    history = (row.notable_history as string | null) ?? null
    frontagePhoto = (row.outdoor_photo as string | null) ?? null
    branchIds = [String(row.id)]
    unitBranchId = String(row.id)
    unitZoneId = row.zone ? String(row.zone) : null
    unitAreaId = row.area ? String(row.area) : null
    const branchActing = row.pastor_acting === true
    leadership = {
      roleLabel: branchActing ? 'Acting Branch Pastor' : 'Branch Pastor',
      personId: row.pastor ? String(row.pastor) : null,
      personName: null,
      acting: branchActing,
    }
    if (row.pastor) {
      try {
        const pastor = await listItems<{ first_name: string; last_name: string }>(
          event,
          scope,
          'people',
          {
            filter: { id: { _eq: String(row.pastor) } },
            fields: ['first_name', 'last_name'],
            limit: 1,
          },
        )
        const p = pastor.data[0]
        const name = p
          ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || null
          : null
        leadership.personName = name
        rootSubtitle = name ? `${leadership.roleLabel}: ${name}` : null
      } catch {
        rootSubtitle = null
      }
    }
  } else if (kind === 'zone') {
    const rows = await readAll<Record<string, unknown>>(event, scope, 'zones', {
      filter: { id: { _eq: id } },
      fields: [
        'id',
        'name',
        'code',
        'leader',
        'leader_acting',
        'address',
        'area',
        'year_started',
        'outdoor_photo',
        'status',
      ],
    })
    const row = rows[0]
    if (!row) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Zone not found in your scope',
        data: { code: 'zone_not_found' },
      })
    }
    rootName = String(row.name)
    rootCode = row.code ? String(row.code) : null
    frontagePhoto = (row.outdoor_photo as string | null) ?? null
    // zone staff may only read their own zone
    if (!scope.isArea && !scope.zoneIds.includes(String(row.id))) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
    unitZoneId = String(row.id)
    unitAreaId = row.area ? String(row.area) : null
    const children = await readAll<Record<string, unknown>>(event, scope, 'branches', {
      filter: { zone: { _eq: String(row.id) }, status: { _eq: 'active' } },
      fields: ['id', 'name'],
    })
    branchIds = children.map((b) => String(b.id))
    const zoneActing = row.leader_acting === true
    leadership = {
      roleLabel: zoneActing ? 'Acting Zonal Pastor' : 'Zonal Pastor',
      personId: row.leader ? String(row.leader) : null,
      personName: null,
      acting: zoneActing,
    }
    if (row.leader) {
      try {
        const pastor = await listItems<{ first_name: string; last_name: string }>(
          event,
          scope,
          'people',
          {
            filter: { id: { _eq: String(row.leader) } },
            fields: ['first_name', 'last_name'],
            limit: 1,
          },
        )
        const p = pastor.data[0]
        const name = p
          ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || null
          : null
        leadership.personName = name
        rootSubtitle = name ? `${leadership.roleLabel}: ${name}` : null
      } catch {
        rootSubtitle = null
      }
    }
  } else {
    // area
    if (!scope.isArea) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Area profiles are for the area team',
        data: { code: 'area_profiles_area_only' },
      })
    }
    const rows = await readAll<Record<string, unknown>>(event, scope, 'areas', {
      filter: { id: { _eq: id } },
      fields: [
        'id',
        'name',
        'code',
        'overseer',
        'overseer_acting',
        'address',
        'outdoor_photo',
        'status',
      ],
    })
    const row = rows[0]
    if (!row) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Area not found',
        data: { code: 'area_not_found' },
      })
    }
    rootName = String(row.name)
    rootCode = row.code ? String(row.code) : null
    frontagePhoto = (row.outdoor_photo as string | null) ?? null
    unitAreaId = String(row.id)
    const children = await readAll<Record<string, unknown>>(event, scope, 'branches', {
      filter: { status: { _eq: 'active' }, area: { _eq: id } },
      fields: ['id', 'name'],
    })
    branchIds = children.map((b) => String(b.id))
    const areaActing = row.overseer_acting === true
    leadership = {
      roleLabel: areaActing ? 'Acting Area Overseer' : 'Area Overseer',
      personId: row.overseer ? String(row.overseer) : null,
      personName: null,
      acting: areaActing,
    }
    if (row.overseer) {
      try {
        const overseer = await listItems<{ first_name: string; last_name: string }>(
          event,
          scope,
          'people',
          {
            filter: { id: { _eq: String(row.overseer) } },
            fields: ['first_name', 'last_name'],
            limit: 1,
          },
        )
        const p = overseer.data[0]
        const name = p
          ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || null
          : null
        leadership.personName = name
        rootSubtitle = name ? `${leadership.roleLabel}: ${name}` : null
      } catch {
        rootSubtitle = null
      }
    }
  }

  // Branch subset (profile filter bar): intersect with the unit's own
  // branches — ids outside the unit simply drop out (fail-closed).
  const subsetActive = requestedBranches !== undefined
  if (requestedBranches) {
    const wanted = new Set(requestedBranches)
    branchIds = branchIds.filter((branchId) => wanted.has(branchId))
  }

  // ---- zone metadata (branch rows group/collapse by zone in the view) ----
  const zoneRowsMeta = await readAll<Record<string, unknown>>(event, scope, 'zones', {
    fields: ['id', 'name', 'area'],
  }).catch(() => [] as Record<string, unknown>[])
  const zoneNamesById = new Map(
    zoneRowsMeta.map((zone) => [String(zone.id), String(zone.name ?? '')]),
  )
  const scopedBranchZoneRows = await readAll<Record<string, unknown>>(
    event,
    scope,
    'branches',
    {
      filter:
        kind === 'branch'
          ? { id: { _in: branchIds } }
          : { status: { _eq: 'active' }, id: { _in: branchIds } },
      fields: ['id', 'zone'],
    },
  ).catch(() => [] as Record<string, unknown>[])
  const branchZoneId = new Map<string, string | null>()
  for (const row of scopedBranchZoneRows) {
    branchZoneId.set(String(row.id), row.zone ? String(row.zone) : null)
  }
  for (const branchId of branchIds) {
    if (!branchZoneId.has(branchId)) {
      branchZoneId.set(branchId, unitZoneId)
    }
  }
  const zoneMetaForBranch = (
    branchId: string | null,
  ): { zoneId: string | null; zoneName: string | null } => {
    if (!branchId) return { zoneId: null, zoneName: null }
    const zoneId = branchZoneId.get(branchId) ?? unitZoneId
    return {
      zoneId,
      zoneName: zoneId ? (zoneNamesById.get(zoneId) ?? null) : null,
    }
  }

  // ---- report window: explicit from/to wins; else the calendar year of
  // the latest data-bearing session (board convention, Dec 2026). ----
  let year = requestedYear ?? new Date().getUTCFullYear()
  if (!requestedWindow) {
    try {
      // Data-bearing = a headcount was actually recorded: December sessions
      // with zero/null headcounts must not pin the report year. Newcomers in
      // the visitors register count as data too, so a year that has visitor
      // records is not hidden behind an older attendance-only default.
      const [latest, latestVisitor] = await Promise.all([
        listItems<{ session_date: string }>(event, scope, 'attendance_sessions', {
          filter: { headcount_total: { _gt: 0 } },
          fields: ['session_date'],
          sort: '-session_date',
          limit: 1,
        }),
        listItems<{ visit_date: string }>(event, scope, 'visitors', {
          filter: { visit_date: { _nnull: true } },
          fields: ['visit_date'],
          sort: '-visit_date',
          limit: 1,
        }).catch(() => ({ data: [] as Array<{ visit_date: string }> })),
      ])
      const latestDate = latest.data[0]?.session_date
      const latestAttendanceYear = latestDate ? Number(latestDate.slice(0, 4)) : NaN
      const latestVisitorDate = latestVisitor.data[0]?.visit_date
      const latestVisitorYear = latestVisitorDate
        ? Number(String(latestVisitorDate).slice(0, 4))
        : NaN
      const latestYear = Math.max(
        Number.isFinite(latestAttendanceYear) ? latestAttendanceYear : 0,
        Number.isFinite(latestVisitorYear) ? latestVisitorYear : 0,
      )
      // Imported history (2024-2025) lives outside the current year: without
      // this snap the profile opens onto a zero year and reads as empty.
      if (
        requestedYear === undefined &&
        Number.isFinite(latestYear) &&
        latestYear >= 2024 &&
        latestYear <= year
      ) {
        year = latestYear
      }
    } catch {
      warnings.push({ section: 'year', code: 'year_probe_unavailable' })
    }
  }
  const windowFrom = requestedWindow?.from ?? `${year}-01-01`
  const windowTo = requestedWindow?.to ?? `${year}-12-31`
  const windowLengthMs =
    new Date(`${windowTo}T00:00:00Z`).getTime() -
    new Date(`${windowFrom}T00:00:00Z`).getTime()
  const priorTo = new Date(new Date(`${windowFrom}T00:00:00Z`).getTime() - 86_400_000)
    .toISOString()
    .slice(0, 10)
  const priorFrom = new Date(new Date(`${priorTo}T00:00:00Z`).getTime() - windowLengthMs)
    .toISOString()
    .slice(0, 10)
  const compareWindow = requestedCompareYear
    ? (() => {
        const shiftYear = (iso: string): string => {
          const md = iso.slice(5)
          const y = requestedCompareYear
          const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
          return `${y}-${md === '02-29' && !leap ? '02-28' : md}`
        }
        return {
          from: shiftYear(windowFrom),
          to: shiftYear(windowTo),
          year: requestedCompareYear,
        }
      })()
    : null
  const fetchFrom =
    compareWindow && compareWindow.from < priorFrom ? compareWindow.from : priorFrom
  const fetchTo =
    compareWindow && compareWindow.to > windowTo ? compareWindow.to : windowTo
  const effYear = Number(windowTo.slice(0, 4))
  const effPriorYear = Number(priorFrom.slice(0, 4))
  const inWindow = (date: string, from: string, to: string): boolean =>
    date >= from && date <= to

  // ---- sessions (chunked) ----
  const sessionFilter =
    kind === 'branch'
      ? { branch: { _in: branchIds }, session_date: { _gte: fetchFrom } }
      : { session_date: { _gte: fetchFrom } }
  let sessions: SessionRow[] = []
  try {
    sessions = await readAll<SessionRow>(event, scope, 'attendance_sessions', {
      filter: sessionFilter,
      fields: [
        'id',
        'session_date',
        'headcount_total',
        'headcount_visitors',
        'branch',
        'session_type',
      ],
      sort: '-session_date',
    })
  } catch {
    warnings.push({ section: 'attendance', code: 'attendance_unavailable' })
  }

  const branchSet = new Set(branchIds)
  const inScopeBranch = (branch: unknown): boolean =>
    subsetActive
      ? branchSet.has(String(branch))
      : !branch || branchSet.has(String(branch))
  const byBranchSessions = new Map<string, SessionRow[]>()
  for (const s of sessions) {
    if (!s.branch || !branchSet.has(String(s.branch))) continue
    const list = byBranchSessions.get(String(s.branch)) ?? []
    list.push(s)
    byBranchSessions.set(String(s.branch), list)
  }

  // Frequency = unique Sundays (dates), not branch rows (board Dec 2026 —
  // the same definition as the dashboard service cards).
  const sumWindow = (
    rows: SessionRow[],
    from: string,
    to: string,
  ): { total: number; frequency: number } => {
    let total = 0
    const dates = new Set<string>()
    for (const s of rows) {
      if (!inWindow(s.session_date, from, to)) continue
      total += Number(s.headcount_total ?? 0)
      dates.add(s.session_date)
    }
    return { total, frequency: dates.size }
  }
  const quartersInWindow = (rows: SessionRow[], from: string, to: string): number[] => {
    const counters = { 1: 0, 2: 0, 3: 0, 4: 0 }
    for (const s of rows) {
      if (!inWindow(s.session_date, from, to)) continue
      const quarter = quarterOf(s.session_date) as 1 | 2 | 3 | 4
      counters[quarter] += Number(s.headcount_total ?? 0)
    }
    return [counters[1], counters[2], counters[3], counters[4]]
  }

  const scopeSessions = sessions.filter((s) => inScopeBranch(s.branch))
  const cur = sumWindow(scopeSessions, windowFrom, windowTo)
  const prior = sumWindow(scopeSessions, priorFrom, priorTo)
  const cmp = compareWindow
    ? sumWindow(scopeSessions, compareWindow.from, compareWindow.to)
    : null
  const cmpAvg = cmp && cmp.frequency > 0 ? Math.round(cmp.total / cmp.frequency) : null
  const curAvg = cur.frequency > 0 ? Math.round(cur.total / cur.frequency) : null
  // last Sunday = the most recent session with a headcount in the window
  const lastSunday = scopeSessions
    .filter((s) => Number(s.headcount_total ?? 0) > 0)
    .sort((a, b) => b.session_date.localeCompare(a.session_date))[0]
  const devotionalSessions = scopeSessions.filter(
    (s) => String(s.session_type ?? '') === 'devotional',
  )
  const devotionalWindow = sumWindow(devotionalSessions, windowFrom, windowTo)
  const devotionalAvg =
    devotionalWindow.frequency > 0
      ? Math.round(devotionalWindow.total / devotionalWindow.frequency)
      : null

  // Conference-centre attendance is its own sheet kind (0188): Prayer / AVS /
  // Conference sessions live on attendance_sessions with
  // session_type='conference_centre'. The centre average uses the Conference
  // service rows, never the branch's ordinary Sunday attendance.
  let conferenceSessions: SessionRow[]
  try {
    conferenceSessions = await readAll<SessionRow>(event, scope, 'attendance_sessions', {
      filter: {
        _and: [
          { session_type: { _eq: 'conference_centre' } },
          { session_date: { _gte: fetchFrom } },
          ...(kind === 'branch' ? [{ branch: { _in: branchIds } }] : []),
        ],
      },
      fields: [
        'id',
        'session_date',
        'headcount_total',
        'branch',
        'session_type',
        'sheet_service_key',
        'session_name',
      ],
    })
  } catch {
    conferenceSessions = []
  }

  // ---- blessings (chunked) ----
  let blessings: BlessingRow[] = []
  try {
    blessings = await readAll<BlessingRow>(event, scope, 'blessings', {
      filter: { service_date: { _gte: fetchFrom, _lte: fetchTo } },
      fields: ['branch', 'blessing_type', 'other_label', 'count', 'service_date'],
    })
  } catch {
    warnings.push({ section: 'blessings', code: 'blessings_unavailable' })
  }
  type BlessingCountKey =
    | 'salvation'
    | 'sanctification'
    | 'baptismHolyGhost'
    | 'reanointing'
    | 'healing'
    | 'other'
  const blessingTypes = [
    'salvation',
    'sanctification',
    'baptism_holy_ghost',
    'reanointing',
    'healing',
    'other',
  ]
  const blankBranch = (): ProfileBlessingBranch => ({
    branch: '',
    branchId: null,
    zoneId: null,
    zoneName: null,
    salvation: 0,
    sanctification: 0,
    baptismHolyGhost: 0,
    reanointing: 0,
    healing: 0,
    other: 0,
    total: 0,
    compareTotal: compareWindow ? 0 : null,
  })
  const scopeBlessings = blessings.filter(
    (b) =>
      inScopeBranch(b.branch) &&
      Boolean(b.service_date) &&
      inWindow(String(b.service_date), windowFrom, windowTo),
  )
  const compareBlessings = compareWindow
    ? blessings.filter(
        (b) =>
          inScopeBranch(b.branch) &&
          Boolean(b.service_date) &&
          inWindow(String(b.service_date), compareWindow.from, compareWindow.to),
      )
    : []
  const perBranchBlessings = new Map<string, ProfileBlessingBranch>()
  const blessingTotals = blankBranch()
  blessingTotals.branch = rootName
  for (const b of scopeBlessings) {
    const type = String(b.blessing_type)
    if (!blessingTypes.includes(type)) continue
    const value = Number(b.count ?? 0)
    blessingTotals[type as BlessingCountKey] += value
    blessingTotals.total += value
    if (b.branch) {
      const branchId = String(b.branch)
      const entry = perBranchBlessings.get(branchId) ?? blankBranch()
      entry.branch = names.get(branchId) ?? branchId
      entry.branchId = branchId
      const meta = zoneMetaForBranch(branchId)
      entry.zoneId = meta.zoneId
      entry.zoneName = meta.zoneName
      entry[type as BlessingCountKey] += value
      entry.total += value
      perBranchBlessings.set(String(b.branch), entry)
    }
  }
  let compareBlessingsTotal: number | null = null
  if (compareWindow) {
    let total = 0
    for (const b of compareBlessings) {
      if (!blessingTypes.includes(String(b.blessing_type))) continue
      const value = Number(b.count ?? 0)
      total += value
      if (b.branch) {
        const key = String(b.branch)
        const entry = perBranchBlessings.get(key) ?? blankBranch()
        entry.branch = names.get(key) ?? key
        entry.branchId = key
        const meta = zoneMetaForBranch(key)
        entry.zoneId = meta.zoneId
        entry.zoneName = meta.zoneName
        entry.compareTotal = (entry.compareTotal ?? 0) + value
        perBranchBlessings.set(key, entry)
      }
    }
    compareBlessingsTotal = total
  }

  // ---- people (chunked) for workers + overview ----
  let people: PersonRow[] = []
  try {
    people = await readAll<PersonRow>(event, scope, 'people', {
      filter: {
        status: { _eq: 'active' },
        branch: kind === 'area' ? undefined : { _in: branchIds },
      },
      fields: ['id', 'branch', 'worker_roles', 'is_youth', 'is_minor', 'status'],
    })
  } catch {
    warnings.push({ section: 'people', code: 'people_unavailable' })
  }
  const scopePeople = people.filter((p) => inScopeBranch(p.branch))

  const workerBranches = new Map<string, ProfileWorkerBranch>()
  const workerTotals = {
    ministers: 0,
    teachers: 0,
    ushers: 0,
    choristers: 0,
    altarWorkers: 0,
    pastors: 0,
    avs: 0,
  }
  for (const person of scopePeople) {
    const roles = Array.isArray(person.worker_roles) ? person.worker_roles : []
    if (roles.length === 0) continue
    const branchId = person.branch ? String(person.branch) : null
    const branchKey = branchId ?? 'No branch'
    const entry = workerBranches.get(branchKey) ?? {
      branch: branchId ? (names.get(branchId) ?? branchId) : 'No branch',
      branchId,
      ...zoneMetaForBranch(branchId),
      ministers: 0,
      teachers: 0,
      ushers: 0,
      choristers: 0,
      altarWorkers: 0,
      pastors: 0,
      total: 0,
    }
    let counted = false
    let countedPastor = false
    for (const role of roles) {
      const trimmed = String(role).trimStart()
      for (const unit of UNITS) {
        if (unit.match.test(trimmed)) {
          entry[unit.key] += 1
          workerTotals[unit.key] += 1
          counted = true
        }
      }
      if (/^pastor(\s|$|\()/i.test(trimmed)) {
        workerTotals.pastors += 1
        if (!countedPastor) {
          entry.pastors += 1
          countedPastor = true
        }
        counted = true
      }
      if (/^avs(\s|$|\()/i.test(trimmed)) {
        workerTotals.avs += 1
        counted = true
      }
    }
    if (counted) {
      entry.total += 1
      workerBranches.set(branchKey, entry)
    }
  }

  // ---- newcomers: visitors register + attendance-sheet newcomer counts +
  // session visitor headcounts (imported history stores visitors there) ----
  const addCounter = (
    map: Map<string, number>,
    branchId: string,
    amount: number,
  ): void => {
    if (!branchId || amount <= 0) return
    map.set(branchId, (map.get(branchId) ?? 0) + amount)
  }
  const visitorsByBranch = new Map<string, number>()
  const compareVisitorsByBranch = new Map<string, number>()
  try {
    const visitors = await readAll<{ branch: string | null; visit_date: string }>(
      event,
      scope,
      'visitors',
      {
        filter: { visit_date: { _gte: fetchFrom, _lte: fetchTo } },
        fields: ['branch', 'visit_date'],
      },
    )
    for (const v of visitors) {
      if (!v.branch || !branchSet.has(String(v.branch))) continue
      const key = String(v.branch)
      const date = String(v.visit_date ?? '')
      if (inWindow(date, windowFrom, windowTo)) addCounter(visitorsByBranch, key, 1)
      if (compareWindow && inWindow(date, compareWindow.from, compareWindow.to)) {
        addCounter(compareVisitorsByBranch, key, 1)
      }
    }
  } catch {
    warnings.push({ section: 'newcomers', code: 'visitors_unavailable' })
  }
  const attendanceNewcomersByBranch = new Map<string, number>()
  const compareAttendanceNewcomersByBranch = new Map<string, number>()
  try {
    const windowSessions = scopeSessions.filter(
      (s) =>
        s.id &&
        (inWindow(s.session_date, windowFrom, windowTo) ||
          (compareWindow !== null &&
            inWindow(s.session_date, compareWindow.from, compareWindow.to))),
    )
    const sessionBranch = new Map(
      windowSessions.map((s) => [String(s.id), s.branch ? String(s.branch) : '']),
    )
    const ids = windowSessions.map((s) => String(s.id))
    if (ids.length > 0) {
      const counts = await readAll<{
        session: string | null
        count: number | null
      }>(event, scope, 'attendance_counts', {
        filter: {
          _and: [{ session: { _in: ids } }, { category: { _eq: 'newcomers' } }],
        },
        fields: ['session', 'count'],
      })
      for (const row of counts) {
        if (!row.session) continue
        const session = windowSessions.find((s) => String(s.id) === String(row.session))
        const branchId = sessionBranch.get(String(row.session)) ?? ''
        if (!session || !branchId || !branchSet.has(branchId)) continue
        const amount = Number(row.count ?? 0)
        if (amount <= 0) continue
        if (inWindow(session.session_date, windowFrom, windowTo)) {
          addCounter(attendanceNewcomersByBranch, branchId, amount)
        }
        if (
          compareWindow &&
          inWindow(session.session_date, compareWindow.from, compareWindow.to)
        ) {
          addCounter(compareAttendanceNewcomersByBranch, branchId, amount)
        }
      }
    }
  } catch {
    // Attendance newcomer counts are a best-effort enrichment of the visitors
    // register; the register count still stands on its own.
  }
  const sessionVisitorHeadcountByBranch = new Map<string, number>()
  const compareSessionVisitorHeadcountByBranch = new Map<string, number>()
  for (const session of scopeSessions) {
    if (!session.branch || !branchSet.has(String(session.branch))) continue
    const amount = Number(session.headcount_visitors ?? 0)
    if (amount <= 0) continue
    if (inWindow(session.session_date, windowFrom, windowTo)) {
      addCounter(sessionVisitorHeadcountByBranch, String(session.branch), amount)
    }
    if (
      compareWindow &&
      inWindow(session.session_date, compareWindow.from, compareWindow.to)
    ) {
      addCounter(compareSessionVisitorHeadcountByBranch, String(session.branch), amount)
    }
  }
  const newcomersByBranch = new Map<string, number>()
  const compareNewcomersByBranch = new Map<string, number>()
  let newcomers = 0
  let compareNewcomers = 0
  for (const branchId of branchSet) {
    // Official newcomer count comes from the newcomer markers register
    // (visitors bio records). Legacy sheet counts/headcount_visitors are a
    // fallback only when the branch has no register records in the window.
    const registered = visitorsByBranch.get(branchId) ?? 0
    const count =
      registered > 0
        ? registered
        : Math.max(
            attendanceNewcomersByBranch.get(branchId) ?? 0,
            sessionVisitorHeadcountByBranch.get(branchId) ?? 0,
          )
    if (count > 0) {
      newcomersByBranch.set(branchId, count)
      newcomers += count
    }
    if (compareWindow) {
      const compareRegistered = compareVisitorsByBranch.get(branchId) ?? 0
      const compareCount =
        compareRegistered > 0
          ? compareRegistered
          : Math.max(
              compareAttendanceNewcomersByBranch.get(branchId) ?? 0,
              compareSessionVisitorHeadcountByBranch.get(branchId) ?? 0,
            )
      if (compareCount > 0) {
        compareNewcomersByBranch.set(branchId, compareCount)
        compareNewcomers += compareCount
      }
    }
  }

  // ---- branches details (per unit rows; single-branch profiles show self) ----
  const branchesDetails: ProfileUnitRow[] = []
  try {
    const detailFields = [
      'id',
      'name',
      'code',
      'branch_type',
      'type_label',
      'pastor',
      'pastor_acting',
      'address',
      'city',
      'state',
      'geo_lat',
      'geo_lng',
      'phone',
      'email',
      'year_founded',
      'status',
      'prayer_room_time_1',
      'prayer_room_time_2',
    ]
    const childFields = kind === 'branch' ? detailFields : [...detailFields, 'zone']
    const children = await readAll<Record<string, unknown>>(event, scope, 'branches', {
      filter:
        kind === 'branch'
          ? { id: { _in: branchIds } }
          : {
              status: { _eq: 'active' },
              zone: kind === 'zone' ? { _eq: id } : undefined,
              area: kind === 'area' ? { _eq: id } : undefined,
            },
      fields: childFields,
      sort: 'name',
    })
    for (const child of children) {
      const childId = String(child.id)
      if (!branchSet.has(childId)) continue
      const childSessions = byBranchSessions.get(childId) ?? []
      const curQ = quartersInWindow(childSessions, windowFrom, windowTo)
      const priorQ = quartersInWindow(childSessions, priorFrom, priorTo)
      const cmpQ = compareWindow
        ? quartersInWindow(childSessions, compareWindow.from, compareWindow.to)
        : null
      const curTotal = curQ.reduce((a, b) => a + b, 0)
      const priorTotal = priorQ.reduce((a, b) => a + b, 0)
      const cmpTotal = cmpQ ? cmpQ.reduce((a, b) => a + b, 0) : 0
      let pastorName: string | null = null
      if (child.pastor) {
        try {
          const pastor = await listItems<{ first_name: string; last_name: string }>(
            event,
            scope,
            'people',
            {
              filter: { id: { _eq: String(child.pastor) } },
              fields: ['first_name', 'last_name'],
              limit: 1,
            },
          )
          const p = pastor.data[0]
          pastorName = p ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() : null
        } catch {
          pastorName = null
        }
      }
      const childZoneId = child.zone
        ? String(child.zone)
        : kind === 'branch'
          ? unitZoneId
          : (branchZoneId.get(childId) ?? unitZoneId)
      branchesDetails.push({
        id: childId,
        name: String(child.name),
        zoneId: childZoneId,
        zoneName: childZoneId ? (zoneNamesById.get(childZoneId) ?? null) : null,
        pastorId: child.pastor ? String(child.pastor) : null,
        pastorName,
        pastorActing: child.pastor_acting === true,
        typeLabel: branchTypeLabel(child.branch_type, child.type_label),
        branchType: String(child.branch_type ?? 'full_fledged'),
        typeLabelRaw:
          child.type_label === null || child.type_label === undefined
            ? null
            : String(child.type_label),
        address: (child.address as string | null) ?? null,
        city: (child.city as string | null) ?? null,
        state: (child.state as string | null) ?? null,
        geoLat:
          child.geo_lat == null || !Number.isFinite(Number(child.geo_lat))
            ? null
            : Number(child.geo_lat),
        geoLng:
          child.geo_lng == null || !Number.isFinite(Number(child.geo_lng))
            ? null
            : Number(child.geo_lng),
        phone: (child.phone as string | null) ?? null,
        email: (child.email as string | null) ?? null,
        yearFounded: typeof child.year_founded === 'number' ? child.year_founded : null,
        prayerRoomTime1: String(child.prayer_room_time_1 ?? '7:30 AM'),
        prayerRoomTime2: String(child.prayer_room_time_2 ?? '8:30 AM'),
        quarters: curQ,
        priorQuarters: priorQ,
        growthPct: growthPct(curTotal, priorTotal),
        compareQuarters: cmpQ,
        compareGrowthPct: cmpQ ? growthPct(curTotal, cmpTotal) : null,
        newcomers: newcomersByBranch.get(childId) ?? 0,
        compareNewcomers: compareWindow
          ? (compareNewcomersByBranch.get(childId) ?? 0)
          : null,
        worshipSessions: curTotal,
      })
    }
  } catch {
    warnings.push({ section: 'branches', code: 'branches_unavailable' })
  }

  // ---- conference centres (filtered branches only) ----
  const conferenceCentres: ProfileConferenceCentre[] = []
  try {
    if (branchIds.length > 0) {
      const centres = await readAll<Record<string, unknown>>(
        event,
        scope,
        'conference_centres',
        {
          filter: { branch: { _in: branchIds }, status: { _eq: 'active' } },
          fields: [
            'id',
            'name',
            'zone',
            'branch',
            'address',
            'location',
            'year_started',
            'leader',
            'avs_coordinator',
            'elementary_superintendent',
            'status',
          ],
          sort: 'name',
        },
      )
      // Import shape: one row per (centre, branch) pair. The centre's average
      // attendance spans all its branch rows inside the filtered set.
      const branchesByCentre = new Map<string, string[]>()
      const firstRowByCentre = new Map<string, Record<string, unknown>>()
      const centreAnchorRow = (centreName: string, row: Record<string, unknown>) =>
        Boolean(
          row.branch &&
          names.get(String(row.branch))?.trim().toLowerCase() ===
            centreName.trim().toLowerCase(),
        )
      for (const centre of centres) {
        const centreName = String(centre.name)
        // A branch profile only carries its own conference centre when that
        // branch is the centre location; connected branches are not centres.
        if (kind === 'branch' && !centreAnchorRow(centreName, centre)) continue
        const existing = firstRowByCentre.get(centreName)
        if (
          !existing ||
          (!centreAnchorRow(centreName, existing) && centreAnchorRow(centreName, centre))
        ) {
          firstRowByCentre.set(centreName, centre)
        }
        const branchId = centre.branch ? String(centre.branch) : null
        if (branchId && branchSet.has(branchId)) {
          const list = branchesByCentre.get(centreName) ?? []
          if (!list.includes(branchId)) list.push(branchId)
          branchesByCentre.set(centreName, list)
        }
      }
      for (const [centreName, centre] of firstRowByCentre) {
        const branchList = branchesByCentre.get(centreName) ?? []
        if (branchList.length === 0) continue
        // Main conference-centre location first (e.g. Oke Aro before Olambe,
        // Oke Oko before Orudu Agira), then the connected branches.
        const anchorName = (value: string | undefined) =>
          (value ?? '').trim().toLowerCase()
        branchList.sort((a, b) => {
          const aAnchor = anchorName(names.get(a)) === centreName.trim().toLowerCase()
          const bAnchor = anchorName(names.get(b)) === centreName.trim().toLowerCase()
          if (aAnchor !== bAnchor) return aAnchor ? -1 : 1
          return (names.get(a) ?? a).localeCompare(names.get(b) ?? b)
        })
        const mainBranchId =
          branchList.find(
            (id) => anchorName(names.get(id)) === centreName.trim().toLowerCase(),
          ) ?? branchList[0]
        const mainLocation = mainBranchId
          ? (names.get(mainBranchId) ?? mainBranchId)
          : centreName
        let avg: number | null = null
        const centreBranchSet = new Set(branchList)
        const centreSessions = conferenceSessions.filter(
          (session) =>
            session.branch &&
            centreBranchSet.has(String(session.branch)) &&
            (String(session.sheet_service_key ?? '') === 'conf_conference' ||
              /^conference/i.test(String(session.session_name ?? ''))),
        )
        if (centreSessions.length > 0) {
          const c = sumWindow(centreSessions, windowFrom, windowTo)
          avg = c.frequency > 0 ? Math.round(c.total / c.frequency) : null
        }
        const leaderName = await resolvePersonName(event, scope, centre.leader)
        const avsName = await resolvePersonName(event, scope, centre.avs_coordinator)
        const elemName = await resolvePersonName(
          event,
          scope,
          centre.elementary_superintendent,
        )
        const centreZoneId = centre.zone ? String(centre.zone) : null
        conferenceCentres.push({
          id: String(centre.id),
          centre: centreName,
          zoneId: centreZoneId,
          zoneName: centreZoneId ? (zoneNamesById.get(centreZoneId) ?? null) : null,
          mainLocation,
          branches: branchList.map((branchId) => names.get(branchId) ?? branchId),
          leaderId: centre.leader ? String(centre.leader) : null,
          leaderName,
          avsCoordinatorId: centre.avs_coordinator
            ? String(centre.avs_coordinator)
            : null,
          avsCoordinatorName: avsName,
          elementarySuperintendentId: centre.elementary_superintendent
            ? String(centre.elementary_superintendent)
            : null,
          elementarySuptName: elemName,
          yearStarted:
            typeof centre.year_started === 'number' ? centre.year_started : null,
          address: (centre.address as string | null) ?? null,
          location: (centre.location as string | null) ?? null,
          avgAttendance: avg,
        })
      }
      conferenceCentres.sort((a, b) => a.centre.localeCompare(b.centre))
    }
  } catch {
    warnings.push({ section: 'conference', code: 'conference_unavailable' })
  }

  // ---- Bible Study Centres (list + detail for profiles/Telegram) ----
  const bibleStudyCentres: ProfileBibleStudyCentre[] = []
  try {
    const bscRows = await readAll<Record<string, unknown>>(
      event,
      scope,
      'bible_study_centres',
      {
        filter: {
          parent_branch: { _in: branchIds },
          status: { _eq: 'active' },
        },
        fields: [
          'id',
          'name',
          'code',
          'parent_branch',
          'zone',
          'leader',
          'address',
          'location',
          'status',
        ],
        sort: 'name',
      },
    )
    for (const row of bscRows) {
      const branchId = row.parent_branch ? String(row.parent_branch) : null
      if (branchId && !branchSet.has(branchId)) continue
      const zoneId = row.zone
        ? String(row.zone)
        : branchId
          ? (branchZoneId.get(branchId) ?? null)
          : null
      const leaderId = row.leader ? String(row.leader) : null
      bibleStudyCentres.push({
        id: String(row.id),
        name: String(row.name ?? 'Bible Study Centre'),
        code: row.code ? String(row.code) : null,
        branchId,
        branch: branchId ? (names.get(branchId) ?? branchId) : null,
        zoneId,
        zoneName: zoneId ? (zoneNamesById.get(zoneId) ?? null) : null,
        leaderId,
        leaderName: leaderId ? await resolvePersonName(event, scope, leaderId) : null,
        address: (row.address as string | null) ?? null,
        location: (row.location as string | null) ?? null,
        status: row.status ? String(row.status) : 'active',
      })
    }
  } catch {
    warnings.push({ section: 'bscs', code: 'bsc_list_unavailable' })
  }

  // ---- outreach (per branch: centres by category + secretaries) ----
  const outreach = {
    primary: 0,
    secondary: 0,
    other: 0,
    compareTotal: null as number | null,
    perBranch: [] as ProfileOutreachBranch[],
  }
  const perBranchAvs: ProfileAvsBranch[] = []
  try {
    const locations = await readAll<Record<string, unknown>>(
      event,
      scope,
      'outreach_locations',
      {
        filter: { branch: { _in: branchIds } },
        fields: ['id', 'branch', 'category', 'name', 'created_at'],
      },
    )
    const avsMap = new Map<string, ProfileAvsBranch>()
    let compareOutreachCount = 0
    for (const loc of locations) {
      if (!loc.branch || !branchSet.has(String(loc.branch))) continue
      const category = String(loc.category ?? 'other')
      const createdAt = loc.created_at ? String(loc.created_at).slice(0, 10) : ''
      if (
        compareWindow &&
        createdAt &&
        inWindow(createdAt, compareWindow.from, compareWindow.to)
      ) {
        compareOutreachCount += 1
      }
      if (category === 'primary_school') outreach.primary += 1
      else if (category === 'secondary_school') outreach.secondary += 1
      else outreach.other += 1
      if (loc.branch && branchSet.has(String(loc.branch))) {
        const key = String(loc.branch)
        const entry = avsMap.get(key) ?? {
          branch: names.get(key) ?? key,
          branchId: key,
          ...zoneMetaForBranch(key),
          avsLeader: null,
          secretaries: 0,
          bsc: 0,
          primary: 0,
          secondary: 0,
          other: 0,
          total: 0,
        }
        if (category === 'primary_school') entry.primary += 1
        else if (category === 'secondary_school') entry.secondary += 1
        else entry.other += 1
        entry.total += 1
        avsMap.set(key, entry)
      }
    }
    outreach.compareTotal = compareWindow ? compareOutreachCount : null
    // AVS leader per branch: the branch's AVS department leader (departments AVS + leader_person)
    const avsDepartments = await readAll<Record<string, unknown>>(
      event,
      scope,
      'departments',
      {
        filter: {
          _or: [{ code: { _eq: 'AVS' } }, { code: { _starts_with: 'AVS-' } }],
          status: { _eq: 'active' },
        },
        fields: ['id', 'name', 'branch', 'leader_person'],
      },
    )
    for (const dept of avsDepartments) {
      if (!dept.branch || !branchSet.has(String(dept.branch))) continue
      const key = String(dept.branch)
      const entry = avsMap.get(key) ?? {
        branch: names.get(key) ?? key,
        branchId: key,
        ...zoneMetaForBranch(key),
        avsLeader: null,
        secretaries: 0,
        bsc: 0,
        primary: 0,
        secondary: 0,
        other: 0,
        total: 0,
      }
      if (dept.leader_person)
        entry.avsLeader = await resolvePersonName(event, scope, dept.leader_person)
      avsMap.set(key, entry)
    }
    for (const [, entry] of avsMap) {
      perBranchAvs.push(entry)
      outreach.perBranch.push({
        branch: entry.branch,
        branchId: entry.branchId,
        zoneId: entry.zoneId,
        zoneName: entry.zoneName,
        primary: entry.primary,
        secondary: entry.secondary,
        other: entry.other,
        total: entry.total,
      })
    }
    perBranchAvs.sort((a, b) => a.branch.localeCompare(b.branch))
    outreach.perBranch.sort((a, b) => a.branch.localeCompare(b.branch))
  } catch {
    warnings.push({ section: 'outreach', code: 'outreach_unavailable' })
  }

  // ---- departmental heads (management team) ----
  const managementTeam: ProfileManagementHead[] = []
  try {
    const depts = await readAll<Record<string, unknown>>(event, scope, 'departments', {
      filter: { status: { _eq: 'active' } },
      fields: [
        'id',
        'name',
        'department_type',
        'branch',
        'zone',
        'area',
        'leader_person',
        'status',
      ],
      sort: 'name',
    })
    for (const dept of depts) {
      const dBranch = dept.branch ? String(dept.branch) : null
      const dZone = dept.zone ? String(dept.zone) : null
      const dArea = dept.area ? String(dept.area) : null
      const coversUnit =
        kind === 'area'
          ? true
          : kind === 'zone'
            ? dBranch !== null
              ? branchSet.has(dBranch)
              : dZone !== null
                ? dZone === id
                : dArea !== null && dArea === unitAreaId
            : dBranch !== null
              ? dBranch === unitBranchId
              : dZone !== null
                ? dZone === unitZoneId
                : dArea !== null && dArea === unitAreaId
      if (!coversUnit) continue
      if (!dept.leader_person) continue
      const leaderName = await resolvePersonName(event, scope, dept.leader_person)
      managementTeam.push({
        departmentId: String(dept.id),
        department: String(dept.name),
        type: String(dept.department_type ?? 'group'),
        leaderName,
      })
    }
  } catch {
    warnings.push({ section: 'management', code: 'departments_unavailable' })
  }

  // ---- leadership coverage (board Dec 2026): every leadership role whose
  // department placement covers this unit — branch departments, the zone
  // department above them, and the area department above that. ----
  const leadershipCoverage: ProfileLeadershipEntry[] = []
  try {
    const allDepts = await readAll<Record<string, unknown>>(event, scope, 'departments', {
      filter: { status: { _eq: 'active' } },
      fields: ['id', 'name', 'branch', 'zone', 'area'],
    })
    const zoneRows = await readAll<Record<string, unknown>>(event, scope, 'zones', {
      fields: ['id', 'name', 'area'],
    }).catch(() => [])
    const areaRows = await readAll<Record<string, unknown>>(event, scope, 'areas', {
      fields: ['id', 'name'],
    }).catch(() => [])
    const zoneNameById = new Map(
      zoneRows.map((z) => [String(z.id), String(z.name ?? '')]),
    )
    const zoneAreaById = new Map(
      zoneRows.map((z) => [String(z.id), z.area ? String(z.area) : null]),
    )
    const areaNameById = new Map(
      areaRows.map((a) => [String(a.id), String(a.name ?? '')]),
    )
    const covers = (d: Record<string, unknown>): boolean => {
      const dBranch = d.branch ? String(d.branch) : null
      const dZone = d.zone ? String(d.zone) : null
      const dArea = d.area ? String(d.area) : null
      // Most-specific placement wins: a branch department belongs only to
      // that branch even though it also carries the area denormalisation.
      if (kind === 'branch') {
        if (dBranch !== null) return dBranch === unitBranchId
        if (dZone !== null) return dZone === unitZoneId
        return dArea !== null && dArea === unitAreaId
      }
      if (kind === 'zone') {
        if (dBranch !== null) return branchIds.includes(dBranch)
        if (dZone !== null) return dZone === id
        return dArea !== null && dArea === unitAreaId
      }
      if (dBranch !== null) return branchIds.includes(dBranch)
      if (dZone !== null) return zoneAreaById.get(dZone) === id
      return dArea === id
    }
    const covering = allDepts.filter(covers)
    if (covering.length > 0) {
      const deptById = new Map(covering.map((d) => [String(d.id), d]))
      const junctions = await readAll<Record<string, unknown>>(
        event,
        scope,
        'people_departments',
        {
          filter: {
            _and: [
              { departments: { _in: covering.map((d) => String(d.id)) } },
              { status: { _eq: 'active' } },
              { role: { _in: ['leader', 'assistant', 'treasurer', 'secretary'] } },
            ],
          },
          fields: ['people', 'departments', 'role'],
        },
      )
      const nameCache = new Map<string, string | null>()
      const nameFor = async (personId: string) => {
        if (!nameCache.has(personId)) {
          nameCache.set(
            personId,
            await resolvePersonName(event, scope, personId).catch(() => null),
          )
        }
        return nameCache.get(personId) ?? null
      }
      for (const junction of junctions) {
        const dept = deptById.get(String(junction.departments))
        if (!dept || !junction.people) continue
        const level: ProfileLeadershipEntry['level'] = dept.branch
          ? 'branch'
          : dept.zone
            ? 'zone'
            : 'area'
        const scopeLabel = dept.branch
          ? `Branch · ${names.get(String(dept.branch)) ?? 'Unknown branch'}`
          : dept.zone
            ? `Zone · ${zoneNameById.get(String(dept.zone)) ?? 'Unknown zone'}`
            : `Area · ${areaNameById.get(String(dept.area)) ?? 'Area'}`
        leadershipCoverage.push({
          personId: String(junction.people),
          personName: (await nameFor(String(junction.people))) ?? 'Unknown',
          departmentId: String(dept.id),
          department: String(dept.name ?? ''),
          role: String(junction.role ?? 'member'),
          level,
          scopeLabel,
        })
      }
      const roleRank: Record<string, number> = {
        leader: 0,
        assistant: 1,
        treasurer: 2,
        secretary: 3,
      }
      const levelRank: Record<string, number> = { branch: 0, zone: 1, area: 2 }
      leadershipCoverage.sort(
        (a, b) =>
          (levelRank[a.level] ?? 9) - (levelRank[b.level] ?? 9) ||
          a.department.localeCompare(b.department) ||
          (roleRank[a.role] ?? 9) - (roleRank[b.role] ?? 9) ||
          a.personName.localeCompare(b.personName),
      )
    }
  } catch {
    warnings.push({ section: 'leadership', code: 'leadership_unavailable' })
  }

  // ---- finance (role-gated) ----
  const financeVisible = can(scope, 'branch_financial_records', 'read')
  const finance = {
    visible: financeVisible,
    incomeTotal: null as number | null,
    compareIncomeTotal: null as number | null,
    monthly: [] as Array<{ month: string; income: number }>,
    perBranch: [] as ProfileFinanceBranch[],
  }
  if (financeVisible) {
    try {
      const records = await readAll<Record<string, unknown>>(
        event,
        scope,
        'branch_financial_records',
        {
          filter: {
            month: {
              _gte: `${fetchFrom.slice(0, 7)}-01`,
              _lte: `${fetchTo.slice(0, 7)}-31`,
            },
            branch: kind === 'area' ? undefined : { _in: branchIds },
          },
          fields: ['month', 'income', 'branch'],
          sort: 'month',
        },
      )
      let total = 0
      let compareTotal = 0
      const monthly = new Map<string, number>()
      const perBranchMap = new Map<string, ProfileFinanceBranch>()
      for (const branchId of branchSet) {
        perBranchMap.set(branchId, {
          branch: names.get(branchId) ?? branchId,
          branchId,
          ...zoneMetaForBranch(branchId),
          income: 0,
          compareIncome: compareWindow ? 0 : null,
        })
      }
      for (const record of records) {
        if (record.branch && !branchSet.has(String(record.branch))) continue
        const income = Number(record.income ?? 0)
        const month = String(record.month).slice(0, 7)
        const monthStart = `${month}-01`
        if (inWindow(monthStart, windowFrom, windowTo)) {
          total += income
          monthly.set(month, (monthly.get(month) ?? 0) + income)
          if (record.branch) {
            const entry = perBranchMap.get(String(record.branch))
            if (entry) entry.income += income
          }
        }
        if (compareWindow && inWindow(monthStart, compareWindow.from, compareWindow.to)) {
          compareTotal += income
          if (record.branch) {
            const entry = perBranchMap.get(String(record.branch))
            if (entry) entry.compareIncome = (entry.compareIncome ?? 0) + income
          }
        }
      }
      finance.incomeTotal = total
      finance.compareIncomeTotal = compareWindow ? compareTotal : null
      finance.monthly = [...monthly.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, income]) => ({ month, income }))
      finance.perBranch = [...perBranchMap.values()].sort((a, b) =>
        a.branch.localeCompare(b.branch),
      )
    } catch {
      warnings.push({ section: 'finance', code: 'finance_unavailable' })
    }
  }

  // ---- events + expenses (role-gated) ----
  const eventsSection = {
    visible: can(scope, 'events', 'read'),
    expensesTotal: null as number | null,
    compareCount: null as number | null,
    upcoming: [] as Array<{ id: string; title: string; startAt: string }>,
    recent: [] as Array<{ id: string; title: string; startAt: string }>,
    perBranch: [] as ProfileEventBranch[],
  }
  try {
    const now = new Date().toISOString()
    const events = await readAll<Record<string, unknown>>(event, scope, 'events', {
      filter: {
        status: { _eq: 'published' },
      },
      fields: ['id', 'title', 'start_at', 'status', 'branch'],
      sort: '-start_at',
    })
    const scopedEvents = events.filter((e) => {
      const branchId = e.branch ? String(e.branch) : null
      return !branchId || branchSet.has(branchId)
    })
    const shaped = scopedEvents.map((e) => ({
      id: String(e.id),
      title: String(e.title ?? 'Event'),
      startAt: String(e.start_at ?? ''),
      branch: e.branch ? String(e.branch) : null,
    }))
    eventsSection.upcoming = shaped
      .filter((e) => e.startAt >= now)
      .sort((a, b) => a.startAt.localeCompare(b.startAt))
      .slice(0, 5)
      .map(({ id, title, startAt }) => ({ id, title, startAt }))
    eventsSection.recent = shaped
      .filter((e) => e.startAt < now)
      .sort((a, b) => b.startAt.localeCompare(a.startAt))
      .slice(0, 5)
      .map(({ id, title, startAt }) => ({ id, title, startAt }))
    const eventBranchMap = new Map<string, ProfileEventBranch>()
    for (const branchId of branchSet) {
      eventBranchMap.set(branchId, {
        branch: names.get(branchId) ?? branchId,
        branchId,
        ...zoneMetaForBranch(branchId),
        count: 0,
        upcoming: 0,
        recent: 0,
        expensesTotal: null,
        compareCount: compareWindow ? 0 : null,
      })
    }
    let compareEventCount = 0
    for (const event of shaped) {
      const eventDate = event.startAt.slice(0, 10)
      if (!event.branch) continue
      const entry = eventBranchMap.get(event.branch)
      if (!entry) continue
      const inCurrent = eventDate && inWindow(eventDate, windowFrom, windowTo)
      if (event.startAt >= now) entry.upcoming += 1
      else entry.recent += 1
      if (inCurrent) entry.count += 1
      if (
        compareWindow &&
        eventDate &&
        inWindow(eventDate, compareWindow.from, compareWindow.to)
      ) {
        entry.compareCount = (entry.compareCount ?? 0) + 1
        compareEventCount += 1
      }
    }
    eventsSection.compareCount = compareWindow ? compareEventCount : null
    if (can(scope, 'event_expenses', 'read')) {
      const expenses = await readAll<{
        amount: number | null
        spent_on: string | null
        branch: string | null
      }>(event, scope, 'event_expenses', {
        filter: { spent_on: { _gte: fetchFrom, _lte: fetchTo } },
        fields: ['amount', 'spent_on', 'branch'],
      })
      let total = 0
      for (const expense of expenses) {
        if (expense.branch && !branchSet.has(String(expense.branch))) continue
        const spentOn = expense.spent_on ? String(expense.spent_on) : ''
        // Area-wide expenses without a branch belong to the unit total only.
        const entry = expense.branch
          ? eventBranchMap.get(String(expense.branch))
          : undefined
        if (entry && entry.expensesTotal === null) entry.expensesTotal = 0
        if (spentOn && inWindow(spentOn, windowFrom, windowTo)) {
          const amount = Number(expense.amount ?? 0)
          total += amount
          if (entry) entry.expensesTotal = (entry.expensesTotal ?? 0) + amount
        }
      }
      eventsSection.expensesTotal = total
    }
    eventsSection.perBranch = [...eventBranchMap.values()].sort((a, b) =>
      a.branch.localeCompare(b.branch),
    )
  } catch {
    warnings.push({ section: 'events', code: 'events_unavailable' })
  }

  // ---- transfers (branch-level in/out) ----
  const transfers = { inCount: 0, outCount: 0 }
  try {
    const rows = await readAll<Record<string, unknown>>(event, scope, 'transfers', {
      filter: {
        _or: [{ from_branch: { _in: branchIds } }, { to_branch: { _in: branchIds } }],
        request_date: { _gte: windowFrom },
      },
      fields: ['from_branch', 'to_branch'],
    })
    for (const row of rows) {
      const from = row.from_branch ? String(row.from_branch) : null
      const to = row.to_branch ? String(row.to_branch) : null
      if (from && branchSet.has(from) && (!to || !branchSet.has(to)))
        transfers.outCount += 1
      else if (to && branchSet.has(to) && (!from || !branchSet.has(from)))
        transfers.inCount += 1
    }
  } catch {
    warnings.push({ section: 'transfers', code: 'transfers_unavailable' })
  }

  // ---- timeline ----
  const timeline: ProfileTimelineItem[] = []
  try {
    const foundingRows = await readAll<Record<string, unknown>>(
      event,
      scope,
      'branches',
      {
        filter: { id: { _in: branchIds }, year_founded: { _nnull: true } },
        fields: ['id', 'name', 'year_founded'],
      },
    )
    for (const row of foundingRows) {
      const y = Number(row.year_founded)
      if (!Number.isFinite(y) || y <= 1800) continue
      timeline.push({
        date: `${y}-01-01`,
        kind: 'founded',
        title: `${String(row.name)} founded`,
        detail: null,
      })
    }
    for (const centre of conferenceCentres) {
      if (!centre.yearStarted) continue
      timeline.push({
        date: `${centre.yearStarted}-01-01`,
        kind: 'conference',
        title: `${centre.centre} conference centre started`,
        detail: null,
      })
    }
    for (const e of [...eventsSection.recent].reverse()) {
      timeline.push({
        date: e.startAt.slice(0, 10),
        kind: 'event',
        title: e.title,
        detail: null,
      })
    }
    timeline.sort((a, b) => a.date.localeCompare(b.date))
  } catch {
    warnings.push({ section: 'timeline', code: 'timeline_unavailable' })
  }

  // ---- assemble ----
  const activePeople = scopePeople.filter((p) => p.status === 'active').length
  const youth = scopePeople.filter((p) => p.is_youth === true).length
  const minors = scopePeople.filter((p) => p.is_minor === true).length

  const overviewCounts = {
    branches:
      kind === 'branch' ? 1 : await countBranches(event, scope, kind, id, branchIds),
    fullyFormed: 0,
    semiFormed: 0,
    worshipCentres: 0,
    bscs: 0,
    conferenceCentres: conferenceCentres.length,
    conferenceBranches: conferenceCentres.reduce((sum, c) => sum + c.branches.length, 0),
    newcomers,
    compareNewcomers: compareWindow ? compareNewcomers : null,
    people: activePeople,
    active: activePeople,
    youth,
    minors,
  }
  // branch types: fully formed vs semi (register: branch_type)
  try {
    const typeRows = await readAll<Record<string, unknown>>(event, scope, 'branches', {
      filter:
        kind === 'branch'
          ? { id: { _in: branchIds } }
          : {
              status: { _eq: 'active' },
              zone: kind === 'zone' ? { _eq: id } : undefined,
            },
      fields: ['id', 'branch_type'],
    })
    for (const row of typeRows) {
      const t = String(row.branch_type ?? '')
      if (t === 'afwc' || t === 'worship_centre') overviewCounts.worshipCentres += 1
      if (t === 'full_fledged' || t === 'branch' || t === 'main') {
        overviewCounts.fullyFormed += 1
      }
      if (t === 'semi_formed' || t === 'preaching_station' || t === 'semi') {
        overviewCounts.semiFormed += 1
      }
    }
  } catch {
    warnings.push({ section: 'types', code: 'types_unavailable' })
  }
  overviewCounts.bscs = bibleStudyCentres.length

  return {
    kind,
    id,
    name: rootName,
    subtitle: rootSubtitle,
    code: rootCode,
    leadership,
    year: effYear,
    priorYear: effPriorYear,
    from: windowFrom,
    to: windowTo,
    compare: compareWindow
      ? { from: compareWindow.from, to: compareWindow.to, year: compareWindow.year }
      : null,
    unitAreaId,
    unitZoneId,
    unitBranchId,
    overview: overviewCounts,
    attendance: {
      avg: cur.frequency > 0 ? Math.round(cur.total / cur.frequency) : null,
      priorAvg: prior.frequency > 0 ? Math.round(prior.total / prior.frequency) : null,
      growthPct: growthPct(
        cur.frequency > 0 ? Math.round(cur.total / cur.frequency) : null,
        prior.frequency > 0 ? Math.round(prior.total / prior.frequency) : null,
      ),
      lastSunday: lastSunday ? Number(lastSunday.headcount_total ?? 0) : null,
      frequency: cur.frequency,
      devotionalAvg,
      quarters: quartersInWindow(scopeSessions, windowFrom, windowTo),
      priorQuarters: quartersInWindow(scopeSessions, priorFrom, priorTo),
      compareAvg: cmpAvg,
      compareGrowthPct: cmp ? growthPct(curAvg, cmpAvg) : null,
      compareQuarters: compareWindow
        ? quartersInWindow(scopeSessions, compareWindow.from, compareWindow.to)
        : null,
    },
    blessings: {
      salvation: blessingTotals.salvation,
      sanctification: blessingTotals.sanctification,
      baptismHolyGhost: blessingTotals.baptismHolyGhost,
      reanointing: blessingTotals.reanointing,
      healing: blessingTotals.healing,
      other: blessingTotals.other,
      total: blessingTotals.total,
      compareTotal: compareBlessingsTotal,
      perBranch: [...perBranchBlessings.values()].sort((a, b) =>
        a.branch.localeCompare(b.branch),
      ),
    },
    workers: {
      ministers: workerTotals.ministers,
      teachers: workerTotals.teachers,
      ushers: workerTotals.ushers,
      choristers: workerTotals.choristers,
      altarWorkers: workerTotals.altarWorkers,
      pastors: workerTotals.pastors,
      avs: workerTotals.avs,
      total:
        (workerTotals.ministers ?? 0) +
        (workerTotals.teachers ?? 0) +
        (workerTotals.ushers ?? 0) +
        (workerTotals.choristers ?? 0) +
        (workerTotals.altarWorkers ?? 0),
      perBranch: [...workerBranches.values()].sort((a, b) =>
        a.branch.localeCompare(b.branch),
      ),
    },
    avs: {
      leaders: perBranchAvs
        .map((a) => a.avsLeader)
        .filter((n): n is string => Boolean(n)),
      perBranch: perBranchAvs,
    },
    outreach,
    branchesDetails: branchesDetails.sort((a, b) => a.name.localeCompare(b.name)),
    bibleStudyCentres,
    conferenceCentres,
    managementTeam,
    leadershipCoverage,
    finance,
    events: eventsSection,
    transfers,
    history,
    frontagePhoto,
    timeline: timeline.slice(-40),
    warnings,
  }
}

async function countBranches(
  event: H3Event,
  scope: PortalScope,
  kind: ProfileKind,
  id: string,
  branchIds: string[],
): Promise<number> {
  return branchIds.length
}

// unused-import guard for helpers kept for the zone/area flows
void zoneScopeFilter
void scopeFilter
void mergeFilters
