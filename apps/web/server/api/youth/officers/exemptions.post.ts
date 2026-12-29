import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { officerToken } from '../../../utils/youth-officers'

const schema = z.object({
  scope_level: z.enum(['area', 'zone', 'branch']),
  area: z.string().uuid().nullish(),
  zone: z.string().uuid().nullish(),
  branch: z.string().uuid().nullish(),
  reason: z.string().trim().min(2).max(500),
})

async function assertScopePlacement(
  event: Parameters<typeof getPortalScope>[0],
  scope: Awaited<ReturnType<typeof getPortalScope>>,
  token: string,
  level: 'area' | 'zone' | 'branch',
  id: string,
): Promise<void> {
  if (level === 'area') {
    if (!scope.isArea) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Only an area administrator can exempt an area',
        data: { code: 'area_exemption_forbidden' },
      })
    }
    if (scope.areaId && scope.areaId !== id) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That area is outside your scope',
        data: { code: 'area_out_of_scope' },
      })
    }
    return
  }
  if (level === 'zone') {
    if (scope.isArea) {
      const zone = await directusFetch<{ data: { area?: string | null } }>(
        event,
        `/items/zones/${id}`,
        { accessToken: token, query: { fields: 'area' } },
      ).catch(() => ({ data: { area: null as string | null } }))
      if (scope.areaId && zone.data?.area && String(zone.data.area) !== scope.areaId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That zone is outside your scope',
          data: { code: 'zone_out_of_scope' },
        })
      }
      return
    }
    const zones = new Set([...scope.zoneIds, ...(await scopeZoneIds(event, scope))])
    if (!zones.has(id)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
    return
  }
  if (scope.isArea) {
    const branch = await directusFetch<{ data: { area?: string | null } }>(
      event,
      `/items/branches/${id}`,
      { accessToken: token, query: { fields: 'area' } },
    ).catch(() => ({ data: { area: null as string | null } }))
    if (scope.areaId && branch.data?.area && String(branch.data.area) !== scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    return
  }
  if (!scope.branchIds.includes(id)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
}

/** POST /api/youth/officers/exemptions — mark an area/zone/branch exempt from officer coverage. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const entityId =
    form.scope_level === 'branch'
      ? form.branch
      : form.scope_level === 'zone'
        ? form.zone
        : form.area
  if (!entityId) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose the branch, zone or area to exempt',
      data: { code: 'validation_error', fields: { [form.scope_level]: 'Required' } },
    })
  }
  const token = await officerToken(event)
  try {
    await assertScopePlacement(event, scope, token, form.scope_level, entityId)
    const collection =
      form.scope_level === 'branch'
        ? 'branches'
        : form.scope_level === 'zone'
          ? 'zones'
          : 'areas'
    const entity = await directusFetch<{ data: { id: string } }>(
      event,
      `/items/${collection}/${entityId}`,
      { accessToken: token, query: { fields: 'id' } },
    ).catch(() => ({ data: { id: '' } }))
    if (!entity.data?.id) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That branch, zone or area was not found',
        data: { code: 'not_found' },
      })
    }
    const now = new Date().toISOString()
    const column = form.scope_level
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/youth_officer_exemptions',
      {
        accessToken: token,
        query: {
          filter: { scope_level: { _eq: form.scope_level }, [column]: { _eq: entityId } },
          fields: 'id',
          limit: 1,
        },
      },
    )
    if (existing.data[0]) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_officer_exemptions/${String(existing.data[0].id)}`,
        {
          method: 'PATCH',
          accessToken: token,
          body: { reason: form.reason, updated_at: now },
        },
      )
      return { data: updated.data }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_officer_exemptions',
      {
        method: 'POST',
        accessToken: token,
        body: {
          scope_level: form.scope_level,
          [column]: entityId,
          reason: form.reason,
          created_by: scope.session.user.id,
          created_at: now,
          updated_at: now,
        },
      },
    )
    return { data: created.data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_officer_exemption', '0195')
  }
})
