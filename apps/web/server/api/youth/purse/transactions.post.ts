import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import { loadPurseEntities, purseAccountInScope } from '../../../utils/youth-purse'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  id: z.string().uuid().optional(),
  account: z.string().uuid('Choose a purse account'),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entry_type: z.enum(['inflow', 'outflow']),
  category: z.string().trim().min(1).max(60).default('other'),
  description: optional(500),
  amount: z.coerce.number().positive('Amount must be more than zero').max(999999999),
  reference: optional(120),
  receipt_file: z
    .string()
    .uuid()
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  receipt_name: optional(255),
})

/** POST /api/youth/purse/transactions — add/update a Youth Purse inflow or outflow. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit Youth Purse entries',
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
    const sets = { allowedBranchIds, allowedZoneIds, allowedAreaIds }
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/youth_purse_accounts/${form.account}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    if (!accountRes.data || !purseAccountInScope(accountRes.data, sets)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const now = new Date().toISOString()
    const body = {
      account: form.account,
      entry_date: form.entry_date,
      entry_type: form.entry_type,
      category: form.category,
      description: form.description,
      amount: form.amount,
      reference: form.reference,
      receipt_file: form.receipt_file,
      receipt_name: form.receipt_name,
      updated_at: now,
    }
    if (form.id) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_purse_transactions/${form.id}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_purse_transactions',
      {
        method: 'POST',
        accessToken: token,
        body: { ...body, recorded_by: scope.session.user.id, created_at: now },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0198')
  }
})
