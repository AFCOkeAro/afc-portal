import type { H3Event } from 'h3'
import { resolvePrayerRoomTimes } from '@afc/shared'
import { weeklyFetch } from './attendance-weekly'

export interface AttendanceSummaryRow {
  category: string
  label: string
  male: number | null
  female: number | null
  total: number | null
}

export interface AttendanceSummaryService {
  key: string
  label: string
  sessionName: string | null
  held: boolean
  preacherName: string | null
  sermonTopic: string | null
  lessonNumber: string | null
  lessonTitle: string | null
  rows: AttendanceSummaryRow[]
  total: number
}

export interface AttendanceBranchReport {
  branchId: string
  branchName: string
  zoneId: string | null
  zoneName: string
  areaId: string | null
  areaName: string
  hasSheet: boolean
  sheetId: string | null
  services: AttendanceSummaryService[]
  serviceTotals: Record<string, number>
  totalAttendance: number
  bibleStudyTotal: number
  bibleStudyServices: AttendanceSummaryService[]
  blessings: number
  blessingsBreakdown: {
    salvation: number
    sanctification: number
    baptism_holy_ghost: number
    healing: number
    reanointing: number
    other_count: number
  }
  newcomers: number
  childDedications: number
}

export interface AttendanceTotals {
  branches: number
  recorded: number
  prayer_room: number
  sunday_school: number
  elementary: number
  devotional_children: number
  devotional_adults: number
  afternoon_sunday_school: number
  youth: number
  revival: number
  totalAttendance: number
  bibleStudyTotal: number
  blessings: number
  newcomers: number
  childDedications: number
}

export interface AttendanceZoneReport {
  zoneId: string
  zoneName: string
  areaId: string | null
  areaName: string
  branchCount: number
  recordedCount: number
  totals: AttendanceTotals
  branches: AttendanceBranchReport[]
}

export interface AttendanceSummaryReport {
  date: string
  previousWednesday: string
  scopeType: 'branch' | 'zone' | 'area' | 'all'
  scopeId: string | null
  scopeName: string
  branches: AttendanceBranchReport[]
  zones: AttendanceZoneReport[]
  totals: AttendanceTotals
}

interface RawBranch {
  id: string
  name: string
  zone?: string | null
  area?: string | null
  status?: string | null
  prayer_room_time_1?: string | null
  prayer_room_time_2?: string | null
}
interface RawZone {
  id: string
  name: string
  area?: string | null
  status?: string | null
}
interface RawArea {
  id: string
  name: string
  status?: string | null
}
interface RawSheet {
  id: string
  branch?: string | null
  zone?: string | null
  kind: string
  service_date: string
  salvation?: number | null
  sanctification?: number | null
  baptism_holy_ghost?: number | null
  healing?: number | null
  reanointing?: number | null
  other_count?: number | null
  child_dedication_count?: number | null
  child_dedications?: Array<{ children?: Array<{ name: string }> }> | null
}
interface RawSession {
  id: string
  sheet_id?: string | null
  branch?: string | null
  session_date?: string | null
  sheet_service_key?: string | null
  session_type?: string | null
  session_name?: string | null
  held?: boolean | null
  is_special?: boolean | null
  special_note?: string | null
  preacher_name?: string | null
  sermon_topic?: string | null
  lesson_number?: string | null
  lesson_title?: string | null
  bsc?: string | null
  headcount_total?: number | null
}
interface RawCount {
  session?: string | null
  category?: string | null
  category_other_label?: string | null
  sex?: string | null
  count?: number | null
}
interface RawVisitor {
  id: string
  branch?: string | null
  visit_date?: string | null
}

export const ATTENDANCE_SUMMARY_SERVICE_DEFS: Array<{ key: string; label: string }> = [
  { key: 'prayer_room', label: 'Prayer Room' },
  { key: 'sunday_school', label: 'Adult Sunday School' },
  { key: 'elementary', label: 'Elementary Sunday School' },
  { key: 'devotional_children', label: 'Elementary Service' },
  { key: 'devotional_adults', label: 'Adults Devotional Service' },
  { key: 'afternoon_sunday_school', label: 'Afternoon Sunday School' },
  { key: 'youth', label: 'Young People Service' },
  { key: 'revival', label: 'Evening Revival and Evangelistic Service' },
]

const LEGACY_KEYS: Record<string, string> = {
  prayer_room: 'prayer_room',
  prayer_session: 'prayer_room',
  sunday_school: 'sunday_school',
  elementary: 'elementary',
  devotional: 'devotional_adults',
  sunday_service: 'devotional_adults',
  youth_service: 'youth',
  revival_service: 'revival',
}

export function previousWednesdayKey(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return date
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 4) % 7))
  return d.toISOString().slice(0, 10)
}

function round(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

function rowTotal(row: AttendanceSummaryRow): number {
  if (row.male != null || row.female != null) {
    return round(row.male) + round(row.female)
  }
  return round(row.total)
}

function labelFor(
  category: string,
  other: string | null,
  times: [string, string],
): string {
  if (category === 'prayer_0730') return `Prayer Room — ${times[0]}`
  if (category === 'prayer_0830') return `Prayer Room — ${times[1]}`
  if (other) return other
  const known: Record<string, string> = {
    adults: 'Adults',
    adults_teachers: 'Adults / Teachers',
    children: 'Children',
    youth: 'Youth',
    teens: 'Teens',
    teachers: 'Teachers',
    avs: 'AVS members',
    visitors: 'Visitors',
    secretaries: 'Secretaries',
    senior_friends: 'Senior Friends',
    spillover: 'Spillover',
    other: 'Other',
    newcomers: 'Newcomers',
    members: 'Attendance',
  }
  return known[category] ?? category
}

function emptyTotals(): AttendanceTotals {
  return {
    branches: 0,
    recorded: 0,
    prayer_room: 0,
    sunday_school: 0,
    elementary: 0,
    devotional_children: 0,
    devotional_adults: 0,
    afternoon_sunday_school: 0,
    youth: 0,
    revival: 0,
    totalAttendance: 0,
    bibleStudyTotal: 0,
    blessings: 0,
    newcomers: 0,
    childDedications: 0,
  }
}

function addBranchToTotals(
  totals: AttendanceTotals,
  branch: AttendanceBranchReport,
): void {
  totals.branches += 1
  if (branch.hasSheet) totals.recorded += 1
  totals.prayer_room += branch.serviceTotals.prayer_room ?? 0
  totals.sunday_school += branch.serviceTotals.sunday_school ?? 0
  totals.elementary += branch.serviceTotals.elementary ?? 0
  totals.devotional_children += branch.serviceTotals.devotional_children ?? 0
  totals.devotional_adults += branch.serviceTotals.devotional_adults ?? 0
  totals.afternoon_sunday_school += branch.serviceTotals.afternoon_sunday_school ?? 0
  totals.youth += branch.serviceTotals.youth ?? 0
  totals.revival += branch.serviceTotals.revival ?? 0
  totals.totalAttendance += branch.totalAttendance
  totals.bibleStudyTotal += branch.bibleStudyTotal
  totals.blessings += branch.blessings
  totals.newcomers += branch.newcomers
  totals.childDedications += branch.childDedications
}

export async function loadAttendanceSummaryReport(
  event: H3Event,
  token: string,
  options: {
    date: string
    scopeType?: 'branch' | 'zone' | 'area' | 'all'
    branchId?: string | null
    zoneId?: string | null
    areaId?: string | null
  },
): Promise<AttendanceSummaryReport> {
  const date = options.date
  const prevWed = previousWednesdayKey(date)
  const [branchesRes, zonesRes, areasRes] = await Promise.all([
    weeklyFetch<{ data: RawBranch[] }>(event, token, '/items/branches', {
      query: {
        fields: 'id,name,zone,area,status,prayer_room_time_1,prayer_room_time_2',
        sort: 'name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as RawBranch[] })),
    weeklyFetch<{ data: RawZone[] }>(event, token, '/items/zones', {
      query: { fields: 'id,name,area,status', sort: 'name', limit: -1 },
    }).catch(() => ({ data: [] as RawZone[] })),
    weeklyFetch<{ data: RawArea[] }>(event, token, '/items/areas', {
      query: { fields: 'id,name,status', sort: 'name', limit: -1 },
    }).catch(() => ({ data: [] as RawArea[] })),
  ])
  const allBranches = branchesRes.data.filter(
    (b) => !b.status || String(b.status) === 'active',
  )
  const allZones = zonesRes.data.filter((z) => !z.status || String(z.status) === 'active')
  const allAreas = areasRes.data.filter((a) => !a.status || String(a.status) === 'active')
  const zoneById = new Map(allZones.map((z) => [String(z.id), z]))
  const areaById = new Map(allAreas.map((a) => [String(a.id), a]))

  const scopeType = options.scopeType ?? 'all'
  const scopeId = options.branchId ?? options.zoneId ?? options.areaId ?? null
  let branches = allBranches
  let zones = allZones
  let scopeName = 'All branches'
  if (scopeType === 'branch' && options.branchId) {
    branches = allBranches.filter((b) => String(b.id) === String(options.branchId))
    scopeName = branches[0]?.name ?? 'Branch'
  } else if (scopeType === 'zone' && options.zoneId) {
    branches = allBranches.filter((b) => String(b.zone ?? '') === String(options.zoneId))
    zones = allZones.filter((z) => String(z.id) === String(options.zoneId))
    scopeName = zoneById.get(String(options.zoneId))?.name ?? 'Zone'
  } else if (scopeType === 'area' && options.areaId) {
    branches = allBranches.filter((b) => String(b.area ?? '') === String(options.areaId))
    zones = allZones.filter((z) => String(z.area ?? '') === String(options.areaId))
    scopeName = areaById.get(String(options.areaId))?.name ?? 'Area'
  }

  const branchIds = branches.map((b) => String(b.id))
  const [sundaySheetsRes, bibleSheetsRes, legacyRes, visitorsRes] = branchIds.length
    ? await Promise.all([
        weeklyFetch<{ data: RawSheet[] }>(event, token, '/items/attendance_sheets', {
          query: {
            filter: {
              _and: [
                { kind: { _eq: 'sunday' } },
                { service_date: { _eq: date } },
                { branch: { _in: branchIds } },
              ],
            },
            fields:
              'id,branch,zone,kind,service_date,salvation,sanctification,baptism_holy_ghost,healing,reanointing,other_count,child_dedication_count,child_dedications',
            limit: -1,
          },
        }).catch(() => ({ data: [] as RawSheet[] })),
        weeklyFetch<{ data: RawSheet[] }>(event, token, '/items/attendance_sheets', {
          query: {
            filter: {
              _and: [
                { kind: { _eq: 'bible_study' } },
                { service_date: { _eq: prevWed } },
                { branch: { _in: branchIds } },
              ],
            },
            fields: 'id,branch,zone,kind,service_date',
            limit: -1,
          },
        }).catch(() => ({ data: [] as RawSheet[] })),
        weeklyFetch<{ data: RawSession[] }>(event, token, '/items/attendance_sessions', {
          query: {
            filter: {
              _and: [
                { branch: { _in: branchIds } },
                { session_date: { _eq: date } },
                { sheet_id: { _null: true } },
                { event: { _null: true } },
              ],
            },
            fields:
              'id,branch,session_date,sheet_service_key,session_type,session_name,held,is_special,special_note,preacher_name,sermon_topic,lesson_number,lesson_title,bsc,headcount_total',
            limit: -1,
          },
        }).catch(() => ({ data: [] as RawSession[] })),
        weeklyFetch<{ data: RawVisitor[] }>(event, token, '/items/visitors', {
          query: {
            filter: {
              _and: [
                { branch: { _in: branchIds } },
                { visit_date: { _eq: date } },
                { event: { _null: true } },
              ],
            },
            fields: 'id,branch,visit_date',
            limit: -1,
          },
        }).catch(() => ({ data: [] as RawVisitor[] })),
      ])
    : [
        { data: [] as RawSheet[] },
        { data: [] as RawSheet[] },
        { data: [] as RawSession[] },
        { data: [] as RawVisitor[] },
      ]

  const sheets = sundaySheetsRes.data
  const bibleSheets = bibleSheetsRes.data
  const allSheetIds = [
    ...sheets.map((s) => String(s.id)),
    ...bibleSheets.map((s) => String(s.id)),
  ]
  const sessionsRes = allSheetIds.length
    ? await weeklyFetch<{ data: RawSession[] }>(
        event,
        token,
        '/items/attendance_sessions',
        {
          query: {
            filter: { sheet_id: { _in: allSheetIds } },
            fields:
              'id,sheet_id,branch,session_date,sheet_service_key,session_type,session_name,held,is_special,special_note,preacher_name,sermon_topic,lesson_number,lesson_title,bsc,headcount_total',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] as RawSession[] }))
    : { data: [] as RawSession[] }
  const legacy = legacyRes.data ?? []
  const allSessionIds = [
    ...(sessionsRes.data ?? []).map((s) => String(s.id)),
    ...legacy.map((s) => String(s.id)),
  ]
  const countsRes = allSessionIds.length
    ? await weeklyFetch<{ data: RawCount[] }>(event, token, '/items/attendance_counts', {
        query: {
          filter: { session: { _in: allSessionIds } },
          fields: 'session,category,category_other_label,sex,count',
          limit: -1,
        },
      }).catch(() => ({ data: [] as RawCount[] }))
    : { data: [] as RawCount[] }
  const countsBySession = new Map<string, RawCount[]>()
  for (const count of countsRes.data ?? []) {
    const sid = String(count.session ?? '')
    if (!sid) continue
    const list = countsBySession.get(sid) ?? []
    list.push(count)
    countsBySession.set(sid, list)
  }
  const visitorsByBranch = new Map<string, number>()
  for (const visitor of visitorsRes.data ?? []) {
    if (!visitor.branch) continue
    const key = String(visitor.branch)
    visitorsByBranch.set(key, (visitorsByBranch.get(key) ?? 0) + 1)
  }
  const sheetByBranch = new Map<string, RawSheet>()
  for (const sheet of sheets) {
    if (!sheet.branch) continue
    const key = String(sheet.branch)
    if (!sheetByBranch.has(key)) sheetByBranch.set(key, sheet)
  }
  const bibleByBranch = new Map<string, RawSheet>()
  for (const sheet of bibleSheets) {
    if (!sheet.branch) continue
    const key = String(sheet.branch)
    if (!bibleByBranch.has(key)) bibleByBranch.set(key, sheet)
  }
  const sessionsBySheet = new Map<string, RawSession[]>()
  for (const session of sessionsRes.data ?? []) {
    const sid = String(session.sheet_id ?? '')
    if (!sid) continue
    const list = sessionsBySheet.get(sid) ?? []
    list.push(session)
    sessionsBySheet.set(sid, list)
  }
  const legacyByBranch = new Map<string, RawSession[]>()
  for (const session of legacy) {
    if (!session.branch) continue
    const key = String(session.branch)
    const list = legacyByBranch.get(key) ?? []
    list.push(session)
    legacyByBranch.set(key, list)
  }

  const makeService = (
    key: string,
    label: string,
    session: RawSession | undefined,
    prayerTimes: [string, string],
  ): AttendanceSummaryService => {
    if (!session) {
      return {
        key,
        label,
        sessionName: null,
        held: false,
        preacherName: null,
        sermonTopic: null,
        lessonNumber: null,
        lessonTitle: null,
        rows: [],
        total: 0,
      }
    }
    const rowsMap = new Map<string, AttendanceSummaryRow>()
    for (const count of countsBySession.get(String(session.id)) ?? []) {
      const category = String(count.category ?? '')
      const other = count.category_other_label ?? null
      const rowKey = `${category}|${other ?? ''}`
      const row = rowsMap.get(rowKey) ?? {
        category,
        label: labelFor(category, other, prayerTimes),
        male: null,
        female: null,
        total: null,
      }
      const value = round(count.count)
      if (count.sex === 'male') row.male = value
      else if (count.sex === 'female') row.female = value
      else row.total = value
      rowsMap.set(rowKey, row)
    }
    const rows = [...rowsMap.values()].filter(
      (row) => (row.male ?? 0) + (row.female ?? 0) + (row.total ?? 0) > 0,
    )
    const held = session.held !== false
    const total = held
      ? rows.reduce(
          (sum, row) => (row.category === 'newcomers' ? sum : sum + rowTotal(row)),
          0,
        )
      : 0
    return {
      key,
      label,
      sessionName: session.session_name ?? label,
      held,
      preacherName: session.preacher_name ?? null,
      sermonTopic: session.sermon_topic ?? null,
      lessonNumber: session.lesson_number ?? null,
      lessonTitle: session.lesson_title ?? null,
      rows,
      total,
    }
  }

  const branchReports: AttendanceBranchReport[] = []
  for (const branch of branches) {
    const branchId = String(branch.id)
    const sheet = sheetByBranch.get(branchId)
    const prayerTimes = resolvePrayerRoomTimes(
      branch.prayer_room_time_1,
      branch.prayer_room_time_2,
    )
    const branchSessions = sheet ? [...(sessionsBySheet.get(String(sheet.id)) ?? [])] : []
    const existingKeys = new Set(
      branchSessions.map((s) => String(s.sheet_service_key ?? '')).filter(Boolean),
    )
    const mappedLegacy: RawSession[] = []
    for (const legacySession of legacyByBranch.get(branchId) ?? []) {
      const mapped = LEGACY_KEYS[String(legacySession.session_type ?? '')]
      if (!mapped || existingKeys.has(mapped)) continue
      existingKeys.add(mapped)
      mappedLegacy.push({ ...legacySession, sheet_service_key: mapped })
    }
    const allBranchSessions = [...branchSessions, ...mappedLegacy]
    const serviceByKey = new Map<string, RawSession>()
    for (const session of allBranchSessions) {
      const key = String(session.sheet_service_key ?? '')
      if (key && !serviceByKey.has(key)) serviceByKey.set(key, session)
    }
    const services = ATTENDANCE_SUMMARY_SERVICE_DEFS.map((def) =>
      makeService(def.key, def.label, serviceByKey.get(def.key), prayerTimes),
    )
    const serviceTotals: Record<string, number> = {}
    for (const service of services) serviceTotals[service.key] = service.total
    const totalAttendance = services.reduce((sum, service) => sum + service.total, 0)
    const bibleSheet = bibleByBranch.get(branchId)
    const bibleSessions = bibleSheet
      ? (sessionsBySheet.get(String(bibleSheet.id)) ?? [])
      : []
    const bibleStudyServices = bibleSessions.map((session, idx) => {
      const centre = session.session_name?.includes('—')
        ? (session.session_name.split('—').pop() ?? '').trim()
        : 'Church'
      return makeService(`bible:${idx}`, centre || 'Church', session, prayerTimes)
    })
    const bibleStudyTotal = bibleStudyServices.reduce((sum, s) => sum + s.total, 0)
    const blessingsBreakdown = {
      salvation: sheet ? round(sheet.salvation) : 0,
      sanctification: sheet ? round(sheet.sanctification) : 0,
      baptism_holy_ghost: sheet ? round(sheet.baptism_holy_ghost) : 0,
      healing: sheet ? round(sheet.healing) : 0,
      reanointing: sheet ? round(sheet.reanointing) : 0,
      other_count: sheet ? round(sheet.other_count) : 0,
    }
    const blessings =
      blessingsBreakdown.salvation +
      blessingsBreakdown.sanctification +
      blessingsBreakdown.baptism_holy_ghost +
      blessingsBreakdown.healing +
      blessingsBreakdown.reanointing +
      blessingsBreakdown.other_count
    const newcomerRows = services.reduce(
      (sum, service) =>
        sum +
        service.rows
          .filter((row) => row.category === 'newcomers')
          .reduce((s, row) => s + rowTotal(row), 0),
      0,
    )
    const newcomers = visitorsByBranch.get(branchId) || newcomerRows
    const structuredDedications = Array.isArray(sheet?.child_dedications)
      ? sheet.child_dedications.reduce((sum, row) => sum + (row.children?.length ?? 0), 0)
      : 0
    const childDedications = structuredDedications || round(sheet?.child_dedication_count)
    const zone = branch.zone ? zoneById.get(String(branch.zone)) : null
    const areaId = branch.area ?? zone?.area ?? null
    const area = areaId ? areaById.get(String(areaId)) : null
    branchReports.push({
      branchId,
      branchName: branch.name,
      zoneId: branch.zone ? String(branch.zone) : null,
      zoneName: zone?.name ?? '—',
      areaId: areaId ? String(areaId) : null,
      areaName: area?.name ?? '—',
      hasSheet: Boolean(sheet),
      sheetId: sheet ? String(sheet.id) : null,
      services,
      serviceTotals,
      totalAttendance,
      bibleStudyTotal,
      bibleStudyServices,
      blessings,
      blessingsBreakdown,
      newcomers,
      childDedications,
    })
  }
  branchReports.sort((a, b) => a.branchName.localeCompare(b.branchName))

  const zoneReports: AttendanceZoneReport[] = []
  for (const zone of zones) {
    const zoneId = String(zone.id)
    const zoneBranches = branchReports.filter((b) => b.zoneId === zoneId)
    if (scopeType === 'branch' && zoneBranches.length === 0) continue
    const totals = emptyTotals()
    for (const branch of zoneBranches) addBranchToTotals(totals, branch)
    const areaId = zone.area ? String(zone.area) : null
    zoneReports.push({
      zoneId,
      zoneName: zone.name,
      areaId,
      areaName: areaId ? (areaById.get(areaId)?.name ?? '—') : '—',
      branchCount: zoneBranches.length,
      recordedCount: zoneBranches.filter((b) => b.hasSheet).length,
      totals,
      branches: zoneBranches,
    })
  }
  zoneReports.sort((a, b) => a.zoneName.localeCompare(b.zoneName))

  const totals = emptyTotals()
  for (const branch of branchReports) addBranchToTotals(totals, branch)

  const resolvedScopeName =
    scopeType === 'branch'
      ? (branchReports[0]?.branchName ?? scopeName)
      : scopeType === 'zone'
        ? (zoneById.get(String(options.zoneId))?.name ?? scopeName)
        : scopeType === 'area'
          ? (areaById.get(String(options.areaId))?.name ?? scopeName)
          : 'All branches'

  return {
    date,
    previousWednesday: prevWed,
    scopeType,
    scopeId: scopeId ? String(scopeId) : null,
    scopeName: resolvedScopeName,
    branches: branchReports,
    zones: zoneReports,
    totals,
  }
}
