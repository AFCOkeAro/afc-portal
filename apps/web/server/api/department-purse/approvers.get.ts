import { directusFetch } from '../../utils/directus'
import {
  getPortalScope,
  requireCan,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
} from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'
import {
  ensureDepartmentFundsEnabled,
  getVisibleDepartment,
  loadDepartmentApprovers,
} from '../../utils/department-purse'

/** GET /api/department-purse/approvers?account=<uuid> — eligible leaders/assistants for a purse. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')
  const query = getQuery(event)
  const accountId = typeof query.account === 'string' ? query.account : ''
  if (!accountId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a purse account',
      data: { code: 'account_required' },
    })
  }
  const token = await initiativeToken(event)
  try {
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/department_purse_accounts/${accountId}`, {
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
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    requirePositionalDepartmentModule(scope, department.id, 'purse')
    ensureDepartmentFundsEnabled(department)
    return { data: await loadDepartmentApprovers(event, token, department) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_purse', '0211')
  }
})
