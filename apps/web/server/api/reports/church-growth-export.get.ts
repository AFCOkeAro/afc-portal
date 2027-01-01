import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { buildChurchGrowthReport } from '../../utils/church-growth'
import { buildGrowthWorkbook, growthCsv } from '../../utils/church-growth-export'
import { buildXlsx } from '../../utils/xlsx'

/** GET /api/reports/church-growth-export?format=xlsx|csv — growth analytics download. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'read')
  const query = getQuery(event) as Record<string, unknown>
  const format = String(query.format ?? 'xlsx').toLowerCase()
  if (!['xlsx', 'csv'].includes(format)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose xlsx or csv format',
      data: { code: 'validation_error' },
    })
  }
  try {
    const report = await buildChurchGrowthReport(event, scope, query)
    const stamp = new Date().toISOString().slice(0, 10)
    const base = `afc-church-growth-${stamp}`
    if (format === 'xlsx') {
      const buffer = buildXlsx(buildGrowthWorkbook(report))
      setHeader(
        event,
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      )
      setHeader(event, 'Content-Disposition', `attachment; filename="${base}.xlsx"`)
      return buffer
    }
    setHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
    setHeader(event, 'Content-Disposition', `attachment; filename="${base}.csv"`)
    return growthCsv(report)
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'church_growth_report_store', '0303')
  }
})
