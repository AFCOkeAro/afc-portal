import { requireAccessViewer } from '../../utils/admin-guard'
import { directusAdminToken } from '../../utils/directus-admin'
import { loadRoleProfiles } from '../../utils/role-profiles'

/**
 * GET /api/admin/role-profiles — first church role-profile template set with
 * current holders from the owning registers (or custom role assignments).
 */
export default defineEventHandler(async (event) => {
  const scope = await requireAccessViewer(event)
  const adminToken = await directusAdminToken(event)
  return { data: await loadRoleProfiles(event, scope, adminToken) }
})
