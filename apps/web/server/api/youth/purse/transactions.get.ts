import { directusFetch } from '../../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import { loadPurseEntities, purseAccountInScope } from '../../../utils/youth-purse'

/** GET /api/youth/purse/transactions?account=<uuid> — account statement + monthly summary. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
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
    const { entities, allowedBranchIds, allowedZoneIds, allowedAreaIds } =
      await loadPurseEntities(event, scope, token)
    const sets = { allowedBranchIds, allowedZoneIds, allowedAreaIds }
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/youth_purse_accounts/${accountId}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const account = accountRes.data
    if (!account || !purseAccountInScope(account, sets)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const txRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_purse_transactions',
      {
        accessToken: token,
        query: {
          filter: { account: { _eq: accountId } },
          fields: '*',
          sort: '-entry_date,-created_at',
          limit: -1,
        },
      },
    )
    interface TxEntry {
      id: string
      entry_date?: string | null
      entry_type?: string | null
      amount: number
      [key: string]: unknown
    }
    const entries: TxEntry[] = (txRes.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
      amount: Number(row.amount || 0),
    }))
    const byMonth = new Map<string, { month: string; inflow: number; outflow: number }>()
    for (const row of entries) {
      const month = String(row.entry_date ?? '').slice(0, 7)
      if (!month) continue
      const bucket = byMonth.get(month) ?? { month, inflow: 0, outflow: 0 }
      if (row.entry_type === 'outflow') bucket.outflow += Number(row.amount || 0)
      else bucket.inflow += Number(row.amount || 0)
      byMonth.set(month, bucket)
    }
    const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))
    let running = Number(account.opening_balance || 0)
    const summary = months.map((bucket) => {
      const opening = running
      const closing = opening + bucket.inflow - bucket.outflow
      running = closing
      return {
        month: bucket.month,
        opening,
        inflow: bucket.inflow,
        outflow: bucket.outflow,
        closing,
      }
    })
    summary.reverse()
    const scopeId =
      account.scope_level === 'branch'
        ? String(account.branch ?? '')
        : account.scope_level === 'zone'
          ? String(account.zone ?? '')
          : String(account.area ?? '')
    const scopeName =
      account.scope_level === 'branch'
        ? (entities.branches.find((b) => b.id === scopeId)?.name ?? 'Branch')
        : account.scope_level === 'zone'
          ? (entities.zones.find((z) => z.id === scopeId)?.name ?? 'Zone')
          : (entities.areas.find((a) => a.id === scopeId)?.name ?? 'Area')
    return {
      data: entries,
      meta: {
        account: {
          ...account,
          id: accountId,
          scope_name: scopeName,
          display_name: account.name ? String(account.name) : `${scopeName} Youth Purse`,
          opening_balance: Number(account.opening_balance || 0),
          balance: running,
        },
        summary,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0198')
  }
})
