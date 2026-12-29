import { requireArea } from '../../utils/admin-guard'
import { directusAdminToken } from '../../utils/directus-admin'
import { loadPermissionAudit } from '../../utils/permission-exceptions'

/**
 * GET /api/admin/permission-audit — recent permission exception and preview
 * audit entries. Area/super admins only. Optional filters: target_user_id,
 * limit (capped at 200 by the loader).
 */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const adminToken = await directusAdminToken(event)
  const query = getQuery(event)
  const targetUserId =
    typeof query.target_user_id === 'string' && query.target_user_id.trim() !== ''
      ? query.target_user_id.trim()
      : undefined
  const parsedLimit = Number(query.limit)
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50
  const data = await loadPermissionAudit(event, {
    targetUserId,
    limit,
    token: adminToken,
  })
  return { data }
})
