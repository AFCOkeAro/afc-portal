import { getPortalScope, requireCan } from '../../utils/portal'
import { directusAdminToken } from '../../utils/directus-admin'
import { loadCustomPositionRoles } from '../../utils/position-modules'

/** GET /api/departments/role-options — global custom Department/Group roles from Admin → Role modules. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')
  const token = await directusAdminToken(event).catch(() => scope.token)
  const roles = await loadCustomPositionRoles(event, token)
  return { data: { department: roles.department, group: roles.group } }
})
