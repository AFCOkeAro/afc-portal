import { saveAvsQuarterlyNarrative } from '../../utils/avs-reports'
import { getPortalScope, throwStoreUnavailable } from '../../utils/portal'

/**
 * POST /api/reports/avs-quarterly — save challenges and victory
 * experience/testimony for a quarter and branch/area scope.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  try {
    return { data: await saveAvsQuarterlyNarrative(event, scope, body) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'avs_report_store', '0271')
  }
})
