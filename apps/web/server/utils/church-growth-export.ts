import type { XlsxSheet } from './xlsx'
import type { AnnualMetrics } from './annual-report'
import type {
  ChurchGrowthReport,
  GrowthBranchRow,
  GrowthProgrammeRow,
  GrowthScorecardRow,
  GrowthServiceRow,
} from './church-growth'

function n(value: number | null | undefined): string {
  if (value === null || value === undefined) return ''
  return String(Math.round(value * 100) / 100)
}

function metricCells(metrics: AnnualMetrics | undefined): string[] {
  if (!metrics) return ['', '', '', '']
  return [n(metrics.total), n(metrics.average), n(metrics.peak), n(metrics.frequency)]
}

function overviewSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = ['Metric', ...report.years.map(String)]
  const fields: Array<[string, (row: (typeof report.yearly)[number]) => number]> = [
    ['Total attendance', (row) => row.attendance],
    ['Attendance sessions', (row) => row.sessions],
    ['Average attendance per session', (row) => row.averageAttendance],
    ['Peak attendance', (row) => row.peakAttendance],
    ['Newcomers', (row) => row.newcomers],
    ['Total blessings', (row) => row.blessings],
    ['Special programmes held', (row) => row.specialPrograms],
    ['Special programme attendance', (row) => row.specialProgramAttendance],
    ['Special programme cost', (row) => row.specialProgramCost],
    ['Child dedications', (row) => row.childDedications],
    ['Bible Study attendance', (row) => row.bibleStudyAttendance],
    ['Conference attendance', (row) => row.conferenceAttendance],
    ['New births celebrated', (row) => row.newBirths],
    ['Weddings', (row) => row.weddings],
    ['Funerals', (row) => row.funerals],
  ]
  const rows = fields.map(([label, field]) => [
    label,
    ...report.yearly.map((row) => n(field(row))),
  ])
  return { name: 'Overview', header, rows }
}

function scorecardSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Metric',
    'Unit',
    ...report.years.map(String),
    'Change',
    'Change %',
    'CAGR %',
    'Trend',
    'Best year',
  ]
  const rows = report.scorecard.map((row: GrowthScorecardRow) => [
    row.label,
    row.unit,
    ...report.years.map((year) => n(row.byYear[String(year)] ?? 0)),
    n(row.change),
    n(row.changePct),
    n(row.cagrPct),
    row.trend,
    row.bestYear === null ? '' : String(row.bestYear),
  ])
  return { name: 'Growth scorecard', header, rows }
}

function serviceSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Service',
    ...report.years.flatMap((year) => [
      `${year} total`,
      `${year} average`,
      `${year} peak`,
      `${year} sessions`,
    ]),
    'Change',
    'Change %',
    'CAGR %',
    'Share latest %',
    'Trend',
  ]
  const rows = report.services.map((row: GrowthServiceRow) => [
    row.label,
    ...report.years.flatMap((year) => metricCells(row.byYear[String(year)])),
    n(row.change),
    n(row.changePct),
    n(row.cagrPct),
    n(row.sharePctLastYear),
    row.trend,
  ])
  return { name: 'Attendance by service', header, rows }
}

function quarterlySheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Year',
    'Quarter',
    'Attendance',
    'Newcomers',
    'Blessings',
    'Special programmes',
    'Special programme attendance',
    'Child dedications',
  ]
  const rows: string[][] = []
  for (const year of report.years) {
    for (const quarter of report.quarters[String(year)] ?? []) {
      rows.push([
        String(year),
        quarter.label,
        n(quarter.attendance),
        n(quarter.newcomers),
        n(quarter.blessings),
        n(quarter.specialPrograms),
        n(quarter.specialProgramAttendance),
        n(quarter.childDedications),
      ])
    }
  }
  return { name: 'Quarterly trend', header, rows }
}

function monthlySheet(report: ChurchGrowthReport): XlsxSheet {
  const header = ['Month', ...report.years.map(String), 'Average']
  const rows = report.months.map((month) => {
    const values = report.years.map((year) => month.byYear[String(year)]?.attendance ?? 0)
    const average =
      values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0
    return [month.label, ...values.map(n), n(average)]
  })
  return { name: 'Monthly seasonality', header, rows }
}

function branchSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Rank',
    'Branch',
    'Zone',
    ...report.years.map((year) => `${year} attendance`),
    'Attendance change',
    'Attendance %',
    'Attendance CAGR %',
    ...report.years.map((year) => `${year} newcomers`),
    'Newcomer %',
    ...report.years.map((year) => `${year} blessings`),
    'Blessing %',
  ]
  const rows = report.branches.map((branch: GrowthBranchRow) => [
    String(branch.rankLastYear),
    branch.branchName,
    branch.zoneName ?? '',
    ...report.years.map((year) => n(branch.byYear[String(year)]?.attendance ?? 0)),
    n(branch.attendance.change),
    n(branch.attendance.changePct),
    n(branch.attendance.cagrPct),
    ...report.years.map((year) => n(branch.byYear[String(year)]?.newcomers ?? 0)),
    n(branch.newcomers.changePct),
    ...report.years.map((year) => n(branch.byYear[String(year)]?.blessings ?? 0)),
    n(branch.blessings.changePct),
  ])
  return { name: 'Branch growth', header, rows }
}

function programmeSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Programme',
    ...report.years.map((year) => `${year} attendance`),
    ...report.years.map((year) => `${year} count`),
    ...report.years.map((year) => `${year} cost`),
    'Attendance change',
    'Attendance %',
    'CAGR %',
    'Cost per attendee latest',
  ]
  const rows = report.programmes.map((programme: GrowthProgrammeRow) => [
    programme.label,
    ...report.years.map((year) => n(programme.byYear[String(year)]?.attendance ?? 0)),
    ...report.years.map((year) => n(programme.byYear[String(year)]?.count ?? 0)),
    ...report.years.map((year) => n(programme.byYear[String(year)]?.cost ?? 0)),
    n(programme.change),
    n(programme.changePct),
    n(programme.cagrPct),
    n(programme.costPerAttendeeLast),
  ])
  return { name: 'Special programmes', header, rows }
}

function programmeDetailSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Year',
    'Date',
    'Branch',
    'Programme',
    'Type',
    'Attendance',
    'Cost',
    'Blessings',
    'Not held',
  ]
  const rows = report.programmeDetails.map((row) => [
    String(row.year),
    row.date,
    row.branchName,
    row.programme,
    row.label,
    n(row.attendance),
    n(row.cost),
    n(row.blessings),
    row.notHeld ? 'Yes' : 'No',
  ])
  return { name: 'Programme details', header, rows }
}

function blessingSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = ['Blessing', ...report.years.map(String), 'Change %']
  const rows = report.blessings.types.map((type) => [
    type.label,
    ...report.years.map((year) => n(type.byYear[String(year)] ?? 0)),
    n(type.changePct),
  ])
  for (const source of ['services', 'specialPrograms'] as const) {
    const label =
      source === 'services'
        ? 'All blessings — services'
        : 'All blessings — special programmes'
    rows.push([
      label,
      ...report.years.map((year) =>
        n(report.blessings.byYear[String(year)]?.[source].total ?? 0),
      ),
      '',
    ])
  }
  return { name: 'Blessings', header, rows }
}

function newcomerSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = ['Period', ...report.years.map(String)]
  const rows = ['Q1', 'Q2', 'Q3', 'Q4'].map((label, index) => [
    label,
    ...report.years.map((year) =>
      n(report.newcomers.byYear[String(year)]?.quarters[index] ?? 0),
    ),
  ])
  rows.push([
    'Total',
    ...report.years.map((year) => n(report.newcomers.byYear[String(year)]?.total ?? 0)),
  ])
  return { name: 'Newcomers', header, rows }
}

function bibleStudySheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Centre',
    'Branch',
    'Status',
    ...report.years.map((year) => `${year} total`),
    'Change',
    'Change %',
    'CAGR %',
  ]
  const rows = report.bibleStudy.centres.map((centre) => [
    centre.name,
    centre.branchName,
    centre.status ?? '',
    ...report.years.map((year) => n(centre.byYear[String(year)]?.total ?? 0)),
    n(centre.growth.change),
    n(centre.growth.changePct),
    n(centre.growth.cagrPct),
  ])
  rows.unshift([
    'All Bible Study centres',
    '',
    '',
    ...report.years.map((year) => n(report.bibleStudy.totals[String(year)]?.total ?? 0)),
    '',
    '',
    '',
  ])
  return { name: 'Bible Study centres', header, rows }
}

function targetSheet(report: ChurchGrowthReport): XlsxSheet {
  const header = [
    'Branch',
    'Zone',
    'Year',
    'Attendance target',
    'Attendance actual',
    'Attendance variance',
    'Attendance %',
    'Newcomers target',
    'Newcomers actual',
    'Newcomers variance',
    'Newcomers %',
    'Blessings target',
    'Blessings actual',
    'Blessings variance',
    'Blessings %',
    'Special programme target',
    'Special programme actual',
    'Special programme variance',
    'Special programme %',
    'Achievement %',
    'Status',
  ]
  const rows = report.targetComparisons.map((row) => [
    row.branchName,
    row.zoneName ?? '',
    String(row.year),
    n(row.attendance_target),
    n(row.attendance_actual),
    n(row.attendance_variance),
    n(row.attendance_pct),
    n(row.newcomers_target),
    n(row.newcomers_actual),
    n(row.newcomers_variance),
    n(row.newcomers_pct),
    n(row.blessings_target),
    n(row.blessings_actual),
    n(row.blessings_variance),
    n(row.blessings_pct),
    n(row.special_program_attendance_target),
    n(row.special_program_attendance_actual),
    n(row.special_program_attendance_variance),
    n(row.special_program_attendance_pct),
    n(row.achievement_pct),
    row.status,
  ])
  return { name: 'Growth targets', header, rows }
}

function insightSheet(report: ChurchGrowthReport): XlsxSheet {
  return {
    name: 'Insights',
    header: ['Insight', 'Detail', 'Tone'],
    rows: report.insights.map((insight) => [insight.title, insight.detail, insight.tone]),
  }
}

export function buildGrowthWorkbook(report: ChurchGrowthReport): XlsxSheet[] {
  return [
    overviewSheet(report),
    scorecardSheet(report),
    serviceSheet(report),
    quarterlySheet(report),
    monthlySheet(report),
    branchSheet(report),
    programmeSheet(report),
    programmeDetailSheet(report),
    blessingSheet(report),
    newcomerSheet(report),
    bibleStudySheet(report),
    targetSheet(report),
    insightSheet(report),
  ]
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function growthCsv(report: ChurchGrowthReport): string {
  const lines: string[] = []
  for (const sheet of buildGrowthWorkbook(report)) {
    lines.push(sheet.name ?? '')
    if (sheet.header) lines.push(sheet.header.map(csvCell).join(','))
    for (const row of sheet.rows ?? []) lines.push(row.map(csvCell).join(','))
    lines.push('')
  }
  return lines.join('\n')
}
