import { buildAvsQuarterlyReport } from '../../utils/avs-reports'
import { getPortalScope, throwStoreUnavailable } from '../../utils/portal'

/**
 * GET /api/reports/avs-quarterly?quarter=YYYY-Qn&branch=&zone=&area= —
 * computed AVS quarterly report metrics plus saved challenges/testimony.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const query = getQuery(event) as Record<string, unknown>
  try {
    return { data: await buildAvsQuarterlyReport(event, query, scope) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_store', '0051')
  }
})
