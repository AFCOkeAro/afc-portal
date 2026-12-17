import { directusFetch } from '../../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import { loadPurseEntities, purseAccountInScope } from '../../../utils/youth-purse'

/** GET /api/youth/purse/accounts — scoped Youth Purse accounts with balances. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const token = await initiativeToken(event)
  try {
    const { entities, allowedBranchIds, allowedZoneIds, allowedAreaIds } =
      await loadPurseEntities(event, scope, token)
    const sets = { allowedBranchIds, allowedZoneIds, allowedAreaIds }
    const accountsRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_purse_accounts',
      {
        accessToken: token,
        query: { fields: '*', sort: 'scope_level,name', limit: -1 },
      },
    )
    const visibleAccounts = (accountsRes.data ?? []).filter((row) =>
      purseAccountInScope(row, sets),
    )
    const accountIds = visibleAccounts.map((row) => String(row.id))
    const totals = new Map<string, { inflow: number; outflow: number }>()
    if (accountIds.length > 0) {
      const txRes = await directusFetch<{
        data: Array<{ account: string; entry_type: string; amount: number | string }>
      }>(event, '/items/youth_purse_transactions', {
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
    const branchName = new Map(entities.branches.map((b) => [b.id, b.name]))
    const zoneName = new Map(entities.zones.map((z) => [z.id, z.name]))
    const areaName = new Map(entities.areas.map((a) => [a.id, a.name]))
    const data = visibleAccounts.map((row) => {
      const id = String(row.id)
      const total = totals.get(id) ?? { inflow: 0, outflow: 0 }
      const opening = Number(row.opening_balance || 0)
      const scopeId =
        row.scope_level === 'branch'
          ? String(row.branch ?? '')
          : row.scope_level === 'zone'
            ? String(row.zone ?? '')
            : String(row.area ?? '')
      const scopeName =
        row.scope_level === 'branch'
          ? (branchName.get(scopeId) ?? 'Branch')
          : row.scope_level === 'zone'
            ? (zoneName.get(scopeId) ?? 'Zone')
            : (areaName.get(scopeId) ?? 'Area')
      return {
        ...row,
        id,
        scope_name: scopeName,
        display_name: row.name ? String(row.name) : `${scopeName} Youth Purse`,
        opening_balance: opening,
        inflow_total: total.inflow,
        outflow_total: total.outflow,
        balance: opening + total.inflow - total.outflow,
      }
    })
    return { data, meta: { total: data.length, entities } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0198')
  }
})
