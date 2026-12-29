import { buildAvsDashboard } from '../../utils/avs-reports'
import { getPortalScope, throwStoreUnavailable } from '../../utils/portal'

/**
 * GET /api/reports/avs-dashboard — per-branch comparison of secretaries
 * visiting schools who are Ministers / Teachers / AVS members against the
 * actual number of those members in the branch.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const query = getQuery(event) as Record<string, unknown>
  try {
    return { data: await buildAvsDashboard(event, scope, query) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_store', '0051')
  }
})
