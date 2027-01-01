import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { can } from './portal'
import {
  buildAnnualReport,
  type AnnualBlessings,
  type AnnualReport,
  type AnnualMetrics,
} from './annual-report'
import {
  buildTargetComparison,
  loadGrowthTargets,
  type GrowthBranchTargetComparison,
  type GrowthTargetRecord,
} from './growth-targets'

const DEFAULT_YEARS = [2023, 2024, 2025, 2026]

interface GrowthChange {
  first: number
  last: number
  change: number
  changePct: number | null
  cagrPct: number | null
  trend: 'growing' | 'declining' | 'stable' | 'insufficient'
}

export interface GrowthYearRow {
  year: number
  attendance: number
  sessions: number
  averageAttendance: number
  peakAttendance: number
  newcomers: number
  blessings: number
  specialPrograms: number
  specialProgramAttendance: number
  specialProgramCost: number
  childDedications: number
  bibleStudyAttendance: number
  conferenceAttendance: number
  newBirths: number
  weddings: number
  funerals: number
}

export interface GrowthScorecardRow extends GrowthChange {
  key: string
  label: string
  unit: 'count' | 'currency' | 'average'
  byYear: Record<string, number>
  bestYear: number | null
}

export interface GrowthServiceRow extends GrowthChange {
  key: string
  label: string
  byYear: Record<string, AnnualMetrics>
  sharePctLastYear: number | null
}

export interface GrowthProgrammeRow extends GrowthChange {
  program: string
  label: string
  byYear: Record<string, { count: number; attendance: number; cost: number }>
  costPerAttendeeLast: number | null
}

export interface GrowthProgrammeDetailRow {
  year: number
  id: string
  date: string
  branchId: string
  branchName: string
  programme: string
  label: string
  attendance: number
  cost: number
  blessings: number
  notHeld: boolean
}

export interface GrowthBranchRow {
  branchId: string
  branchName: string
  zoneName: string | null
  byYear: Record<
    string,
    {
      attendance: number
      newcomers: number
      blessings: number
      specialProgramAttendance: number
      projects: number
      celebrations: number
    }
  >
  attendance: GrowthChange
  newcomers: GrowthChange
  blessings: GrowthChange
  rankLastYear: number
  targetsByYear: Record<string, GrowthBranchTargetComparison>
}

export interface GrowthQuarterRow {
  quarter: number
  label: string
  attendance: number
  newcomers: number
  blessings: number
  specialPrograms: number
  specialProgramAttendance: number
  childDedications: number
}

export interface GrowthMonthRow {
  month: number
  label: string
  byYear: Record<string, { attendance: number; newcomers: number; blessings: number }>
}

export interface GrowthBlessingTypeRow extends GrowthChange {
  key: keyof AnnualBlessings
  label: string
  byYear: Record<string, number>
  sharePctLastYear: number | null
}

export interface GrowthBlessings {
  byYear: Record<
    string,
    {
      services: AnnualBlessings
      specialPrograms: AnnualBlessings
      total: AnnualBlessings
    }
  >
  types: GrowthBlessingTypeRow[]
}

export interface GrowthInsight {
  title: string
  detail: string
  tone: 'positive' | 'warning' | 'neutral'
}

export interface ChurchGrowthReport {
  years: number[]
  scopeLabel: string
  filters: {
    area: string | null
    zone: string | null
    branch: string | null
  }
  generatedAt: string
  yearly: GrowthYearRow[]
  scorecard: GrowthScorecardRow[]
  services: GrowthServiceRow[]
  programmes: GrowthProgrammeRow[]
  programmeDetails: GrowthProgrammeDetailRow[]
  branches: GrowthBranchRow[]
  quarters: Record<string, GrowthQuarterRow[]>
  months: GrowthMonthRow[]
  blessings: GrowthBlessings
  newcomers: {
    byYear: Record<string, { total: number; quarters: number[] }>
    growth: GrowthChange
  }
  bibleStudy: {
    totals: Record<string, AnnualMetrics>
    centres: Array<{
      id: string
      name: string
      branchName: string
      status: string | null
      byYear: Record<string, AnnualMetrics>
      growth: GrowthChange
    }>
  }
  insights: GrowthInsight[]
  warnings: string[]
  targets: GrowthTargetRecord[]
  targetComparisons: GrowthBranchTargetComparison[]
  capabilities: {
    canManageTargets: boolean
    canSendDigest: boolean
  }
}

const SCORECARD_DEFS: Array<{
  key: keyof GrowthYearRow
  label: string
  unit: GrowthScorecardRow['unit']
}> = [
  { key: 'attendance', label: 'Total attendance', unit: 'count' },
  { key: 'averageAttendance', label: 'Average attendance / session', unit: 'average' },
  { key: 'newcomers', label: 'Newcomers', unit: 'count' },
  { key: 'blessings', label: 'Total blessings', unit: 'count' },
  { key: 'specialPrograms', label: 'Special programmes held', unit: 'count' },
  {
    key: 'specialProgramAttendance',
    label: 'Special programme attendance',
    unit: 'count',
  },
  { key: 'childDedications', label: 'Child dedications', unit: 'count' },
  { key: 'bibleStudyAttendance', label: 'Bible Study attendance', unit: 'count' },
  { key: 'newBirths', label: 'New births celebrated', unit: 'count' },
]

const BLESSING_TYPES: Array<{ key: keyof AnnualBlessings; label: string }> = [
  { key: 'salvation', label: 'Salvation' },
  { key: 'sanctification', label: 'Sanctification' },
  { key: 'baptismHolyGhost', label: 'Baptism of the Holy Ghost' },
  { key: 'reanointing', label: 'Re-anointing' },
  { key: 'healing', label: 'Healing' },
  { key: 'other', label: 'Other blessings' },
  { key: 'total', label: 'Total blessings' },
]

function round1(value: number): number {
  return Math.round(value * 10) / 10
}
function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function parseYears(query: Record<string, unknown>): number[] {
  if (typeof query.years !== 'string' || query.years.trim() === '') {
    return [...DEFAULT_YEARS]
  }
  const requested = query.years
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value >= 2000 && value <= 2100)
  const years = [...new Set(requested)].sort((a, b) => a - b)
  return years.length > 0 ? years : [...DEFAULT_YEARS]
}

function growthChange(first: number, last: number, yearCount: number): GrowthChange {
  const change = round1(last - first)
  const changePct = first > 0 ? round1((change / first) * 100) : null
  const cagrPct =
    first > 0 && last > 0 && yearCount > 1
      ? round1(((last / first) ** (1 / (yearCount - 1)) - 1) * 100)
      : null
  const trend =
    first === 0 && last === 0
      ? 'insufficient'
      : change > 0
        ? 'growing'
        : change < 0
          ? 'declining'
          : 'stable'
  return { first: round1(first), last: round1(last), change, changePct, cagrPct, trend }
}

function copyBlessings(source: AnnualBlessings): AnnualBlessings {
  return {
    salvation: source.salvation,
    sanctification: source.sanctification,
    baptismHolyGhost: source.baptismHolyGhost,
    reanointing: source.reanointing,
    healing: source.healing,
    other: source.other,
    total: source.total,
  }
}

function buildYearRows(years: number[], reports: AnnualReport[]): GrowthYearRow[] {
  return reports.map((report, index) => {
    const current = report.summary.current
    return {
      year: years[index] ?? 0,
      attendance: current.attendance.total,
      sessions: current.attendance.frequency,
      averageAttendance: current.attendance.average,
      peakAttendance: current.attendance.peak,
      newcomers: current.newcomers,
      blessings: current.blessings.total,
      specialPrograms: current.programs.count,
      specialProgramAttendance: current.programs.attendance,
      specialProgramCost: current.programs.cost,
      childDedications: current.childDedications,
      bibleStudyAttendance: report.summary.bibleStudyAttendance,
      conferenceAttendance: report.summary.conferenceAttendance,
      newBirths: report.celebrations.newBirths.length,
      weddings: report.celebrations.weddings.length,
      funerals: report.celebrations.funerals.length,
    }
  })
}

function scorecardRow(
  def: (typeof SCORECARD_DEFS)[number],
  rows: GrowthYearRow[],
): GrowthScorecardRow {
  const byYear: Record<string, number> = {}
  let bestYear: number | null = null
  let bestValue = -Infinity
  for (const row of rows) {
    const value = Number(row[def.key] ?? 0)
    byYear[String(row.year)] = round1(value)
    if (value > bestValue) {
      bestValue = value
      bestYear = row.year
    }
  }
  const first = Number(rows[0]?.[def.key] ?? 0)
  const last = Number(rows[rows.length - 1]?.[def.key] ?? 0)
  return {
    key: String(def.key),
    label: def.label,
    unit: def.unit,
    byYear,
    bestYear,
    ...growthChange(first, last, rows.length),
  }
}

function buildScorecard(rows: GrowthYearRow[]): GrowthScorecardRow[] {
  return SCORECARD_DEFS.map((def) => scorecardRow(def, rows))
}

function serviceEntries(
  reports: AnnualReport[],
  years: number[],
): Array<{ key: string; label: string; byYear: Record<string, AnnualMetrics> }> {
  const map = new Map<
    string,
    { key: string; label: string; byYear: Record<string, AnnualMetrics> }
  >()
  reports.forEach((report, index) => {
    const yearKey = String(years[index])
    for (const row of report.services) {
      const entry = map.get(row.key) ?? { key: row.key, label: row.label, byYear: {} }
      entry.label = row.label
      entry.byYear[yearKey] = { ...row.current }
      map.set(row.key, entry)
    }
  })
  return [...map.values()]
}

function buildServices(
  reports: AnnualReport[],
  years: number[],
  lastAttendance: number,
): GrowthServiceRow[] {
  return serviceEntries(reports, years)
    .map((entry) => {
      const first = entry.byYear[String(years[0])]?.total ?? 0
      const last = entry.byYear[String(years[years.length - 1])]?.total ?? 0
      return {
        ...entry,
        sharePctLastYear:
          lastAttendance > 0 ? round1((last / lastAttendance) * 100) : null,
        ...growthChange(first, last, years.length),
      }
    })
    .sort((a, b) => b.last - a.last || a.label.localeCompare(b.label))
}

function buildProgrammes(reports: AnnualReport[], years: number[]): GrowthProgrammeRow[] {
  const map = new Map<
    string,
    {
      program: string
      label: string
      byYear: Record<string, { count: number; attendance: number; cost: number }>
    }
  >()
  reports.forEach((report, index) => {
    const yearKey = String(years[index])
    for (const row of report.programmes) {
      const entry = map.get(row.program) ?? {
        program: row.program,
        label: row.label,
        byYear: {},
      }
      entry.label = row.label
      entry.byYear[yearKey] = { ...row.current }
      map.set(row.program, entry)
    }
  })
  return [...map.values()]
    .map((entry) => {
      const first = entry.byYear[String(years[0])]?.attendance ?? 0
      const lastEntry = entry.byYear[String(years[years.length - 1])]
      const last = lastEntry?.attendance ?? 0
      return {
        ...entry,
        costPerAttendeeLast:
          lastEntry && lastEntry.attendance > 0
            ? round2(lastEntry.cost / lastEntry.attendance)
            : null,
        ...growthChange(first, last, years.length),
      }
    })
    .sort((a, b) => b.last - a.last || a.label.localeCompare(b.label))
}

function buildProgrammeDetails(
  reports: AnnualReport[],
  years: number[],
): GrowthProgrammeDetailRow[] {
  const rows: GrowthProgrammeDetailRow[] = []
  reports.forEach((report, index) => {
    for (const detail of report.programmeDetails) {
      rows.push({
        year: years[index] ?? 0,
        id: detail.id,
        date: detail.date,
        branchId: detail.branchId,
        branchName: detail.branchName,
        programme: detail.programme,
        label: detail.specialProgramLabel || detail.specialProgram,
        attendance: detail.attendance,
        cost: detail.cost,
        blessings: detail.blessings.total,
        notHeld: detail.notHeld,
      })
    }
  })
  return rows.sort((a, b) => b.date.localeCompare(a.date))
}

function buildQuarterRows(
  reports: AnnualReport[],
  years: number[],
): Record<string, GrowthQuarterRow[]> {
  const out: Record<string, GrowthQuarterRow[]> = {}
  reports.forEach((report, index) => {
    out[String(years[index])] = report.quarters.map((quarter) => ({
      quarter: quarter.quarter,
      label: quarter.label,
      attendance: quarter.current.attendance.total,
      newcomers: quarter.current.newcomers,
      blessings: quarter.current.blessings.total,
      specialPrograms: quarter.current.programs.count,
      specialProgramAttendance: quarter.current.programs.attendance,
      childDedications: quarter.current.childDedications,
    }))
  })
  return out
}

function buildMonthRows(reports: AnnualReport[], years: number[]): GrowthMonthRow[] {
  const months: GrowthMonthRow[] = []
  for (let month = 1; month <= 12; month += 1) {
    const label = reports[0]?.months[month - 1]?.label ?? String(month)
    const row: GrowthMonthRow = { month, label, byYear: {} }
    reports.forEach((report, index) => {
      const entry = report.months[month - 1]
      row.byYear[String(years[index])] = {
        attendance: entry?.current.attendance.total ?? 0,
        newcomers: entry?.current.newcomers ?? 0,
        blessings: entry?.current.blessings.total ?? 0,
      }
    })
    months.push(row)
  }
  return months
}

interface BranchAggregate {
  branchId: string
  branchName: string
  zoneName: string | null
  byYear: Record<
    string,
    {
      attendance: number
      newcomers: number
      blessings: number
      specialProgramAttendance: number
      projects: number
      celebrations: number
    }
  >
}

function collectBranchEntries(
  reports: AnnualReport[],
  years: number[],
): BranchAggregate[] {
  const map = new Map<string, BranchAggregate>()
  reports.forEach((report, index) => {
    const yearKey = String(years[index])
    for (const branch of report.branches) {
      const entry = map.get(branch.branchId) ?? {
        branchId: branch.branchId,
        branchName: branch.branchName,
        zoneName: branch.zoneName,
        byYear: {},
      }
      entry.branchName = branch.branchName
      entry.zoneName = branch.zoneName
      entry.byYear[yearKey] = {
        attendance: branch.attendance.total,
        newcomers: branch.newcomers,
        blessings: branch.blessings.total,
        specialProgramAttendance: branch.programs.attendance,
        projects: branch.projects,
        celebrations: branch.celebrations,
      }
      map.set(branch.branchId, entry)
    }
  })
  return [...map.values()]
}

function branchGrowthRow(entry: BranchAggregate, years: number[]): GrowthBranchRow {
  const first = entry.byYear[String(years[0])]
  const last = entry.byYear[String(years[years.length - 1])]
  return {
    ...entry,
    attendance: growthChange(first?.attendance ?? 0, last?.attendance ?? 0, years.length),
    newcomers: growthChange(first?.newcomers ?? 0, last?.newcomers ?? 0, years.length),
    blessings: growthChange(first?.blessings ?? 0, last?.blessings ?? 0, years.length),
    rankLastYear: 0,
    targetsByYear: {},
  }
}

function buildBranches(reports: AnnualReport[], years: number[]): GrowthBranchRow[] {
  const sorted = collectBranchEntries(reports, years)
    .map((entry) => branchGrowthRow(entry, years))
    .sort(
      (a, b) =>
        b.attendance.last - a.attendance.last || a.branchName.localeCompare(b.branchName),
    )
  sorted.forEach((row, index) => {
    row.rankLastYear = index + 1
  })
  return sorted
}

function buildBlessings(reports: AnnualReport[], years: number[]): GrowthBlessings {
  const byYear: GrowthBlessings['byYear'] = {}
  reports.forEach((report, index) => {
    const breakdown = report.blessingsBreakdown.current
    byYear[String(years[index])] = {
      services: copyBlessings(breakdown.services),
      specialPrograms: copyBlessings(breakdown.specialPrograms),
      total: copyBlessings(breakdown.total),
    }
  })
  const lastYearKey = String(years[years.length - 1])
  const lastTotal = byYear[lastYearKey]?.total.total ?? 0
  const types = BLESSING_TYPES.map((type) => {
    const series: Record<string, number> = {}
    for (const year of years) {
      series[String(year)] = byYear[String(year)]?.total[type.key] ?? 0
    }
    const first = series[String(years[0])] ?? 0
    const last = series[lastYearKey] ?? 0
    return {
      key: type.key,
      label: type.label,
      byYear: series,
      sharePctLastYear:
        type.key !== 'total' && lastTotal > 0 ? round1((last / lastTotal) * 100) : null,
      ...growthChange(first, last, years.length),
    }
  })
  return { byYear, types }
}

function buildNewcomers(
  reports: AnnualReport[],
  years: number[],
): ChurchGrowthReport['newcomers'] {
  const byYear: Record<string, { total: number; quarters: number[] }> = {}
  reports.forEach((report, index) => {
    byYear[String(years[index])] = {
      total: report.summary.current.newcomers,
      quarters: report.quarters.map((quarter) => quarter.current.newcomers),
    }
  })
  const first = byYear[String(years[0])]?.total ?? 0
  const last = byYear[String(years[years.length - 1])]?.total ?? 0
  return { byYear, growth: growthChange(first, last, years.length) }
}

function sumCentreMetrics(centres: AnnualReport['bibleStudyCentres']): AnnualMetrics {
  let frequency = 0
  let total = 0
  let peak = 0
  for (const centre of centres) {
    frequency += centre.current.frequency
    total += centre.current.total
    peak = Math.max(peak, centre.current.peak)
  }
  return {
    frequency,
    total,
    average: frequency > 0 ? round1(total / frequency) : 0,
    peak,
  }
}

interface BibleStudyAggregate {
  id: string
  name: string
  branchName: string
  status: string | null
  byYear: Record<string, AnnualMetrics>
}

function collectCentreEntries(
  reports: AnnualReport[],
  years: number[],
): BibleStudyAggregate[] {
  const map = new Map<string, BibleStudyAggregate>()
  reports.forEach((report, index) => {
    const yearKey = String(years[index])
    for (const centre of report.bibleStudyCentres) {
      const entry = map.get(centre.id) ?? {
        id: centre.id,
        name: centre.name,
        branchName: centre.branchName,
        status: centre.status,
        byYear: {},
      }
      entry.name = centre.name
      entry.branchName = centre.branchName
      entry.byYear[yearKey] = { ...centre.current }
      map.set(centre.id, entry)
    }
  })
  return [...map.values()]
}

function buildBibleStudy(
  reports: AnnualReport[],
  years: number[],
): ChurchGrowthReport['bibleStudy'] {
  const totals: Record<string, AnnualMetrics> = {}
  reports.forEach((report, index) => {
    totals[String(years[index])] = sumCentreMetrics(report.bibleStudyCentres)
  })
  const centres = collectCentreEntries(reports, years)
    .map((entry) => {
      const first = entry.byYear[String(years[0])]?.total ?? 0
      const last = entry.byYear[String(years[years.length - 1])]?.total ?? 0
      return { ...entry, growth: growthChange(first, last, years.length) }
    })
    .sort(
      (a, b) =>
        b.growth.last - a.growth.last ||
        a.branchName.localeCompare(b.branchName) ||
        a.name.localeCompare(b.name),
    )
  return { totals, centres }
}

function pctText(value: number | null): string {
  if (value === null) return 'n/a'
  return `${value >= 0 ? '+' : ''}${value}%`
}

function attendanceInsights(
  yearly: GrowthYearRow[],
  scorecard: GrowthScorecardRow[],
): GrowthInsight[] {
  if (yearly.length < 2) return []
  const attendance = scorecard.find((row) => row.key === 'attendance')
  if (!attendance) return []
  const first = yearly[0]
  const last = yearly[yearly.length - 1]
  if (!first || !last) return []
  const peak = [...yearly].sort((a, b) => b.attendance - a.attendance)[0]
  return [
    {
      title: 'Attendance trajectory',
      detail: `${first.year} → ${last.year}: ${first.attendance} → ${last.attendance} (${pctText(attendance.changePct)}; CAGR ${pctText(attendance.cagrPct)}). Peak year: ${peak?.year} (${peak?.attendance}).`,
      tone:
        attendance.trend === 'growing'
          ? 'positive'
          : attendance.trend === 'declining'
            ? 'warning'
            : 'neutral',
    },
  ]
}

function serviceInsights(services: GrowthServiceRow[]): GrowthInsight[] {
  const withData = services.filter((row) => row.first > 0 && row.last > 0)
  const fastest = [...withData].sort(
    (a, b) => (b.changePct ?? -999) - (a.changePct ?? -999),
  )[0]
  const largest = services[0]
  const insights: GrowthInsight[] = []
  if (largest) {
    insights.push({
      title: 'Largest attendance service',
      detail: `${largest.label} led in ${largest.last > 0 ? 'the latest year' : 'attendance'} with ${largest.last} total${largest.sharePctLastYear !== null ? ` (${largest.sharePctLastYear}% share)` : ''}.`,
      tone: 'neutral',
    })
  }
  if (fastest && fastest.change > 0) {
    insights.push({
      title: 'Fastest-growing service',
      detail: `${fastest.label}: ${fastest.first} → ${fastest.last} (${pctText(fastest.changePct)}).`,
      tone: 'positive',
    })
  }
  return insights
}

function programmeInsights(programmes: GrowthProgrammeRow[]): GrowthInsight[] {
  if (programmes.length === 0) return []
  const top = programmes[0]
  if (!top) return []
  const pct = top.changePct
  return [
    {
      title: 'Special programme attendance leader',
      detail: `${top.label}: ${top.last} attendance across ${top.byYear[Object.keys(top.byYear).sort().at(-1) ?? '']?.count ?? 0} programme(s) in the latest year (${pctText(pct)} vs first year).`,
      tone:
        top.trend === 'growing'
          ? 'positive'
          : top.trend === 'declining'
            ? 'warning'
            : 'neutral',
    },
  ]
}

function newcomerInsight(
  newcomers: ChurchGrowthReport['newcomers'],
  years: number[],
): GrowthInsight {
  const peakYear = years.reduce(
    (best, year) =>
      (newcomers.byYear[String(year)]?.total ?? 0) >
      (newcomers.byYear[String(best)]?.total ?? 0)
        ? year
        : best,
    years[0] ?? 0,
  )
  return {
    title: 'Newcomer growth',
    detail: `${newcomers.growth.first} → ${newcomers.growth.last} newcomers (${pctText(newcomers.growth.changePct)}; CAGR ${pctText(newcomers.growth.cagrPct)}). Peak year: ${peakYear}.`,
    tone:
      newcomers.growth.trend === 'growing'
        ? 'positive'
        : newcomers.growth.trend === 'declining'
          ? 'warning'
          : 'neutral',
  }
}

function blessingInsight(blessings: GrowthBlessings): GrowthInsight | null {
  const types = blessings.types.filter((row) => row.key !== 'total' && row.last > 0)
  const top = [...types].sort((a, b) => b.last - a.last)[0]
  if (!top) return null
  return {
    title: 'Leading blessing category',
    detail: `${top.label} was the largest blessing category in the latest year: ${top.last} (${top.sharePctLastYear ?? 0}% of all blessings), ${pctText(top.changePct)} vs the first year.`,
    tone:
      top.trend === 'growing'
        ? 'positive'
        : top.trend === 'declining'
          ? 'warning'
          : 'neutral',
  }
}

function branchInsight(branches: GrowthBranchRow[]): GrowthInsight | null {
  if (branches.length === 0) return null
  const fastest = [...branches]
    .filter((row) => row.attendance.first > 0 && row.attendance.last > 0)
    .sort(
      (a, b) => (b.attendance.changePct ?? -999) - (a.attendance.changePct ?? -999),
    )[0]
  if (!fastest) return null
  return {
    title: 'Fastest-growing branch',
    detail: `${fastest.branchName}${fastest.zoneName ? ` (${fastest.zoneName})` : ''}: ${fastest.attendance.first} → ${fastest.attendance.last} (${pctText(fastest.attendance.changePct)}).`,
    tone: 'positive',
  }
}

function buildInsights(report: {
  yearly: GrowthYearRow[]
  scorecard: GrowthScorecardRow[]
  services: GrowthServiceRow[]
  programmes: GrowthProgrammeRow[]
  branches: GrowthBranchRow[]
  blessings: GrowthBlessings
  newcomers: ChurchGrowthReport['newcomers']
  years: number[]
}): GrowthInsight[] {
  const blessing = blessingInsight(report.blessings)
  const branch = branchInsight(report.branches)
  return [
    ...attendanceInsights(report.yearly, report.scorecard),
    ...serviceInsights(report.services),
    programmeInsights(report.programmes)[0],
    newcomerInsight(report.newcomers, report.years),
    blessing,
    branch,
  ].filter((insight): insight is GrowthInsight => Boolean(insight))
}

function collectWarnings(reports: AnnualReport[]): string[] {
  const warnings = new Set<string>()
  for (const report of reports) {
    for (const warning of report.warnings ?? []) warnings.add(warning)
  }
  return [...warnings]
}

interface GrowthCacheEntry {
  expiresAt: number
  report: ChurchGrowthReport
}

const GROWTH_CACHE_TTL_MS = 5 * 60 * 1000
const GROWTH_CACHE_MAX = 80
const growthReportCache = new Map<string, GrowthCacheEntry>()

/** Clear cached growth analytics (called when branch targets change). */
export function clearChurchGrowthCache(): void {
  growthReportCache.clear()
}

function growthCacheKey(
  scope: PortalScope,
  years: number[],
  query: Record<string, unknown>,
): string {
  const queryKey = Object.keys(query)
    .sort()
    .map((key) => `${key}=${String(query[key] ?? '')}`)
    .join('&')
  return [
    scope.session?.user?.id ?? '',
    (scope.roles?.length ? scope.roles : [scope.role]).join(','),
    scope.isArea ? 'area' : 'scoped',
    scope.areaId ?? '',
    [...scope.zoneIds].sort().join(','),
    [...scope.branchIds].sort().join(','),
    scope.positionalOnly ? 'positional' : 'staff',
    years.join(','),
    queryKey,
  ].join('|')
}

async function attachReportTargets(
  event: H3Event,
  report: ChurchGrowthReport,
  years: number[],
): Promise<void> {
  const targets = await loadGrowthTargets(
    event,
    report.branches.map((branch) => branch.branchId),
    years,
  )
  report.targets = targets
  report.targetComparisons = []
  for (const branch of report.branches) branch.targetsByYear = {}
  for (const target of targets) {
    const branch = report.branches.find((row) => row.branchId === target.branchId)
    if (!branch) continue
    const actual = branch.byYear[String(target.year)]
    const comparison = buildTargetComparison(target, {
      attendance: actual?.attendance ?? 0,
      newcomers: actual?.newcomers ?? 0,
      blessings: actual?.blessings ?? 0,
      specialProgramAttendance: actual?.specialProgramAttendance ?? 0,
    })
    branch.targetsByYear[String(target.year)] = comparison
    report.targetComparisons.push(comparison)
  }
  report.targetComparisons.sort(
    (a, b) => b.year - a.year || a.branchName.localeCompare(b.branchName),
  )
}

function cacheGrowthReport(key: string, report: ChurchGrowthReport): void {
  growthReportCache.set(key, {
    expiresAt: Date.now() + GROWTH_CACHE_TTL_MS,
    report,
  })
  if (growthReportCache.size <= GROWTH_CACHE_MAX) return
  const oldest = [...growthReportCache.entries()].sort(
    (a, b) => a[1].expiresAt - b[1].expiresAt,
  )[0]
  if (oldest) growthReportCache.delete(oldest[0])
}

/** Full 2023–2026 growth analytics built from the annual report pipeline. */
export async function buildChurchGrowthReport(
  event: H3Event,
  scope: PortalScope,
  query: Record<string, unknown>,
): Promise<ChurchGrowthReport> {
  const years = parseYears(query)
  const cacheKey = growthCacheKey(scope, years, { ...query, years: years.join(',') })
  const cached = growthReportCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.report
  const reports = await Promise.all(
    years.map((year) =>
      buildAnnualReport(event, scope, { ...query, year: String(year), service: '' }),
    ),
  )
  const report = assembleGrowthReport(years, reports)
  await attachReportTargets(event, report, years)
  const canManageTargets = can(scope, 'growth_targets', 'update')
  report.capabilities = {
    canManageTargets,
    canSendDigest: canManageTargets,
  }
  cacheGrowthReport(cacheKey, report)
  return report
}

const EMPTY_REPORT_CAPABILITIES = {
  canManageTargets: false,
  canSendDigest: false,
}

function assembleGrowthReport(
  years: number[],
  reports: AnnualReport[],
): ChurchGrowthReport {
  const yearly = buildYearRows(years, reports)
  const scorecard = buildScorecard(yearly)
  const services = buildServices(reports, years, yearly.at(-1)?.attendance ?? 0)
  const programmes = buildProgrammes(reports, years)
  const branches = buildBranches(reports, years)
  const blessings = buildBlessings(reports, years)
  const newcomers = buildNewcomers(reports, years)
  const first = reports[0]
  return {
    years,
    scopeLabel: first?.filters.scopeLabel ?? 'All',
    filters: {
      area: first?.filters.area ?? null,
      zone: first?.filters.zone ?? null,
      branch: first?.filters.branch ?? null,
    },
    generatedAt: new Date().toISOString(),
    yearly,
    scorecard,
    services,
    programmes,
    programmeDetails: buildProgrammeDetails(reports, years),
    branches,
    quarters: buildQuarterRows(reports, years),
    months: buildMonthRows(reports, years),
    blessings,
    newcomers,
    bibleStudy: buildBibleStudy(reports, years),
    insights: buildInsights({
      yearly,
      scorecard,
      services,
      programmes,
      branches,
      blessings,
      newcomers,
      years,
    }),
    warnings: collectWarnings(reports),
    targets: [],
    targetComparisons: [],
    capabilities: EMPTY_REPORT_CAPABILITIES,
  }
}
