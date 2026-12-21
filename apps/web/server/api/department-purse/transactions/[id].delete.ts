import { directusFetch } from '../../../utils/directus'
import {
  can,
  getPortalScope,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import {
  ensureDepartmentFundsEnabled,
  getVisibleDepartment,
} from '../../../utils/department-purse'

/** DELETE /api/department-purse/transactions/:id — remove an entry in scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!can(scope, 'departments', 'create') && !can(scope, 'departments', 'update')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot delete Group & Department purse entries',
      data: { code: 'forbidden' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An entry id is required' })
  const token = await initiativeToken(event)
  try {
    const txRes = await directusFetch<{
      data: { id: string; account?: string | null } | null
    }>(event, `/items/department_purse_transactions/${id}`, {
      accessToken: token,
      query: { fields: 'id,account' },
    }).catch(() => ({ data: null }))
    if (!txRes.data?.account) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That entry was not found',
        data: { code: 'not_found' },
      })
    }
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/department_purse_accounts/${String(txRes.data.account)}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const department = accountRes.data
      ? await getVisibleDepartment(
          event,
          scope,
          token,
          String(accountRes.data.department ?? ''),
        )
      : null
    if (!accountRes.data || !department) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That entry was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    requirePositionalDepartmentModule(scope, department.id, 'purse')
    ensureDepartmentFundsEnabled(department)
    await directusFetch(event, `/items/department_purse_transactions/${id}`, {
      method: 'DELETE',
      accessToken: token,
    })
    return { data: { id, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_purse', '0211')
  }
})
