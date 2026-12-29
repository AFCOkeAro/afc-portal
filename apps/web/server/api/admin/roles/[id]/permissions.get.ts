import { requireAccessViewer } from '../../../../utils/admin-guard'
import { readRolePermissionState } from '../../../../utils/role-config'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'

/**
 * GET /api/admin/roles/:id/permissions — the effective grant set behind one
 * role (AFC-669, extended AFC-836).
 *
 * Merges three layers so the matrix UI can show checks and dashes for every
 * role, built-in or custom: the code matrix (built-ins), stored Directus
 * rows (customs, plus anything an admin added), and super-admin overrides
 * (revoke wins). Each row names its sources so the UI picks the right
 * write path (add vs revoke vs un-revoke).
 */
export default defineEventHandler(async (event) => {
  await requireAccessViewer(event)
  const adminToken = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')

  const role = await directusFetch<{ data: { name: string } | null }>(
    event,
    `/roles/${id}`,
    {
      accessToken: adminToken,
      query: { fields: 'name' },
    },
  ).catch(() => null)
  const directusName = typeof role?.data?.name === 'string' ? role.data.name : ''

  const state = await readRolePermissionState(event, adminToken, id, directusName)
  return { data: state.permissions, sections: state.sections }
})
