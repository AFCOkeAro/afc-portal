import { directusFetch } from '../../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  scopeZoneIds,
  throwStoreUnavailable,
} from '../../../../utils/portal'
import { officerToken } from '../../../../utils/youth-officers'

/** DELETE /api/youth/officers/exemptions/:id — remove a coverage exemption. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An exemption id is required' })
  const token = await officerToken(event)
  try {
    const row = await directusFetch<{
      data: {
        id: string
        scope_level: string
        area?: string | null
        zone?: string | null
        branch?: string | null
      }
    }>(event, `/items/youth_officer_exemptions/${id}`, {
      accessToken: token,
      query: { fields: 'id,scope_level,area,zone,branch' },
    }).catch(() => ({ data: null }))
    if (!row.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That exemption was not found',
        data: { code: 'not_found' },
      })
    }
    const exemption = row.data
    if (exemption.scope_level === 'branch') {
      if (!scope.isArea && !scope.branchIds.includes(String(exemption.branch ?? ''))) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your scope',
          data: { code: 'branch_out_of_scope' },
        })
      }
    } else if (exemption.scope_level === 'zone') {
      if (!scope.isArea) {
        const zones = new Set([...scope.zoneIds, ...(await scopeZoneIds(event, scope))])
        if (!zones.has(String(exemption.zone ?? ''))) {
          throw createError({
            statusCode: 403,
            statusMessage: 'That zone is outside your scope',
            data: { code: 'zone_out_of_scope' },
          })
        }
      }
    } else if (!scope.isArea) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Only an area administrator can remove an area exemption',
        data: { code: 'area_exemption_forbidden' },
      })
    }
    await directusFetch(event, `/items/youth_officer_exemptions/${id}`, {
      method: 'DELETE',
      accessToken: token,
    })
    return { data: { id, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_officer_exemption', '0195')
  }
})
