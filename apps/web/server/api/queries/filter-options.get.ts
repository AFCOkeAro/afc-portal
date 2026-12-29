import { getPortalScope } from '../../utils/portal'
import { dashboardFilterMetadata } from '../../utils/query-builder'

/**
 * GET /api/queries/filter-options — universal dashboard filter definitions
 * with their scoped option lists (branch names, zone names, static enums).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  return { data: await dashboardFilterMetadata(event, scope) }
})
