import type { H3Event } from 'h3'
import { ATTENDANCE_SPECIAL_PROGRAM_LABELS } from '@afc/shared'
import { branchCollectionScope, can, listItems, type PortalScope } from './portal'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

/**
 * Annual ministry report (Dec 2026 board request).
 *
 * Builds a scoped branch / zone / area (or area-wide) picture of a calendar
 * year with prior-year comparison: attendance by service, newcomers,
 * blessings, special programmes, branch projects, celebrations and funerals.
 * The same payload powers the Year / Quarter / Month / Week report pages,
 * the charts page and the DOCX download.
 */

export interface AnnualReportFilters {
  year: number
  priorYear: number
  scopeType: 'branch' | 'zone' | 'area' | 'all'
  scopeLabel: string
  area: string | null
  zone: string | null
  branch: string | null
  service: string | null
  branchIds: string[]
  generatedAt: string
}

export interface AnnualMetrics {
  frequency: number
  total: number
  average: number
  peak: number
}

export interface AnnualBlessings {
  salvation: number
  sanctification: number
  baptismHolyGhost: number
  reanointing: number
  healing: number
  other: number
  total: number
}

export interface AnnualPeriodStats {
  attendance: AnnualMetrics
  newcomers: number
  blessings: AnnualBlessings
  programs: { count: number; attendance: number; cost: number }
  childDedications: number
}

export interface AnnualServiceRow {
  key: string
  label: string
  current: AnnualMetrics
  prior: AnnualMetrics
  /** Sessions explicitly marked not held in each year (never counted as attendance). */
  notHeld: { current: number; prior: number }
  growthPct: number | null
}

export interface AnnualQuarterRow {
  quarter: number
  label: string
  current: AnnualPeriodStats
  prior: AnnualPeriodStats
  growthPct: number | null
  qoqPct: number | null
}

export interface AnnualMonthRow {
  month: number
  label: string
  current: AnnualPeriodStats
  prior: AnnualPeriodStats
  growthPct: number | null
  momPct: number | null
}

export interface AnnualWeekRow {
  weekStart: string
  label: string
  current: AnnualPeriodStats
  prior: AnnualPeriodStats
  growthPct: number | null
  wowPct: number | null
}

export interface AnnualProgrammeSummaryRow {
  program: string
  label: string
  current: { count: number; attendance: number; cost: number }
  prior: { count: number; attendance: number; cost: number }
  growthPct: number | null
}

export interface AnnualProgrammeDetail {
  id: string
  date: string
  branchId: string
  branchName: string
  programme: string
  specialProgram: string
  specialProgramLabel: string
  attendance: number
  cost: number
  blessings: AnnualBlessings
  /** True when the programme sheet exists but every session is marked not held. */
  notHeld: boolean
}

export interface AnnualProjectReport {
  id: string
  branchId: string
  branchName: string
  quarter: string
  status: string
  infrastructureStatus: string | null
  ongoingProjects: string | null
  recentProjects: string | null
  worshipActivities: string | null
  specialPrograms: string | null
  outreachEvangelism: string | null
  welfareFollowup: string | null
  memberCare: string | null
  challenges: string | null
  nextQuarterPlan: string | null
  testimony: string | null
  otherNotes: string | null
}

export interface AnnualCelebrationItem {
  id: string
  date: string
  branchId: string
  branchName: string
  personName: string | null
  title: string | null
  message: string | null
  type: string
  detail?: string | null
  attendance?: number | null
}

export interface AnnualBranchRow extends AnnualPeriodStats {
  branchId: string
  branchName: string
  zoneId: string | null
  zoneName: string | null
  prior: AnnualPeriodStats
  growthPct: number | null
  newcomerGrowthPct: number | null
  blessingGrowthPct: number | null
  projects: number
  celebrations: number
  weddings: number
  funerals: number
}

export interface AnnualPeriodCard {
  key: 'mtd' | 'qtd' | 'ytd'
  label: string
  from: string
  to: string
  current: AnnualPeriodStats
  prior: AnnualPeriodStats
  growthPct: number | null
}

export interface AnnualCentreRow {
  id: string
  name: string
  code: string | null
  branchId: string
  branchName: string
  status: string | null
  current: AnnualMetrics
  prior: AnnualMetrics
  growthPct: number | null
}

export interface AnnualConferenceRow {
  key: string
  branchId: string
  branchName: string
  label: string
  current: AnnualMetrics
  prior: AnnualMetrics
  growthPct: number | null
}

export interface AnnualBlessingsBreakdown {
  services: AnnualBlessings
  specialPrograms: AnnualBlessings
  total: AnnualBlessings
}

export interface AnnualFinanceAmounts {
  income: number
  intervention: number
  faithCity: number
  missionaryFunds: number
}

export interface AnnualFinanceMonthRow {
  month: number
  label: string
  current: AnnualFinanceAmounts
  prior: AnnualFinanceAmounts
  currentRecorded: boolean
  priorRecorded: boolean
  incomeGrowthPct: number | null
}

export interface AnnualFinancialReport {
  months: AnnualFinanceMonthRow[]
  current: AnnualFinanceAmounts
  prior: AnnualFinanceAmounts
  incomeGrowthPct: number | null
  currentMonths: number
  priorMonths: number
  latestMonth: string | null
}

export interface AnnualReport {
  filters: AnnualReportFilters
  baseline: { key: string; label: string }
  serviceOptions: Array<{ key: string; label: string }>
  summary: {
    current: AnnualPeriodStats
    prior: AnnualPeriodStats
    growthPct: number | null
    newcomerGrowthPct: number | null
    blessingGrowthPct: number | null
    bibleStudyAttendance: number
    conferenceAttendance: number
    specialProgramCost: number
    priorSpecialProgramCost: number
  }
  periods: AnnualPeriodCard[]
  services: AnnualServiceRow[]
  quarters: AnnualQuarterRow[]
  months: AnnualMonthRow[]
  weeks: AnnualWeekRow[]
  programmes: AnnualProgrammeSummaryRow[]
  programmeDetails: AnnualProgrammeDetail[]
  bibleStudyCentres: AnnualCentreRow[]
  conferenceCentre: AnnualConferenceRow[]
  blessingsBreakdown: {
    current: AnnualBlessingsBreakdown
    prior: AnnualBlessingsBreakdown
  }
  financials: AnnualFinancialReport | null
  branches: AnnualBranchRow[]
  projects: AnnualProjectReport[]
  celebrations: {
    newBirths: AnnualCelebrationItem[]
    other: AnnualCelebrationItem[]
    weddings: AnnualCelebrationItem[]
    funerals: AnnualCelebrationItem[]
  }
  warnings: string[]
}

interface BranchRow {
  id: string
  name: string
  code?: string | null
  zone?: string | null
  area?: string | null
  status?: string | null
}
interface ZoneRow {
  id: string
  name?: string | null
  area?: string | null
}
interface AreaRow {
  id: string
  name?: string | null
}
interface SheetRow {
  id: string
  branch?: string | null
  zone?: string | null
  kind: string
  service_date: string
  special_program?: string | null
  special_note?: string | null
  salvation?: number | null
  sanctification?: number | null
  baptism_holy_ghost?: number | null
  healing?: number | null
  reanointing?: number | null
  other_count?: number | null
  cost_breakdown?: Record<string, unknown> | null
  total_cost?: number | string | null
  child_dedication_count?: number | null
}
interface SessionRow {
  id: string
  branch?: string | null
  zone?: string | null
  session_date: string
  session_type?: string | null
  sheet_service_key?: string | null
  session_name?: string | null
  sheet_id?: string | null
  headcount_total?: number | string | null
  headcount_visitors?: number | string | null
  bsc?: string | null
  held?: boolean | null
}
interface BlessingTableRow {
  branch?: string | null
  blessing_type?: string | null
  count?: number | string | null
  service_date?: string | null
}
interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
}
interface QuarterlyRow {
  id: string
  branch?: string | null
  quarter?: string | null
  status?: string | null
  infrastructure_status?: string | null
  ongoing_projects?: string | null
  recent_projects?: string | null
  worship_activities?: string | null
  special_programs?: string | null
  outreach_evangelism?: string | null
  welfare_followup?: string | null
  member_care?: string | null
  challenges?: string | null
  next_quarter_plan?: string | null
  testimony?: string | null
  other_notes?: string | null
}
interface CelebrationRow {
  id: string
  person?: string | null
  type?: string | null
  event_date?: string | null
  title?: string | null
  message?: string | null
  branch?: string | null
}
interface MarriageRow {
  id: string
  brother_person?: string | null
  sister_person?: string | null
  branch?: string | null
  stage?: string | null
  wedding_date?: string | null
  engagement_date?: string | null
  notes?: string | null
}
interface FuneralRow {
  id: string
  branch?: string | null
  deceased_person?: string | null
  deceased_name?: string | null
  stage?: string | null
  funeral_date?: string | null
  service_of_songs_date?: string | null
  funeral_attendance?: number | null
  service_of_songs_attendance?: number | null
}
interface BibleCentreRow {
  id: string
  name?: string | null
  code?: string | null
  parent_branch?: string | null
  status?: string | null
}
interface FinancialRecordRow {
  id: string
  branch?: string | null
  month?: string | null
  income?: number | string | null
  intervention?: number | string | null
  faith_city?: number | string | null
}
interface WecaReturnRow {
  financial_record?: string | null
  branch?: string | null
  period?: string | null
  computed_mf?: number | string | null
}
interface AttendanceRecord {
  date: string
  branchId: string
  serviceKey: string
  specialProgram: string
  total: number
  centreId?: string | null
  centreName?: string | null
  conferenceLabel?: string | null
}
interface DateCount {
  date: string
  branchId: string
  count: number
}
interface BlessingEvent {
  date: string
  branchId: string
  source: 'services' | 'specialPrograms'
  blessings: AnnualBlessings
}

const BASELINE_SERVICE_KEY = 'devotional_adults'

const SERVICE_ORDER: Array<{ key: string; label: string }> = [
  { key: 'prayer_room', label: 'Prayer Room' },
  { key: 'sunday_school', label: 'Adult Sunday School' },
  { key: 'elementary', label: 'Elementary Sunday School' },
  { key: 'devotional_children', label: 'Elementary Service' },
  { key: 'devotional_adults', label: 'Adults Devotional Service' },
  { key: 'afternoon_sunday_school', label: 'Afternoon Sunday School' },
  { key: 'youth', label: 'Young People Service' },
  { key: 'revival', label: 'Evening Revival & Evangelistic Service' },
  { key: 'bible_study', label: 'Wednesday Bible Study' },
  { key: 'conference_centre', label: 'Conference Centre' },
]
const SERVICE_LABELS = new Map(SERVICE_ORDER.map((row) => [row.key, row.label]))
const LEGACY_SERVICE_KEYS: Record<string, string> = {
  prayer_room: 'prayer_room',
  prayer_session: 'prayer_room',
  sunday_school: 'sunday_school',
  elementary: 'elementary',
  devotional_children: 'devotional_children',
  devotional_adults: 'devotional_adults',
  devotional: 'devotional_adults',
  sunday_service: 'devotional_adults',
  afternoon_sunday_school: 'afternoon_sunday_school',
  youth_service: 'youth',
  revival_service: 'revival',
  bible_study: 'bible_study',
  conference_centre: 'conference_centre',
}
function num(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}
function int(value: unknown): number {
  return Math.round(num(value))
}
function growthPct(current: number, prior: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(prior) || prior === 0) return null
  return Math.round(((current - prior) / prior) * 100)
}
function emptyBlessings(): AnnualBlessings {
  return {
    salvation: 0,
    sanctification: 0,
    baptismHolyGhost: 0,
    reanointing: 0,
    healing: 0,
    other: 0,
    total: 0,
  }
}
function blessingsTotal(b: AnnualBlessings): number {
  return (
    b.salvation +
    b.sanctification +
    b.baptismHolyGhost +
    b.reanointing +
    b.healing +
    b.other
  )
}
function addBlessings(target: AnnualBlessings, add: Partial<AnnualBlessings>): void {
  target.salvation += add.salvation ?? 0
  target.sanctification += add.sanctification ?? 0
  target.baptismHolyGhost += add.baptismHolyGhost ?? 0
  target.reanointing += add.reanointing ?? 0
  target.healing += add.healing ?? 0
  target.other += add.other ?? 0
  target.total = blessingsTotal(target)
}
function sheetBlessings(sheet: SheetRow): AnnualBlessings {
  const b = emptyBlessings()
  b.salvation = int(sheet.salvation)
  b.sanctification = int(sheet.sanctification)
  b.baptismHolyGhost = int(sheet.baptism_holy_ghost)
  b.reanointing = int(sheet.reanointing)
  b.healing = int(sheet.healing)
  b.other = int(sheet.other_count)
  b.total = blessingsTotal(b)
  return b
}
function aggregateMetrics(records: AttendanceRecord[]): AnnualMetrics {
  const total = records.reduce((sum, row) => sum + row.total, 0)
  const peak = records.reduce((max, row) => Math.max(max, row.total), 0)
  return {
    frequency: records.length,
    total,
    average: records.length > 0 ? Math.round(total / records.length) : 0,
    peak,
  }
}

/** Service-row aggregate: frequency/total summed across branches; average and
 * peak are the sum of each branch's own average/peak (the annual compilation
 * convention used by the branch/zone/area annual table). For a single branch
 * this equals total/frequency and max weekly attendance. */
function aggregateServiceMetrics(records: AttendanceRecord[]): AnnualMetrics {
  const byBranch = new Map<string, AttendanceRecord[]>()
  for (const record of records) {
    const list = byBranch.get(record.branchId) ?? []
    list.push(record)
    byBranch.set(record.branchId, list)
  }
  let frequency = 0
  let total = 0
  let averageSum = 0
  let peakSum = 0
  for (const branchRecords of byBranch.values()) {
    const branchTotal = branchRecords.reduce((sum, row) => sum + row.total, 0)
    const branchPeak = branchRecords.reduce((max, row) => Math.max(max, row.total), 0)
    frequency += branchRecords.length
    total += branchTotal
    averageSum += branchRecords.length > 0 ? branchTotal / branchRecords.length : 0
    peakSum += branchPeak
  }
  return {
    frequency,
    total,
    average: frequency > 0 ? Math.round(averageSum) : 0,
    peak: peakSum,
  }
}
function dateOfYear(date: string | null | undefined): number {
  const value = String(date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return Number.NaN
  return Number(value.slice(0, 4))
}
function monthOf(date: string): number {
  return Number(date.slice(5, 7))
}
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}
function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
function shiftYear(date: string, delta: number): string {
  const year = Number(date.slice(0, 4)) + delta
  const month = Number(date.slice(5, 7))
  const day = Number(date.slice(8, 10))
  const max = daysInMonth(year, month)
  return isoDate(year, month, Math.min(day, max))
}
function weekStart(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return date
  const day = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - day)
  return d.toISOString().slice(0, 10)
}
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
function shortDate(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return date
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  })
}
function monthLabel(month: number): string {
  return new Date(Date.UTC(2026, month - 1, 1)).toLocaleDateString('en-GB', {
    month: 'short',
    timeZone: 'UTC',
  })
}
function textOrNull(value: unknown): string | null {
  const s = String(value ?? '').trim()
  return s === '' ? null : s
}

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

async function adminReadAll<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  fields: string[],
  filter?: Record<string, unknown>,
): Promise<T[]> {
  try {
    const token = await directusAdminToken(event).catch(() => scope.token)
    const res = await directusFetch<{ data: T[] }>(event, `/items/${collection}`, {
      accessToken: token,
      query: {
        fields: fields.join(','),
        limit: -1,
        ...(filter && Object.keys(filter).length > 0 ? { filter } : {}),
      },
    })
    return res.data ?? []
  } catch {
    return []
  }
}

function serviceKeyFor(
  session: SessionRow,
  sheet: SheetRow | undefined,
): {
  key: string
  specialProgram: string
} {
  const raw = String(session.sheet_service_key ?? '').trim()
  const type = String(session.session_type ?? '').trim()
  const specialProgram = String(
    sheet?.special_program ?? (raw.startsWith('special') ? 'other' : ''),
  )
  if (raw === 'special' || type === 'special') {
    return {
      key: `special:${specialProgram || 'other'}`,
      specialProgram: specialProgram || 'other',
    }
  }
  if (raw.startsWith('conf_') || type === 'conference_centre') {
    return { key: 'conference_centre', specialProgram: '' }
  }
  if (raw && SERVICE_LABELS.has(raw)) return { key: raw, specialProgram: '' }
  const mapped = LEGACY_SERVICE_KEYS[type] ?? LEGACY_SERVICE_KEYS[raw] ?? ''
  if (mapped) return { key: mapped, specialProgram: '' }
  return { key: raw || type || 'other', specialProgram: '' }
}

function conferenceLabelFor(session: SessionRow): string {
  const raw = String(session.sheet_service_key ?? '').trim()
  const name = String(session.session_name ?? '').trim()
  if (raw === 'conf_prayer') return 'Prayer'
  if (raw === 'conf_avs') return 'AVS'
  if (raw === 'conf_conference') return 'Conference'
  if (/prayer/i.test(raw) || /prayer/i.test(name)) return 'Prayer'
  if (/avs/i.test(raw) || /avs/i.test(name)) return 'AVS'
  if (/conference/i.test(raw) || /conference/i.test(name)) return 'Conference'
  return name || 'Conference Centre'
}

function serviceLabel(key: string): string {
  if (key.startsWith('special:')) {
    const program = key.slice('special:'.length)
    return `Special: ${ATTENDANCE_SPECIAL_PROGRAM_LABELS[program] ?? program.replace(/_/g, ' ')}`
  }
  return (
    SERVICE_LABELS.get(key) ??
    key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  )
}

function inRange(date: string, from: string, to: string): boolean {
  return date >= from && date <= to
}

export async function buildAnnualReport(
  event: H3Event,
  scope: PortalScope,
  query: Record<string, unknown>,
): Promise<AnnualReport> {
  const now = new Date().toISOString().slice(0, 10)
  const currentYear = Number(now.slice(0, 4))
  const rawYear = String(query.year ?? '')
  const year = /^\d{4}$/.test(rawYear) ? Number(rawYear) : currentYear
  const priorYear = year - 1
  const branchParam = String(query.branch ?? '').trim()
  const zoneParam = String(query.zone ?? '').trim()
  const areaParam = String(query.area ?? '').trim()
  const warnings: string[] = []

  const allBranches = await readAll<BranchRow>(event, scope, 'branches', {
    filter: branchCollectionScope(scope),
    fields: ['id', 'name', 'code', 'zone', 'area', 'status'],
    sort: 'name',
  }).catch(() => {
    warnings.push('branches_unavailable')
    return [] as BranchRow[]
  })
  const zones = await readAll<ZoneRow>(event, scope, 'zones', {
    fields: ['id', 'name', 'area'],
    sort: 'name',
  }).catch(() => [] as ZoneRow[])
  const areas = await readAll<AreaRow>(event, scope, 'areas', {
    fields: ['id', 'name'],
    sort: 'name',
  }).catch(() => [] as AreaRow[])
  const zoneNameById = new Map(zones.map((z) => [String(z.id), String(z.name ?? '')]))
  const areaNameById = new Map(areas.map((a) => [String(a.id), String(a.name ?? '')]))
  let selectedBranches = allBranches
  if (branchParam)
    selectedBranches = selectedBranches.filter((b) => String(b.id) === branchParam)
  if (zoneParam)
    selectedBranches = selectedBranches.filter((b) => String(b.zone ?? '') === zoneParam)
  if (areaParam)
    selectedBranches = selectedBranches.filter((b) => String(b.area ?? '') === areaParam)
  if ((branchParam || zoneParam || areaParam) && selectedBranches.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That report scope was not found',
      data: { code: 'annual_report_scope_not_found' },
    })
  }
  const branchIds = selectedBranches.map((b) => String(b.id))
  const branchNameById = new Map(
    selectedBranches.map((b) => [String(b.id), String(b.name)]),
  )
  for (const b of allBranches) {
    if (!branchNameById.has(String(b.id)))
      branchNameById.set(String(b.id), String(b.name))
  }
  const branchSet = new Set(branchIds)
  const scopeType: AnnualReport['filters']['scopeType'] = branchParam
    ? 'branch'
    : zoneParam
      ? 'zone'
      : areaParam
        ? 'area'
        : 'all'
  const scopeLabel = branchParam
    ? (branchNameById.get(branchParam) ?? 'Branch')
    : zoneParam
      ? `${zoneNameById.get(zoneParam) ?? 'Zone'} Zone`
      : areaParam
        ? `${areaNameById.get(areaParam) ?? 'Area'} Area`
        : scope.isArea
          ? 'Area-wide'
          : 'Assigned branches'

  const from = `${priorYear}-01-01`
  const to = `${year}-12-31`
  const branchFilter = branchIds.length > 0 ? { branch: { _in: branchIds } } : null
  const branchIn = (id: unknown): boolean => branchSet.has(String(id ?? ''))

  let sessions: SessionRow[] = []
  let sheets: SheetRow[] = []
  if (branchFilter) {
    try {
      sessions = await readAll<SessionRow>(event, scope, 'attendance_sessions', {
        filter: {
          _and: [branchFilter, { session_date: { _gte: from, _lte: to } }],
        },
        fields: [
          'id',
          'branch',
          'zone',
          'session_date',
          'session_type',
          'sheet_service_key',
          'session_name',
          'sheet_id',
          'headcount_total',
          'headcount_visitors',
          'bsc',
          'held',
        ],
      })
    } catch {
      warnings.push('attendance_unavailable')
    }
    try {
      sheets = await readAll<SheetRow>(event, scope, 'attendance_sheets', {
        filter: {
          _and: [branchFilter, { service_date: { _gte: from, _lte: to } }],
        },
        fields: [
          'id',
          'branch',
          'zone',
          'kind',
          'service_date',
          'special_program',
          'special_note',
          'salvation',
          'sanctification',
          'baptism_holy_ghost',
          'healing',
          'reanointing',
          'other_count',
          'cost_breakdown',
          'total_cost',
          'child_dedication_count',
        ],
      })
    } catch {
      warnings.push('attendance_sheets_unavailable')
    }
  }
  let bibleCentres: BibleCentreRow[] = []
  if (branchFilter) {
    try {
      bibleCentres = (
        await adminReadAll<BibleCentreRow>(event, scope, 'bible_study_centres', [
          'id',
          'name',
          'code',
          'parent_branch',
          'status',
        ])
      ).filter((row) => branchIn(row.parent_branch))
    } catch {
      warnings.push('bible_study_centres_unavailable')
    }
  }
  const bibleCentreNameById = new Map(
    bibleCentres.map((centre) => [String(centre.id), String(centre.name ?? '')]),
  )
  const sheetById = new Map(sheets.map((s) => [String(s.id), s]))
  const totalBySheetId = new Map<string, number>()
  const sheetServiceKeys = new Set<string>()
  for (const session of sessions) {
    if (!session.sheet_id || !branchIn(session.branch)) continue
    const date = String(session.session_date ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !inRange(date, from, to)) continue
    const total = Math.max(0, int(session.headcount_total))
    if (total <= 0 || session.held === false) continue
    const sheet = sheetById.get(String(session.sheet_id))
    const info = serviceKeyFor(session, sheet)
    sheetServiceKeys.add(`${String(session.branch)}|${date}|${info.key}`)
  }
  const attendanceRecords: AttendanceRecord[] = []
  for (const session of sessions) {
    if (!branchIn(session.branch)) continue
    const date = String(session.session_date ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    if (!inRange(date, from, to)) continue
    const total = Math.max(0, int(session.headcount_total))
    if (total <= 0 || session.held === false) continue
    const sheet = session.sheet_id ? sheetById.get(String(session.sheet_id)) : undefined
    const info = serviceKeyFor(session, sheet)
    const dedupeKey = `${String(session.branch)}|${date}|${info.key}`
    if (!session.sheet_id && sheetServiceKeys.has(dedupeKey)) continue
    attendanceRecords.push({
      date,
      branchId: String(session.branch),
      serviceKey: info.key,
      specialProgram: info.specialProgram,
      total,
      centreId: session.bsc ? String(session.bsc) : null,
      centreName: session.bsc
        ? (bibleCentreNameById.get(String(session.bsc)) ?? null)
        : null,
      conferenceLabel:
        info.key === 'conference_centre' ? conferenceLabelFor(session) : null,
    })
    if (session.sheet_id) {
      const key = String(session.sheet_id)
      totalBySheetId.set(key, (totalBySheetId.get(key) ?? 0) + total)
    }
  }
  // Explicitly not-held sessions are excluded from attendance records above;
  // retain their per-service counts so reports can render "Not held" instead
  // of presenting a phantom frequency/zero.
  const notHeldByServiceYear = new Map<string, number>()
  const allSheetSessions = new Map<string, SessionRow[]>()
  for (const session of sessions) {
    if (!session.sheet_id) continue
    const sid = String(session.sheet_id)
    const list = allSheetSessions.get(sid) ?? []
    list.push(session)
    allSheetSessions.set(sid, list)
    if (!branchIn(session.branch) || session.held !== false) continue
    const date = String(session.session_date ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !inRange(date, from, to)) continue
    const sheet = sheetById.get(sid)
    const info = serviceKeyFor(session, sheet)
    const key = `${date.slice(0, 4)}|${info.key}`
    notHeldByServiceYear.set(key, (notHeldByServiceYear.get(key) ?? 0) + 1)
  }
  const specialSheetNotHeld = new Set<string>()
  for (const sheet of sheets) {
    if (sheet.kind !== 'special') continue
    const rows = allSheetSessions.get(String(sheet.id)) ?? []
    if (rows.length > 0 && rows.every((row) => row.held === false)) {
      specialSheetNotHeld.add(String(sheet.id))
    }
  }

  // Service filter options come from the unfiltered attendance records.
  const serviceOptionKeys = new Set(attendanceRecords.map((r) => r.serviceKey))
  const serviceOptionOrder = [
    ...SERVICE_ORDER.map((s) => s.key).filter((key) => serviceOptionKeys.has(key)),
    ...[...serviceOptionKeys]
      .filter((key) => key.startsWith('special:'))
      .sort((a, b) => {
        const curA = attendanceRecords
          .filter((r) => r.serviceKey === a)
          .reduce((sum, r) => sum + r.total, 0)
        const curB = attendanceRecords
          .filter((r) => r.serviceKey === b)
          .reduce((sum, r) => sum + r.total, 0)
        return curB - curA || serviceLabel(a).localeCompare(serviceLabel(b))
      }),
    ...[...serviceOptionKeys]
      .filter(
        (key) => !SERVICE_ORDER.some((s) => s.key === key) && !key.startsWith('special:'),
      )
      .sort(),
  ]
  const serviceOptions = serviceOptionOrder.map((key) => ({
    key,
    label: serviceLabel(key),
  }))
  const selectedService = String(query.service ?? '').trim()
  const baselineServiceKey = selectedService || BASELINE_SERVICE_KEY
  const baselineServiceLabel = serviceLabel(baselineServiceKey)
  // Aggregate attendance, growth and period tables use Adult Devotional
  // Service as the calculation baseline unless a service filter is selected.
  const effectiveRecords = attendanceRecords.filter(
    (r) => r.serviceKey === baselineServiceKey,
  )

  // Newcomers: imported weekly newcomer count rows, with visitors register
  // fallback only when a branch/year has no sheet newcomer counts.
  const newcomerEvents: DateCount[] = []
  const sheetNewcomerByBranchYear = new Map<string, number>()
  try {
    const countRows = await readAll<{
      session?: string | null
      count?: number | string | null
    }>(event, scope, 'attendance_counts', {
      filter: { category: { _eq: 'newcomers' } },
      fields: ['session', 'count'],
    })
    const sessionById = new Map(sessions.map((s) => [String(s.id), s]))
    for (const row of countRows) {
      const session = row.session ? sessionById.get(String(row.session)) : undefined
      if (!session || !branchIn(session.branch)) continue
      const date = String(session.session_date ?? '').slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !inRange(date, from, to)) continue
      const amount = int(row.count)
      if (amount <= 0) continue
      const branchId = String(session.branch)
      newcomerEvents.push({ date, branchId, count: amount })
      const key = `${branchId}|${date.slice(0, 4)}`
      sheetNewcomerByBranchYear.set(
        key,
        (sheetNewcomerByBranchYear.get(key) ?? 0) + amount,
      )
    }
    // Legacy session visitor headcount fallback.
    for (const session of sessions) {
      if (!branchIn(session.branch)) continue
      const date = String(session.session_date ?? '').slice(0, 10)
      if (!inRange(date, from, to)) continue
      const amount = int(session.headcount_visitors)
      if (amount <= 0 || !session.id) continue
      if (
        (sheetNewcomerByBranchYear.get(`${String(session.branch)}|${date.slice(0, 4)}`) ??
          0) > 0
      )
        continue
      newcomerEvents.push({ date, branchId: String(session.branch), count: amount })
      const key = `${String(session.branch)}|${date.slice(0, 4)}`
      sheetNewcomerByBranchYear.set(
        key,
        (sheetNewcomerByBranchYear.get(key) ?? 0) + amount,
      )
    }
  } catch {
    warnings.push('newcomers_unavailable')
  }
  try {
    if (branchFilter) {
      const visitors = await readAll<{
        branch?: string | null
        visit_date?: string | null
      }>(event, scope, 'visitors', {
        filter: {
          _and: [branchFilter, { visit_date: { _gte: from, _lte: to } }],
        },
        fields: ['branch', 'visit_date'],
      })
      const grouped = new Map<string, DateCount>()
      for (const v of visitors) {
        if (!branchIn(v.branch)) continue
        const date = String(v.visit_date ?? '').slice(0, 10)
        if (!inRange(date, from, to)) continue
        const key = `${String(v.branch)}|${date}`
        const entry = grouped.get(key) ?? { date, branchId: String(v.branch), count: 0 }
        entry.count += 1
        grouped.set(key, entry)
      }
      for (const entry of grouped.values()) {
        const branchYearKey = `${entry.branchId}|${entry.date.slice(0, 4)}`
        if ((sheetNewcomerByBranchYear.get(branchYearKey) ?? 0) > 0) continue
        newcomerEvents.push(entry)
      }
    }
  } catch {
    // visitors register is optional enrichment
  }

  // Blessings: sheet-level blessing fields first, table rows only where no
  // sheet blessings exist for that branch/date. Keep the source (regular
  // service vs special programme) for the annual blessings breakdown table.
  const blessingEvents: BlessingEvent[] = []
  const sheetBlessingTotalsByBranchDate = new Map<string, number>()
  const specialSheetDateKeys = new Set<string>()
  const sheetBlessingSourceEvents = new Map<string, BlessingEvent>()
  for (const sheet of sheets) {
    if (!branchIn(sheet.branch)) continue
    const date = String(sheet.service_date ?? '').slice(0, 10)
    if (!inRange(date, from, to)) continue
    const dateKey = `${String(sheet.branch)}|${date}`
    const source: BlessingEvent['source'] =
      sheet.kind === 'special' ? 'specialPrograms' : 'services'
    if (sheet.kind === 'special') specialSheetDateKeys.add(dateKey)
    const b = sheetBlessings(sheet)
    if (b.total <= 0) continue
    sheetBlessingTotalsByBranchDate.set(
      dateKey,
      (sheetBlessingTotalsByBranchDate.get(dateKey) ?? 0) + b.total,
    )
    const key = `${source}|${dateKey}`
    const entry = sheetBlessingSourceEvents.get(key) ?? {
      date,
      branchId: String(sheet.branch),
      source,
      blessings: emptyBlessings(),
    }
    addBlessings(entry.blessings, b)
    sheetBlessingSourceEvents.set(key, entry)
  }
  for (const entry of sheetBlessingSourceEvents.values()) blessingEvents.push(entry)
  try {
    if (branchFilter) {
      const tableRows = await readAll<BlessingTableRow>(event, scope, 'blessings', {
        filter: {
          _and: [branchFilter, { service_date: { _gte: from, _lte: to } }],
        },
        fields: ['branch', 'blessing_type', 'count', 'service_date'],
      })
      const grouped = new Map<string, BlessingEvent>()
      for (const row of tableRows) {
        if (!branchIn(row.branch)) continue
        const date = String(row.service_date ?? '').slice(0, 10)
        if (!inRange(date, from, to)) continue
        const dateKey = `${String(row.branch)}|${date}`
        if ((sheetBlessingTotalsByBranchDate.get(dateKey) ?? 0) > 0) continue
        const type = String(row.blessing_type ?? 'other')
        const amount = int(row.count)
        if (amount <= 0) continue
        const source: BlessingEvent['source'] = specialSheetDateKeys.has(dateKey)
          ? 'specialPrograms'
          : 'services'
        const key = `${source}|${dateKey}`
        const entry = grouped.get(key) ?? {
          date,
          branchId: String(row.branch),
          source,
          blessings: emptyBlessings(),
        }
        const mapped: Partial<AnnualBlessings> = {}
        if (type === 'salvation') mapped.salvation = amount
        else if (type === 'sanctification') mapped.sanctification = amount
        else if (type === 'baptism_holy_ghost') mapped.baptismHolyGhost = amount
        else if (type === 'reanointing') mapped.reanointing = amount
        else if (type === 'healing') mapped.healing = amount
        else mapped.other = amount
        addBlessings(entry.blessings, mapped)
        grouped.set(key, entry)
      }
      for (const entry of grouped.values()) blessingEvents.push(entry)
    }
  } catch {
    // optional fallback
  }

  const specialSheets = sheets.filter((s) => s.kind === 'special')
  const sheetInRange = (
    sheet: SheetRow,
    fromDate: string,
    toDate: string,
    branchFilterSet?: Set<string>,
  ) => {
    const date = String(sheet.service_date ?? '').slice(0, 10)
    if (!inRange(date, fromDate, toDate)) return false
    if (branchFilterSet && !branchFilterSet.has(String(sheet.branch ?? ''))) return false
    return true
  }
  const statsFor = (
    fromDate: string,
    toDate: string,
    branchFilterSet?: Set<string>,
  ): AnnualPeriodStats => {
    const recs = effectiveRecords.filter(
      (r) =>
        inRange(r.date, fromDate, toDate) &&
        (!branchFilterSet || branchFilterSet.has(r.branchId)),
    )
    const attendance = aggregateMetrics(recs)
    const newcomers = newcomerEvents
      .filter(
        (e) =>
          inRange(e.date, fromDate, toDate) &&
          (!branchFilterSet || branchFilterSet.has(e.branchId)),
      )
      .reduce((sum, e) => sum + e.count, 0)
    const blessings = emptyBlessings()
    for (const event of blessingEvents) {
      if (!inRange(event.date, fromDate, toDate)) continue
      if (branchFilterSet && !branchFilterSet.has(event.branchId)) continue
      addBlessings(blessings, event.blessings)
    }
    const specials = specialSheets.filter((sheet) =>
      sheetInRange(sheet, fromDate, toDate, branchFilterSet),
    )
    const programs = {
      count: specials.length,
      attendance: specials.reduce(
        (sum, sheet) => sum + (totalBySheetId.get(String(sheet.id)) ?? 0),
        0,
      ),
      cost: specials.reduce((sum, sheet) => sum + num(sheet.total_cost), 0),
    }
    const childDedications = sheets
      .filter((sheet) => sheetInRange(sheet, fromDate, toDate, branchFilterSet))
      .reduce((sum, sheet) => sum + int(sheet.child_dedication_count), 0)
    return { attendance, newcomers, blessings, programs, childDedications }
  }

  const currentFrom = `${year}-01-01`
  const currentTo = `${year}-12-31`
  const priorFrom = `${priorYear}-01-01`
  const priorTo = `${priorYear}-12-31`
  const current = statsFor(currentFrom, currentTo)
  const prior = statsFor(priorFrom, priorTo)

  // Service summary current vs prior.
  const groupServices = (records: AttendanceRecord[]) => {
    const map = new Map<string, AttendanceRecord[]>()
    for (const rec of records) {
      const list = map.get(rec.serviceKey) ?? []
      list.push(rec)
      map.set(rec.serviceKey, list)
    }
    return map
  }
  const allCurrentRecords = attendanceRecords.filter((r) => dateOfYear(r.date) === year)
  const currentRecords = effectiveRecords.filter((r) => dateOfYear(r.date) === year)
  const curGroups = groupServices(allCurrentRecords)
  const priorGroups = groupServices(
    attendanceRecords.filter((r) => dateOfYear(r.date) === priorYear),
  )
  const serviceKeys = new Set<string>([...curGroups.keys(), ...priorGroups.keys()])
  for (const key of notHeldByServiceYear.keys()) {
    const [recordedYear, serviceKey] = key.split('|')
    if (
      (Number(recordedYear) === year || Number(recordedYear) === priorYear) &&
      serviceKey
    ) {
      serviceKeys.add(serviceKey)
    }
  }
  const orderedKeys = [
    ...SERVICE_ORDER.map((s) => s.key).filter((key) => serviceKeys.has(key)),
    ...[...serviceKeys]
      .filter((key) => key.startsWith('special:'))
      .sort((a, b) => {
        const curA = aggregateMetrics(curGroups.get(a) ?? []).total
        const curB = aggregateMetrics(curGroups.get(b) ?? []).total
        return curB - curA || serviceLabel(a).localeCompare(serviceLabel(b))
      }),
    ...[...serviceKeys]
      .filter(
        (key) => !SERVICE_ORDER.some((s) => s.key === key) && !key.startsWith('special:'),
      )
      .sort(),
  ]
  const services: AnnualServiceRow[] = orderedKeys.map((key) => {
    const cur = aggregateServiceMetrics(curGroups.get(key) ?? [])
    const pre = aggregateServiceMetrics(priorGroups.get(key) ?? [])
    return {
      key,
      label: serviceLabel(key),
      current: cur,
      prior: pre,
      notHeld: {
        current: notHeldByServiceYear.get(`${year}|${key}`) ?? 0,
        prior: notHeldByServiceYear.get(`${priorYear}|${key}`) ?? 0,
      },
      growthPct: growthPct(cur.total, pre.total),
    }
  })

  // Bible Study centres: per-centre current vs prior metrics.
  const bibleCentreMeta = new Map<
    string,
    {
      id: string
      name: string
      code: string | null
      branchId: string
      status: string | null
    }
  >()
  for (const centre of bibleCentres) {
    const id = String(centre.id)
    bibleCentreMeta.set(id, {
      id,
      name: String(centre.name ?? 'Bible Study Centre'),
      code: textOrNull(centre.code),
      branchId: String(centre.parent_branch ?? ''),
      status: textOrNull(centre.status),
    })
  }
  const groupCentreRecords = (records: AttendanceRecord[]) => {
    const map = new Map<string, AttendanceRecord[]>()
    for (const record of records) {
      if (record.serviceKey !== 'bible_study') continue
      const id = record.centreId || `unassigned:${record.branchId}`
      if (!bibleCentreMeta.has(id)) {
        bibleCentreMeta.set(id, {
          id,
          name: record.centreName || 'Unassigned centre',
          code: null,
          branchId: record.branchId,
          status: null,
        })
      }
      const list = map.get(id) ?? []
      list.push(record)
      map.set(id, list)
    }
    return map
  }
  const currentCentreRecords = groupCentreRecords(allCurrentRecords)
  const priorCentreRecords = groupCentreRecords(
    attendanceRecords.filter((r) => dateOfYear(r.date) === priorYear),
  )
  const bibleStudyCentres: AnnualCentreRow[] = [...bibleCentreMeta.values()]
    .map((centre) => {
      const cur = aggregateMetrics(currentCentreRecords.get(centre.id) ?? [])
      const pre = aggregateMetrics(priorCentreRecords.get(centre.id) ?? [])
      return {
        id: centre.id,
        name: centre.name,
        code: centre.code,
        branchId: centre.branchId,
        branchName: branchNameById.get(centre.branchId) ?? 'Branch',
        status: centre.status,
        current: cur,
        prior: pre,
        growthPct: growthPct(cur.total, pre.total),
      }
    })
    .sort(
      (a, b) =>
        a.branchName.localeCompare(b.branchName) ||
        b.current.total - a.current.total ||
        a.name.localeCompare(b.name),
    )

  // Conference Centre services: breakdown by branch and service type.
  const conferenceLabelOrder = ['Conference', 'AVS', 'Prayer', 'Other']
  const conferenceRank = (label: string) => {
    const index = conferenceLabelOrder.indexOf(label)
    return index === -1 ? conferenceLabelOrder.length : index
  }
  const conferenceGroups = new Map<
    string,
    {
      branchId: string
      branchName: string
      label: string
      current: AttendanceRecord[]
      prior: AttendanceRecord[]
    }
  >()
  for (const record of attendanceRecords) {
    if (record.serviceKey !== 'conference_centre') continue
    const y = dateOfYear(record.date)
    if (y !== year && y !== priorYear) continue
    const label = record.conferenceLabel || 'Conference Centre'
    const key = `${record.branchId}|${label}`
    const entry = conferenceGroups.get(key) ?? {
      branchId: record.branchId,
      branchName: branchNameById.get(record.branchId) ?? 'Branch',
      label,
      current: [],
      prior: [],
    }
    if (y === year) entry.current.push(record)
    else entry.prior.push(record)
    conferenceGroups.set(key, entry)
  }
  const conferenceCentre: AnnualConferenceRow[] = [...conferenceGroups.values()]
    .map((group) => {
      const cur = aggregateMetrics(group.current)
      const pre = aggregateMetrics(group.prior)
      return {
        key: `${group.branchId}|${group.label}`,
        branchId: group.branchId,
        branchName: group.branchName,
        label: group.label,
        current: cur,
        prior: pre,
        growthPct: growthPct(cur.total, pre.total),
      }
    })
    .sort(
      (a, b) =>
        a.branchName.localeCompare(b.branchName) ||
        conferenceRank(a.label) - conferenceRank(b.label) ||
        b.current.total - a.current.total,
    )

  // Special programme summary current vs prior.
  const programmeSummaryMap = new Map<
    string,
    {
      current: { count: number; attendance: number; cost: number }
      prior: { count: number; attendance: number; cost: number }
    }
  >()
  for (const sheet of specialSheets) {
    const date = String(sheet.service_date ?? '').slice(0, 10)
    const y = dateOfYear(date)
    if (y !== year && y !== priorYear) continue
    if (specialSheetNotHeld.has(String(sheet.id))) continue
    const program = String(sheet.special_program ?? 'other')
    const entry = programmeSummaryMap.get(program) ?? {
      current: { count: 0, attendance: 0, cost: 0 },
      prior: { count: 0, attendance: 0, cost: 0 },
    }
    const target = y === year ? entry.current : entry.prior
    target.count += 1
    target.attendance += totalBySheetId.get(String(sheet.id)) ?? 0
    target.cost += num(sheet.total_cost)
    programmeSummaryMap.set(program, entry)
  }
  const programmes: AnnualProgrammeSummaryRow[] = [...programmeSummaryMap.entries()]
    .map(([program, entry]) => ({
      program,
      label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[program] ?? program.replace(/_/g, ' '),
      current: entry.current,
      prior: entry.prior,
      growthPct: growthPct(entry.current.attendance, entry.prior.attendance),
    }))
    .sort(
      (a, b) =>
        b.current.attendance - a.current.attendance ||
        b.prior.attendance - a.prior.attendance ||
        a.label.localeCompare(b.label),
    )
  const programmeDetails: AnnualProgrammeDetail[] = specialSheets
    .filter((sheet) => dateOfYear(String(sheet.service_date ?? '')) === year)
    .map((sheet) => {
      const program = String(sheet.special_program ?? 'other')
      return {
        id: String(sheet.id),
        date: String(sheet.service_date ?? '').slice(0, 10),
        branchId: String(sheet.branch ?? ''),
        branchName: branchNameById.get(String(sheet.branch ?? '')) ?? 'Branch',
        programme:
          textOrNull(sheet.special_note) ??
          ATTENDANCE_SPECIAL_PROGRAM_LABELS[program] ??
          program,
        specialProgram: program,
        specialProgramLabel: ATTENDANCE_SPECIAL_PROGRAM_LABELS[program] ?? program,
        attendance: totalBySheetId.get(String(sheet.id)) ?? 0,
        cost: num(sheet.total_cost),
        blessings: sheetBlessings(sheet),
        notHeld: specialSheetNotHeld.has(String(sheet.id)),
      }
    })
    .sort(
      (a, b) => b.date.localeCompare(a.date) || a.branchName.localeCompare(b.branchName),
    )

  // Projects and branch life reports.
  let projects: AnnualProjectReport[] = []
  try {
    if (branchFilter) {
      const rows = await adminReadAll<QuarterlyRow>(
        event,
        scope,
        'church_quarterly_reports',
        [
          'id',
          'branch',
          'quarter',
          'status',
          'infrastructure_status',
          'ongoing_projects',
          'recent_projects',
          'worship_activities',
          'special_programs',
          'outreach_evangelism',
          'welfare_followup',
          'member_care',
          'challenges',
          'next_quarter_plan',
          'testimony',
          'other_notes',
        ],
      )
      projects = rows
        .filter(
          (row) =>
            branchIn(row.branch) && String(row.quarter ?? '').startsWith(`${year}-`),
        )
        .map((row) => ({
          id: String(row.id),
          branchId: String(row.branch ?? ''),
          branchName: branchNameById.get(String(row.branch ?? '')) ?? 'Branch',
          quarter: String(row.quarter ?? ''),
          status: String(row.status ?? ''),
          infrastructureStatus: textOrNull(row.infrastructure_status),
          ongoingProjects: textOrNull(row.ongoing_projects),
          recentProjects: textOrNull(row.recent_projects),
          worshipActivities: textOrNull(row.worship_activities),
          specialPrograms: textOrNull(row.special_programs),
          outreachEvangelism: textOrNull(row.outreach_evangelism),
          welfareFollowup: textOrNull(row.welfare_followup),
          memberCare: textOrNull(row.member_care),
          challenges: textOrNull(row.challenges),
          nextQuarterPlan: textOrNull(row.next_quarter_plan),
          testimony: textOrNull(row.testimony),
          otherNotes: textOrNull(row.other_notes),
        }))
        .sort(
          (a, b) =>
            b.quarter.localeCompare(a.quarter) ||
            a.branchName.localeCompare(b.branchName),
        )
    }
  } catch {
    warnings.push('projects_unavailable')
  }

  // Celebrations, weddings and funerals.
  const celebrationRows = branchFilter
    ? await adminReadAll<CelebrationRow>(event, scope, 'celebrations', [
        'id',
        'person',
        'type',
        'event_date',
        'title',
        'message',
        'branch',
      ])
    : []
  const marriageRows = branchFilter
    ? await adminReadAll<MarriageRow>(event, scope, 'marriage_cases', [
        'id',
        'brother_person',
        'sister_person',
        'branch',
        'stage',
        'wedding_date',
        'engagement_date',
        'notes',
      ])
    : []
  const funeralRows = branchFilter
    ? await adminReadAll<FuneralRow>(event, scope, 'funeral_cases', [
        'id',
        'branch',
        'deceased_person',
        'deceased_name',
        'stage',
        'funeral_date',
        'service_of_songs_date',
        'funeral_attendance',
        'service_of_songs_attendance',
      ])
    : []
  const personIds = new Set<string>()
  for (const row of celebrationRows) if (row.person) personIds.add(String(row.person))
  for (const row of marriageRows) {
    if (row.brother_person) personIds.add(String(row.brother_person))
    if (row.sister_person) personIds.add(String(row.sister_person))
  }
  for (const row of funeralRows)
    if (row.deceased_person) personIds.add(String(row.deceased_person))
  const personNames = new Map<string, string>()
  if (personIds.size > 0) {
    try {
      const peopleRows = await readAll<PersonRow>(event, scope, 'people', {
        filter: { id: { _in: [...personIds].slice(0, 150) } },
        fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      })
      for (const person of peopleRows) {
        const name = [person.preferred_name || person.first_name, person.last_name]
          .filter(Boolean)
          .join(' ')
          .trim()
        if (name) personNames.set(String(person.id), name)
      }
    } catch {
      // names are optional
    }
  }
  const personName = (id: unknown): string | null => {
    if (!id) return null
    return personNames.get(String(id)) ?? null
  }
  const activeCelebrations = celebrationRows.filter(
    (row) =>
      branchIn(row.branch) &&
      dateOfYear(row.event_date) === year &&
      String(row.type ?? '') !== 'birthday',
  )
  const newBirths: AnnualCelebrationItem[] = activeCelebrations
    .filter((row) => row.type === 'new_birth')
    .map((row) => ({
      id: String(row.id),
      date: String(row.event_date ?? '').slice(0, 10),
      branchId: String(row.branch ?? ''),
      branchName: branchNameById.get(String(row.branch ?? '')) ?? 'Branch',
      personName: personName(row.person),
      title: textOrNull(row.title),
      message: textOrNull(row.message),
      type: String(row.type ?? 'new_birth'),
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const otherCelebrations: AnnualCelebrationItem[] = activeCelebrations
    .filter((row) => row.type !== 'new_birth')
    .map((row) => ({
      id: String(row.id),
      date: String(row.event_date ?? '').slice(0, 10),
      branchId: String(row.branch ?? ''),
      branchName: branchNameById.get(String(row.branch ?? '')) ?? 'Branch',
      personName: personName(row.person),
      title: textOrNull(row.title),
      message: textOrNull(row.message),
      type: String(row.type ?? 'other'),
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const weddings: AnnualCelebrationItem[] = marriageRows
    .filter(
      (row) =>
        branchIn(row.branch) &&
        dateOfYear(row.wedding_date) === year &&
        String(row.stage ?? '') !== 'halted' &&
        String(row.stage ?? '') !== 'transferred_out',
    )
    .map((row) => ({
      id: String(row.id),
      date: String(row.wedding_date ?? '').slice(0, 10),
      branchId: String(row.branch ?? ''),
      branchName: branchNameById.get(String(row.branch ?? '')) ?? 'Branch',
      personName:
        [personName(row.brother_person), personName(row.sister_person)]
          .filter(Boolean)
          .join(' & ') || null,
      title: 'Wedding',
      message: textOrNull(row.notes),
      type: 'wedding',
      detail: textOrNull(row.stage),
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const funerals: AnnualCelebrationItem[] = funeralRows
    .filter((row) => {
      if (!branchIn(row.branch)) return false
      if (String(row.stage ?? '') === 'cancelled') return false
      const date = String(row.funeral_date ?? row.service_of_songs_date ?? '').slice(
        0,
        10,
      )
      return dateOfYear(date) === year
    })
    .map((row) => {
      const date = String(row.funeral_date ?? row.service_of_songs_date ?? '').slice(
        0,
        10,
      )
      return {
        id: String(row.id),
        date,
        branchId: String(row.branch ?? ''),
        branchName: branchNameById.get(String(row.branch ?? '')) ?? 'Branch',
        personName:
          textOrNull(row.deceased_name) ?? personName(row.deceased_person) ?? 'Deceased',
        title: 'Funeral',
        message: textOrNull(row.stage),
        type: 'funeral',
        attendance: row.funeral_attendance ?? row.service_of_songs_attendance ?? null,
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date))

  // Branch rows current vs prior, with activity counts.
  const projectCountByBranch = new Map<string, number>()
  for (const p of projects)
    projectCountByBranch.set(p.branchId, (projectCountByBranch.get(p.branchId) ?? 0) + 1)
  const celebrationCountByBranch = new Map<string, number>()
  for (const c of [...newBirths, ...otherCelebrations])
    celebrationCountByBranch.set(
      c.branchId,
      (celebrationCountByBranch.get(c.branchId) ?? 0) + 1,
    )
  const weddingCountByBranch = new Map<string, number>()
  for (const w of weddings)
    weddingCountByBranch.set(w.branchId, (weddingCountByBranch.get(w.branchId) ?? 0) + 1)
  const funeralCountByBranch = new Map<string, number>()
  for (const f of funerals)
    funeralCountByBranch.set(f.branchId, (funeralCountByBranch.get(f.branchId) ?? 0) + 1)
  const branches: AnnualBranchRow[] = selectedBranches
    .map((branch) => {
      const set = new Set([String(branch.id)])
      const cur = statsFor(currentFrom, currentTo, set)
      const pre = statsFor(priorFrom, priorTo, set)
      return {
        branchId: String(branch.id),
        branchName: String(branch.name),
        zoneId: branch.zone ? String(branch.zone) : null,
        zoneName: branch.zone ? (zoneNameById.get(String(branch.zone)) ?? null) : null,
        ...cur,
        prior: pre,
        growthPct: growthPct(cur.attendance.total, pre.attendance.total),
        newcomerGrowthPct: growthPct(cur.newcomers, pre.newcomers),
        blessingGrowthPct: growthPct(cur.blessings.total, pre.blessings.total),
        projects: projectCountByBranch.get(String(branch.id)) ?? 0,
        celebrations: celebrationCountByBranch.get(String(branch.id)) ?? 0,
        weddings: weddingCountByBranch.get(String(branch.id)) ?? 0,
        funerals: funeralCountByBranch.get(String(branch.id)) ?? 0,
      }
    })
    .sort(
      (a, b) =>
        String(a.zoneName ?? '').localeCompare(String(b.zoneName ?? '')) ||
        a.branchName.localeCompare(b.branchName),
    )

  // Quarterly comparison rows (current vs prior, QoQ).
  const quarters: AnnualQuarterRow[] = []
  for (let q = 1; q <= 4; q += 1) {
    const fromMonth = (q - 1) * 3 + 1
    const toMonth = q * 3
    const curFrom = isoDate(year, fromMonth, 1)
    const curTo = isoDate(year, toMonth, daysInMonth(year, toMonth))
    const preFrom = isoDate(priorYear, fromMonth, 1)
    const preTo = isoDate(priorYear, toMonth, daysInMonth(priorYear, toMonth))
    const curStats = statsFor(curFrom, curTo)
    const preStats = statsFor(preFrom, preTo)
    const previous = quarters[q - 2]
    quarters.push({
      quarter: q,
      label: `Q${q}`,
      current: curStats,
      prior: preStats,
      growthPct: growthPct(curStats.attendance.total, preStats.attendance.total),
      qoqPct: previous
        ? growthPct(curStats.attendance.total, previous.current.attendance.total)
        : null,
    })
  }

  // Monthly comparison rows (current vs prior, MoM).
  const months: AnnualMonthRow[] = []
  for (let month = 1; month <= 12; month += 1) {
    const curFrom = isoDate(year, month, 1)
    const curTo = isoDate(year, month, daysInMonth(year, month))
    const preFrom = isoDate(priorYear, month, 1)
    const preTo = isoDate(priorYear, month, daysInMonth(priorYear, month))
    const curStats = statsFor(curFrom, curTo)
    const preStats = statsFor(preFrom, preTo)
    const previous = months[month - 2]
    months.push({
      month,
      label: monthLabel(month),
      current: curStats,
      prior: preStats,
      growthPct: growthPct(curStats.attendance.total, preStats.attendance.total),
      momPct: previous
        ? growthPct(curStats.attendance.total, previous.current.attendance.total)
        : null,
    })
  }

  // Weekly rows: weeks with current-year activity; prior-year same week.
  const weekStarts = new Set<string>()
  for (const rec of currentRecords) weekStarts.add(weekStart(rec.date))
  for (const event of newcomerEvents) {
    if (dateOfYear(event.date) === year) weekStarts.add(weekStart(event.date))
  }
  for (const event of blessingEvents) {
    if (dateOfYear(event.date) === year) weekStarts.add(weekStart(event.date))
  }
  const sortedWeekStarts = [...weekStarts].sort()
  const weeks: AnnualWeekRow[] = []
  for (const start of sortedWeekStarts) {
    const end = addDays(start, 6)
    const curStats = statsFor(start, end)
    const preFrom = shiftYear(start, -1)
    const preTo = shiftYear(end, -1)
    const preStats = statsFor(preFrom, preTo)
    const previous = weeks[weeks.length - 1]
    weeks.push({
      weekStart: start,
      label: `${shortDate(start)}`,
      current: curStats,
      prior: preStats,
      growthPct: growthPct(curStats.attendance.total, preStats.attendance.total),
      wowPct: previous
        ? growthPct(curStats.attendance.total, previous.current.attendance.total)
        : null,
    })
  }

  // MTD / QTD / YTD cards.
  const selectedYearNow = year === currentYear
  const cutoff = selectedYearNow ? now : `${year}-12-31`
  const cutoffMonth = monthOf(cutoff)
  const quarterStartMonth = Math.floor((cutoffMonth - 1) / 3) * 3 + 1
  const qtdFrom = isoDate(year, quarterStartMonth, 1)
  const mtdFrom = isoDate(year, cutoffMonth, 1)
  const ytdFrom = `${year}-01-01`
  const periodCard = (
    key: AnnualPeriodCard['key'],
    label: string,
    fromDate: string,
    toDate: string,
  ): AnnualPeriodCard => {
    const curStats = statsFor(fromDate, toDate)
    const preFrom = shiftYear(fromDate, -1)
    const preTo = shiftYear(toDate, -1)
    const preStats = statsFor(preFrom, preTo)
    return {
      key,
      label,
      from: fromDate,
      to: toDate,
      current: curStats,
      prior: preStats,
      growthPct: growthPct(curStats.attendance.total, preStats.attendance.total),
    }
  }
  const periods: AnnualPeriodCard[] = [
    periodCard('mtd', 'Month to date', mtdFrom, cutoff),
    periodCard('qtd', 'Quarter to date', qtdFrom, cutoff),
    periodCard('ytd', 'Year to date', ytdFrom, cutoff),
  ]

  const currentBible = allCurrentRecords
    .filter((r) => r.serviceKey === 'bible_study')
    .reduce((sum, r) => sum + r.total, 0)
  const currentConference = allCurrentRecords
    .filter((r) => r.serviceKey === 'conference_centre')
    .reduce((sum, r) => sum + r.total, 0)

  const blessingBreakdownFor = (
    fromDate: string,
    toDate: string,
  ): AnnualBlessingsBreakdown => {
    const services = emptyBlessings()
    const specialPrograms = emptyBlessings()
    for (const event of blessingEvents) {
      if (!inRange(event.date, fromDate, toDate)) continue
      addBlessings(
        event.source === 'specialPrograms' ? specialPrograms : services,
        event.blessings,
      )
    }
    const total = emptyBlessings()
    addBlessings(total, services)
    addBlessings(total, specialPrograms)
    return { services, specialPrograms, total }
  }

  // Annual financial summary from branch financial records. Only included
  // when the caller has finance read permission.
  let financials: AnnualFinancialReport | null = null
  if (branchFilter && can(scope, 'branch_financial_records', 'read')) {
    try {
      const financeRows = await adminReadAll<FinancialRecordRow>(
        event,
        scope,
        'branch_financial_records',
        ['id', 'branch', 'month', 'income', 'intervention', 'faith_city'],
        {
          _and: [
            branchFilter,
            { month: { _gte: `${priorYear}-01-01`, _lte: `${year}-12-31` } },
          ],
        },
      )
      const emptyAmounts = (): AnnualFinanceAmounts => ({
        income: 0,
        intervention: 0,
        faithCity: 0,
        missionaryFunds: 0,
      })
      const recordsByMonth = new Map<string, AnnualFinanceAmounts>()
      const recordedMonths = new Set<string>()
      const monthByFinanceRow = new Map<string, string>()
      for (const row of financeRows) {
        if (!branchIn(row.branch)) continue
        const monthKey = String(row.month ?? '').slice(0, 7)
        if (!/^\d{4}-\d{2}$/.test(monthKey)) continue
        if (
          monthKey.slice(0, 4) !== String(year) &&
          monthKey.slice(0, 4) !== String(priorYear)
        )
          continue
        const amounts = recordsByMonth.get(monthKey) ?? emptyAmounts()
        amounts.income += num(row.income)
        amounts.intervention += num(row.intervention)
        amounts.faithCity += num(row.faith_city)
        recordsByMonth.set(monthKey, amounts)
        recordedMonths.add(monthKey)
        if (row.id) monthByFinanceRow.set(String(row.id), monthKey)
      }
      if (monthByFinanceRow.size > 0) {
        try {
          // weca_returns.period is a text field in Directus, which rejects
          // text `_gte`/`_lte` filters (the query silently returned no rows
          // and Missionary Funds stayed at zero in the DOCX). Match the exact
          // month keys with `_in` instead.
          const periods: string[] = []
          for (const y of [priorYear, year]) {
            for (let m = 1; m <= 12; m += 1) {
              periods.push(`${y}-${String(m).padStart(2, '0')}`)
            }
          }
          const wecaRows = await adminReadAll<WecaReturnRow>(
            event,
            scope,
            'weca_returns',
            ['financial_record', 'branch', 'period', 'computed_mf'],
            {
              _and: [branchFilter, { period: { _in: periods } }],
            },
          )
          for (const row of wecaRows) {
            if (row.branch && !branchIn(row.branch)) continue
            const monthKey = row.financial_record
              ? monthByFinanceRow.get(String(row.financial_record))
              : undefined
            if (!monthKey) continue
            const amounts = recordsByMonth.get(monthKey) ?? emptyAmounts()
            // 10% and/or 20% Missionary Funds (MF) computed per branch/month.
            amounts.missionaryFunds += num(row.computed_mf)
            recordsByMonth.set(monthKey, amounts)
          }
        } catch {
          warnings.push('missionary_funds_unavailable')
        }
      }
      const currentTotal = emptyAmounts()
      const priorTotal = emptyAmounts()
      const financeMonths: AnnualFinanceMonthRow[] = []
      for (let month = 1; month <= 12; month += 1) {
        const suffix = String(month).padStart(2, '0')
        const currentKey = `${year}-${suffix}`
        const priorKey = `${priorYear}-${suffix}`
        const cur = recordsByMonth.get(currentKey) ?? emptyAmounts()
        const pre = recordsByMonth.get(priorKey) ?? emptyAmounts()
        currentTotal.income += cur.income
        currentTotal.intervention += cur.intervention
        currentTotal.faithCity += cur.faithCity
        currentTotal.missionaryFunds += cur.missionaryFunds
        priorTotal.income += pre.income
        priorTotal.intervention += pre.intervention
        priorTotal.faithCity += pre.faithCity
        priorTotal.missionaryFunds += pre.missionaryFunds
        financeMonths.push({
          month,
          label: monthLabel(month),
          current: cur,
          prior: pre,
          currentRecorded: recordedMonths.has(currentKey),
          priorRecorded: recordedMonths.has(priorKey),
          incomeGrowthPct:
            recordedMonths.has(currentKey) && recordedMonths.has(priorKey)
              ? growthPct(cur.income, pre.income)
              : null,
        })
      }
      const currentMonthNumbers = [...recordedMonths]
        .filter((key) => key.startsWith(`${year}-`))
        .map((key) => Number(key.slice(5, 7)))
      const latestMonthNumber = currentMonthNumbers.sort((a, b) => b - a)[0]
      financials = {
        months: financeMonths,
        current: currentTotal,
        prior: priorTotal,
        incomeGrowthPct: growthPct(currentTotal.income, priorTotal.income),
        currentMonths: currentMonthNumbers.length,
        priorMonths: [...recordedMonths].filter((key) => key.startsWith(`${priorYear}-`))
          .length,
        latestMonth:
          latestMonthNumber !== undefined
            ? `${monthLabel(latestMonthNumber)} ${year}`
            : null,
      }
    } catch {
      warnings.push('finance_unavailable')
    }
  }

  return {
    filters: {
      year,
      priorYear,
      scopeType,
      scopeLabel,
      area: areaParam || null,
      zone: zoneParam || null,
      branch: branchParam || null,
      service: selectedService || null,
      branchIds,
      generatedAt: now,
    },
    baseline: { key: baselineServiceKey, label: baselineServiceLabel },
    serviceOptions,
    summary: {
      current,
      prior,
      growthPct: growthPct(current.attendance.total, prior.attendance.total),
      newcomerGrowthPct: growthPct(current.newcomers, prior.newcomers),
      blessingGrowthPct: growthPct(current.blessings.total, prior.blessings.total),
      bibleStudyAttendance: currentBible,
      conferenceAttendance: currentConference,
      specialProgramCost: current.programs.cost,
      priorSpecialProgramCost: prior.programs.cost,
    },
    periods,
    services,
    quarters,
    months,
    weeks,
    programmes,
    programmeDetails,
    bibleStudyCentres,
    conferenceCentre,
    blessingsBreakdown: {
      current: blessingBreakdownFor(currentFrom, currentTo),
      prior: blessingBreakdownFor(priorFrom, priorTo),
    },
    financials,
    branches,
    projects,
    celebrations: {
      newBirths,
      other: otherCelebrations,
      weddings,
      funerals,
    },
    warnings,
  }
}
