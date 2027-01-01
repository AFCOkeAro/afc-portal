import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { buildChurchGrowthReport } from '../../utils/church-growth'

/** GET /api/reports/church-growth — detailed 2023–2026 growth analytics. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'read')
  const query = getQuery(event) as Record<string, unknown>
  try {
    return { data: await buildChurchGrowthReport(event, scope, query) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'church_growth_report_store', '0303')
  }
})
