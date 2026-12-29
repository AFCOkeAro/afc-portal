import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { getPortalScope } from '../../utils/portal'

/**
 * GET /api/me/church-profile — resolve the signed-in account's church profile
 * target (branch, zone or area) for the "My church profile" menu entry.
 * Mirrors the Telegram profile-unit semantics: area staff see the area,
 * zone staff the zone, branch staff/members their branch (scope fail-closed
 * on the profile endpoint itself).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const user = scope.session.user
  let kind: 'area' | 'zone' | 'branch' | null = null
  let id: string | null = null
  if (scope.isArea) {
    if (scope.areaId) {
      kind = 'area'
      id = String(scope.areaId)
    } else {
      const token = await directusAdminToken(event).catch(() => '')
      if (token) {
        const branchId = user.branchId || scope.branchIds[0]
        if (branchId) {
          const branch = await directusFetch<{
            data: { area?: string | null } | null
          }>(event, `/items/branches/${branchId}`, {
            accessToken: token,
            query: { fields: 'area' },
          }).catch(() => ({ data: null }))
          if (branch.data?.area) {
            kind = 'area'
            id = String(branch.data.area)
          }
        }
        if (!kind) {
          const areas = await directusFetch<{ data: Array<{ id: string }> }>(
            event,
            '/items/areas',
            {
              accessToken: token,
              query: { fields: 'id', sort: 'name', limit: 1 },
            },
          ).catch(() => ({ data: [] as Array<{ id: string }> }))
          if (areas.data[0]) {
            kind = 'area'
            id = String(areas.data[0].id)
          }
        }
      }
    }
  }
  if (kind && id) {
    // resolved area above
  } else if (scope.zoneIds.length > 0) {
    kind = 'zone'
    id = String(user.zoneId || scope.zoneIds[0])
  } else if (scope.branchIds.length > 0) {
    kind = 'branch'
    id = String(user.branchId || scope.branchIds[0])
  }
  if (!kind || !id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'No branch, zone or area profile is linked to this account yet',
      data: { code: 'church_profile_target_missing' },
    })
  }
  const path =
    kind === 'area'
      ? `/areas/${id}`
      : kind === 'zone'
        ? `/zones/${id}`
        : `/branches/${id}`
  return { data: { kind, id, path } }
})
