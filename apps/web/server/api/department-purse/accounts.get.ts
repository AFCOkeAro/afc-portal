import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'
import { loadVisibleDepartments } from '../../utils/department-purse'

/** GET /api/department-purse/accounts — scoped Group & Department purses with balances. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')
  const token = await initiativeToken(event)
  try {
    const departments = await loadVisibleDepartments(event, scope, token, {
      moduleKey: 'purse',
    })
    const departmentMap = new Map(departments.map((row) => [row.id, row]))
    const accountsRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/department_purse_accounts',
      {
        accessToken: token,
        query: { fields: '*', sort: 'name', limit: -1 },
      },
    )
    const visibleAccounts = (accountsRes.data ?? []).filter((row) => {
      const department = departmentMap.get(String(row.department ?? ''))
      return Boolean(department && department.funds_enabled)
    })
    const accountIds = visibleAccounts.map((row) => String(row.id))
    const totals = new Map<string, { inflow: number; outflow: number }>()
    if (accountIds.length > 0) {
      const txRes = await directusFetch<{
        data: Array<{ account: string; entry_type: string; amount: number | string }>
      }>(event, '/items/department_purse_transactions', {
        accessToken: token,
        query: {
          filter: { account: { _in: accountIds } },
          fields: 'account,entry_type,amount',
          limit: -1,
        },
      }).catch(() => ({ data: [] }))
      for (const tx of txRes.data ?? []) {
        const key = String(tx.account)
        const current = totals.get(key) ?? { inflow: 0, outflow: 0 }
        if (tx.entry_type === 'outflow') current.outflow += Number(tx.amount || 0)
        else current.inflow += Number(tx.amount || 0)
        totals.set(key, current)
      }
    }
    const data = visibleAccounts.map((row) => {
      const id = String(row.id)
      const departmentId = String(row.department ?? '')
      const department = departmentMap.get(departmentId)
      const total = totals.get(id) ?? { inflow: 0, outflow: 0 }
      const opening = Number(row.opening_balance || 0)
      const departmentName = department?.name ?? 'Group / Department'
      return {
        ...row,
        id,
        department: departmentId,
        department_name: departmentName,
        department_type: department?.department_type ?? 'other',
        scope_label: department?.department_type === 'group' ? 'Group' : 'Department',
        display_name: row.name ? String(row.name) : `${departmentName} Purse`,
        opening_balance: opening,
        inflow_total: total.inflow,
        outflow_total: total.outflow,
        balance: opening + total.inflow - total.outflow,
      }
    })
    return {
      data,
      meta: { total: data.length, departments },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_purse', '0211')
  }
})
