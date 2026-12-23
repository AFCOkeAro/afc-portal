import { csvResponse } from '../../utils/portal'
import { buildProgrammeReport } from '../../utils/programme-report'

/** GET /api/reports/programmes.csv — programme report CSV (same filters/scope). */
export default defineEventHandler(async (event) => {
  const report = await buildProgrammeReport(event, getQuery(event), { all: true })
  const rows: string[][] = [
    [
      'date',
      'branch',
      'programme',
      'title',
      'services',
      'total',
      'male',
      'female',
      'children',
      'newcomers',
      'blessings',
    ],
    ...report.rows.map((row) => [
      row.service_date,
      row.branch_name ?? '',
      row.programme_label,
      row.title ?? '',
      String(row.services_count),
      String(row.total_attendance),
      String(row.male),
      String(row.female),
      String(row.children),
      String(row.newcomers),
      String(row.blessings_total),
    ]),
  ]
  return csvResponse(
    event,
    `programme-report-${report.filters.date_from}-to-${report.filters.date_to}.csv`,
    rows,
  )
})
