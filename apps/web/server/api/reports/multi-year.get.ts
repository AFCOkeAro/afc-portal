import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { buildAnnualReport, type AnnualReport } from '../../utils/annual-report'

const DEFAULT_YEARS = [2023, 2024, 2025, 2026]
const SERVICE_ORDER = [
  'devotional_adults',
  'devotional_children',
  'elementary',
  'sunday_school',
  'prayer_room',
  'youth',
  'revival',
  'bible_study',
  'conference_centre',
]

interface MetricsView {
  frequency: number
  total: number
  average: number
  peak: number
  notHeld?: number
}
interface BlessingView {
  salvation: number
  sanctification: number
  baptismHolyGhost: number
  reanointing: number
  healing: number
  other: number
  total: number
}
interface ServiceView {
  key: string
  label: string
  byYear: Record<string, MetricsView>
}
interface ProgrammeView {
  program: string
  label: string
  byYear: Record<string, { count: number; attendance: number; cost: number }>
}
interface CentreView {
  id: string
  name: string
  branchName: string
  status: string | null
  byYear: Record<string, MetricsView>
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

function metricView(
  metrics: { frequency: number; total: number; average: number; peak: number },
  notHeld?: number,
): MetricsView {
  return {
    frequency: metrics.frequency,
    total: metrics.total,
    average: metrics.average,
    peak: metrics.peak,
    ...(notHeld !== undefined ? { notHeld } : {}),
  }
}

function serviceRank(service: ServiceView): number {
  const index = SERVICE_ORDER.indexOf(service.key)
  return index === -1 ? 999 : index
}

function sortServices(a: ServiceView, b: ServiceView): number {
  const rankDiff = serviceRank(a) - serviceRank(b)
  return rankDiff !== 0 ? rankDiff : a.label.localeCompare(b.label)
}

function collectServices(reports: AnnualReport[], years: number[]): ServiceView[] {
  const map = new Map<string, ServiceView>()
  reports.forEach((report, index) => {
    const yearKey = String(years[index])
    for (const row of report.services) {
      const entry = map.get(row.key) ?? { key: row.key, label: row.label, byYear: {} }
      entry.byYear[yearKey] = metricView(row.current, row.notHeld.current)
      map.set(row.key, entry)
    }
  })
  return [...map.values()].sort(sortServices)
}

function collectProgrammes(reports: AnnualReport[], years: number[]): ProgrammeView[] {
  const map = new Map<string, ProgrammeView>()
  reports.forEach((report, index) => {
    const yearKey = String(years[index])
    for (const row of report.programmes) {
      const entry = map.get(row.program) ?? {
        program: row.program,
        label: row.label,
        byYear: {},
      }
      entry.byYear[yearKey] = { ...row.current }
      map.set(row.program, entry)
    }
  })
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label))
}

function collectBlessings(
  reports: AnnualReport[],
  years: number[],
): Record<string, BlessingView> {
  const out: Record<string, BlessingView> = {}
  reports.forEach((report, index) => {
    const source = report.summary.current.blessings
    out[String(years[index])] = {
      salvation: source.salvation,
      sanctification: source.sanctification,
      baptismHolyGhost: source.baptismHolyGhost,
      reanointing: source.reanointing,
      healing: source.healing,
      other: source.other,
      total: source.total,
    }
  })
  return out
}

function collectNewcomers(
  reports: AnnualReport[],
  years: number[],
): Record<string, { total: number; quarters: number[] }> {
  const out: Record<string, { total: number; quarters: number[] }> = {}
  reports.forEach((report, index) => {
    out[String(years[index])] = {
      total: report.summary.current.newcomers,
      quarters: report.quarters.map((quarter) => quarter.current.newcomers),
    }
  })
  return out
}

function sumCentreMetrics(centres: AnnualReport['bibleStudyCentres']): MetricsView {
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
    average: frequency > 0 ? Math.round((total / frequency) * 10) / 10 : 0,
    peak,
  }
}

function collectCentres(reports: AnnualReport[], years: number[]): CentreView[] {
  const map = new Map<string, CentreView>()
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
      entry.byYear[yearKey] = metricView(centre.current)
      map.set(centre.id, entry)
    }
  })
  return [...map.values()].sort(
    (a, b) => a.branchName.localeCompare(b.branchName) || a.name.localeCompare(b.name),
  )
}

function buildBibleStudy(reports: AnnualReport[], years: number[]) {
  const totals: Record<string, MetricsView> = {}
  reports.forEach((report, index) => {
    totals[String(years[index])] = sumCentreMetrics(report.bibleStudyCentres)
  })
  return { totals, centres: collectCentres(reports, years) }
}

function collectWarnings(reports: AnnualReport[]): string[] {
  const warnings = new Set<string>()
  for (const report of reports) {
    for (const warning of report.warnings ?? []) warnings.add(warning)
  }
  return [...warnings]
}

/**
 * GET /api/reports/multi-year?years=2023,2024,2025,2026&area=&zone=&branch=
 * Side-by-side 2023–2026 comparison for attendance by service, special
 * programmes, newcomers, blessings by type and Bible Study centres. Reuses the
 * same scoped annual report pipeline so every figure matches the annual report.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'read')
  const query = getQuery(event) as Record<string, unknown>
  const years = parseYears(query)
  try {
    const reports = await Promise.all(
      years.map((year) =>
        buildAnnualReport(event, scope, { ...query, year: String(year), service: '' }),
      ),
    )
    const first = reports[0]
    return {
      data: {
        years,
        scopeLabel: first?.filters.scopeLabel ?? 'All',
        filters: {
          area: first?.filters.area ?? null,
          zone: first?.filters.zone ?? null,
          branch: first?.filters.branch ?? null,
        },
        services: collectServices(reports, years),
        programmes: collectProgrammes(reports, years),
        newcomers: collectNewcomers(reports, years),
        blessings: collectBlessings(reports, years),
        bibleStudy: buildBibleStudy(reports, years),
        warnings: collectWarnings(reports),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'multi_year_report_store', '0303')
  }
})
