import { getPortalScope } from '../../utils/portal'
import { querySourceMetadata } from '../../utils/query-builder'

/** GET /api/queries/sources — builder catalog (whitelisted registers). */
export default defineEventHandler(async (event) => {
  await getPortalScope(event)
  return { data: querySourceMetadata() }
})
