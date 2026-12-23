import { requireArea, requireAccessViewer } from '../../../../utils/admin-guard'
import { isProtectedRole } from '../../../../utils/custom-grants'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { loadRoleSnapshots } from '../../../../utils/role-snapshots'

/** GET /api/admin/roles/:id/snapshots — role configuration snapshots. */
export default defineEventHandler(async (event) => {
  await requireAccessViewer(event)
  const adminToken = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')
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
  if (!isProtectedRole(role.data.name)) await requireArea(event)
  const data = await loadRoleSnapshots(event, adminToken, id)
  return { data }
})
