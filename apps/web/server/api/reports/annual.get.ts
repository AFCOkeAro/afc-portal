import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { buildAnnualReport } from '../../utils/annual-report'

/**
 * GET /api/reports/annual?year=YYYY&area=&zone=&branch=
 * Scoped annual ministry report payload: year summary, Q1-Q4, monthly and
 * weekly growth, programmes, projects, celebrations, funerals and MTD/QTD/YTD.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'read')
  const query = getQuery(event) as Record<string, unknown>
  try {
    return { data: await buildAnnualReport(event, scope, query) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'annual_report_store', '0303')
  }
})
