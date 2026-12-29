import { getPortalScope, requireCan } from '../../utils/portal'
import { directusAdminToken } from '../../utils/directus-admin'
import { loadPositionRoleCatalog } from '../../utils/position-modules'

/** GET /api/youth/officer-roles — built-in + custom Youth roles for the officers form. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'read')
  const token = await directusAdminToken(event).catch(() => scope.token)
  const catalog = await loadPositionRoleCatalog(event, token)
  return { data: { roles: catalog.youth } }
})
