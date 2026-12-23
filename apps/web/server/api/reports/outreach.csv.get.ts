import { csvResponse } from '../../utils/portal'
import { buildOutreachReport } from '../../utils/outreach-reports'

/** GET /api/reports/outreach.csv — Outreach & AVS report CSV (same scope/filters). */
export default defineEventHandler(async (event) => {
  const report = await buildOutreachReport(event, getQuery(event))
  const rows: string[][] = [
    [
      'name',
      'category',
      'branch',
      'zone',
      'ownership',
      'address',
      'contact_name',
      'contact_phone',
      'visiting_days',
      'secretary_count',
      'secretary_names',
      'notes',
    ],
    ...report.rows.map((row) => [
      row.name,
      row.category_label,
      row.branch_name ?? '',
      row.zone_name ?? '',
      row.ownership,
      row.address ?? '',
      row.contact_name ?? '',
      row.contact_phone ?? '',
      row.visiting_days ?? '',
      String(row.secretary_count),
      row.secretary_names.join('; '),
      row.notes ?? '',
    ]),
  ]
  return csvResponse(event, 'outreach-avs-report.csv', rows)
})
