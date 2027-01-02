import { ATTENDANCE_COST_BREAKDOWN_KEYS } from '@afc/shared'
import { csvResponse } from '../../utils/portal'
import { buildProgrammeReport } from '../../utils/programme-report'

/** GET /api/reports/programmes.csv — programme report CSV (same filters/scope). */
export default defineEventHandler(async (event) => {
  const report = await buildProgrammeReport(event, getQuery(event), { all: true })
  const rows: string[][] = [
    [
      'date',
      'branch',
      'zone',
      'programme',
      'title',
      'primary_person',
      'secondary_person',
      'linked_household',
      'feedback_template',
      'services',
      'total',
      'male',
      'female',
      'children',
      'newcomers',
      'blessings',
      'total_cost',
      ...ATTENDANCE_COST_BREAKDOWN_KEYS,
    ],
    ...report.rows.map((row) => [
      row.service_date,
      row.branch_name ?? '',
      row.zone_name ?? '',
      row.programme_label,
      row.title ?? '',
      row.primary_person_name ?? row.primary_name ?? '',
      row.secondary_person_name ?? row.secondary_name ?? '',
      row.linked_household_name ?? '',
      row.feedback_template_name ?? '',
      String(row.services_count),
      String(row.total_attendance),
      String(row.male),
      String(row.female),
      String(row.children),
      String(row.newcomers),
      String(row.blessings_total),
      String(row.total_cost),
      ...ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) =>
        String(row.cost_breakdown[key] ?? 0),
      ),
    ]),
  ]
  return csvResponse(
    event,
    `programme-report-${report.filters.date_from}-to-${report.filters.date_to}.csv`,
    rows,
  )
})
