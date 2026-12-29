import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import { loadPurseEntities } from '../../../utils/youth-purse'

const schema = z.object({
  scope_level: z.enum(['area', 'zone', 'branch']),
  area: z.string().uuid().nullish(),
  zone: z.string().uuid().nullish(),
  branch: z.string().uuid().nullish(),
  name: z
    .string()
    .trim()
    .max(160)
    .nullish()
    .transform((v) => (v ? v : null)),
  opening_balance: z.coerce.number().min(-999999999).max(999999999).default(0),
  currency: z.string().trim().min(3).max(8).default('NGN'),
  status: z.enum(['active', 'archived']).default('active'),
})

/** POST /api/youth/purse/accounts — create/update a Youth Purse account. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot manage Youth Purse accounts',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  try {
    const { allowedBranchIds, allowedZoneIds, allowedAreaIds } = await loadPurseEntities(
      event,
      scope,
      token,
    )
    const entityId =
      form.scope_level === 'branch'
        ? form.branch
        : form.scope_level === 'zone'
          ? form.zone
          : form.area
    if (!entityId) {
      throw createError({
        statusCode: 422,
        statusMessage: `Choose the ${form.scope_level}`,
        data: { code: 'validation_error', fields: { [form.scope_level]: 'Required' } },
      })
    }
    const allowed =
      form.scope_level === 'branch'
        ? allowedBranchIds.has(entityId)
        : form.scope_level === 'zone'
          ? allowedZoneIds.has(entityId)
          : allowedAreaIds.has(entityId)
    if (!allowed) {
      throw createError({
        statusCode: 403,
        statusMessage: `That ${form.scope_level} is outside your scope`,
        data: { code: `${form.scope_level}_out_of_scope` },
      })
    }
    const column = form.scope_level
    const now = new Date().toISOString()
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/youth_purse_accounts',
      {
        accessToken: token,
        query: {
          filter: { scope_level: { _eq: form.scope_level }, [column]: { _eq: entityId } },
          fields: 'id',
          limit: 1,
        },
      },
    )
    const body = {
      scope_level: form.scope_level,
      [column]: entityId,
      name: form.name,
      opening_balance: form.opening_balance,
      currency: form.currency.toUpperCase(),
      status: form.status,
      updated_at: now,
    }
    if (existing.data[0]) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_purse_accounts/${String(existing.data[0].id)}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_purse_accounts',
      {
        method: 'POST',
        accessToken: token,
        body: {
          ...body,
          created_by: scope.session.user.id,
          created_at: now,
        },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0198')
  }
})
