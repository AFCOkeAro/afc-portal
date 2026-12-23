import { requireArea, requireSuperAdmin } from '../../../../../../utils/admin-guard'
import { isProtectedRole } from '../../../../../../utils/custom-grants'
import { directusFetch } from '../../../../../../utils/directus'
import { directusAdminToken } from '../../../../../../utils/directus-admin'
import { restoreRoleSnapshot } from '../../../../../../utils/role-snapshots'

/** POST /api/admin/roles/:id/snapshots/:snapshotId/restore — roll back role config. */
export default defineEventHandler(async (event) => {
  const adminToken = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const snapshotId = String(getRouterParam(event, 'snapshotId') ?? '')
  const role = await directusFetch<{ data: { name: string } | null }>(
    event,
    `/roles/${id}`,
    { accessToken: adminToken, query: { fields: 'name' } },
  ).catch(() => null)
  if (!role?.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Role not found',
      data: { code: 'not_found' },
    })
  }
  const scope = isProtectedRole(role.data.name)
    ? await requireSuperAdmin(event)
    : await requireArea(event)
  const data = await restoreRoleSnapshot(event, {
    adminToken,
    roleId: id,
    roleName: role.data.name,
    snapshotId,
    actorId: scope.session.user.id,
  })
  return { data }
})
