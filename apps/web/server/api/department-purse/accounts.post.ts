import { z } from 'zod'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'
import {
  ensureDepartmentFundsEnabled,
  getVisibleDepartment,
} from '../../utils/department-purse'

const schema = z.object({
  department: z.string().uuid('Choose a group or department'),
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

/** POST /api/department-purse/accounts — create/update a Group or Department purse. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!can(scope, 'departments', 'create') && !can(scope, 'departments', 'update')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot manage Group & Department purse accounts',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  requirePositionalDepartmentModule(scope, form.department, 'purse')
  const token = await initiativeToken(event)
  try {
    const department = await getVisibleDepartment(event, scope, token, form.department)
    if (!department) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That group or department was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    ensureDepartmentFundsEnabled(department)
    const now = new Date().toISOString()
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/department_purse_accounts',
      {
        accessToken: token,
        query: {
          filter: { department: { _eq: form.department } },
          fields: 'id',
          limit: 1,
        },
      },
    )
    const body = {
      department: form.department,
      name: form.name,
      opening_balance: form.opening_balance,
      currency: form.currency.toUpperCase(),
      status: form.status,
      updated_at: now,
    }
    if (existing.data[0]) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/department_purse_accounts/${String(existing.data[0].id)}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/department_purse_accounts',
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
    throwStoreUnavailable(error, 'department_purse', '0211')
  }
})
