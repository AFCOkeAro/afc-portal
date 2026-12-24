import { z } from 'zod'
import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { financeVisibleZoneIds } from '../../../utils/finance-real'
import { loadMonthlySummaries } from '../../../utils/finance-summary'

const querySchema = z.object({
  scope_type: z.enum(['branch', 'zone', 'area']).optional(),
  scope_id: z.string().optional(),
})

interface BranchRow {
  id: string
  name: string
  zone?: string | null
  area?: string | null
}
interface ZoneRow {
  id: string
  name: string
  area?: string | null
}
interface AreaRow {
  id: string
  name: string
}
interface AccountRow {
  id: string
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  bank_name: string
  account_name: string
  account_number?: string | null
  opening_balance?: number | string | null
  sort_order?: number | null
  active?: boolean
}

/** GET /api/finance/bank-accounts/overview — all visible accounts + current balances. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branch_financial_records', 'read')
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a valid branch, zone or area filter',
      data: { code: 'validation_error' },
    })
  }
  const rawType = parsed.data.scope_type
  const rawId =
    parsed.data.scope_id && parsed.data.scope_id !== 'all'
      ? parsed.data.scope_id
      : undefined
  const [branchesRes, zonesRes, areasRes, accountsRes, allowedZones] =
    await Promise.all([
      listItems<BranchRow>(event, scope, 'branches', {
        fields: ['id', 'name', 'zone', 'area'],
        sort: 'name',
        limit: -1,
      }),
      listItems<ZoneRow>(event, scope, 'zones', {
        fields: ['id', 'name', 'area'],
        sort: 'name',
        limit: -1,
      }).catch(() => ({ data: [] as ZoneRow[] })),
      listItems<AreaRow>(event, scope, 'areas', {
        fields: ['id', 'name'],
        sort: 'name',
        limit: -1,
      }).catch(() => ({ data: [] as AreaRow[] })),
      listItems<AccountRow>(event, scope, 'finance_bank_accounts', {
        fields: [
          'id',
          'scope_type',
          'scope_id',
          'bank_name',
          'account_name',
          'account_number',
          'opening_balance',
          'sort_order',
          'active',
        ],
        filter: { active: { _eq: true } },
        sort: 'sort_order,bank_name',
        limit: -1,
      }),
      financeVisibleZoneIds(event, scope),
    ])

  const visibleBranches = branchesRes.data.filter(
    (branch) => scope.isArea || scope.branchIds.includes(branch.id),
  )
  const branchIds = new Set(visibleBranches.map((branch) => branch.id))
  const allowedZoneSet = new Set(allowedZones)
  const visibleZones = zonesRes.data.filter(
    (zone) =>
      allowedZoneSet.has(zone.id) ||
      visibleBranches.some((branch) => branch.zone === zone.id),
  )
  const zoneIds = new Set(visibleZones.map((zone) => zone.id))
  const visibleAreas = areasRes.data.filter(
    (area) =>
      scope.isArea &&
      (scope.roles.includes('super_admin') || !scope.areaId || area.id === scope.areaId),
  )
  const areaIds = new Set(visibleAreas.map((area) => area.id))

  if (rawType && rawId) {
    if (rawType === 'branch' && !branchIds.has(rawId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    if (rawType === 'zone' && !zoneIds.has(rawId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
    if (rawType === 'area' && !areaIds.has(rawId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That area is outside your scope',
        data: { code: 'area_out_of_scope' },
      })
    }
  }

  const allowedAccounts = accountsRes.data.filter((account) => {
    if (account.scope_type === 'branch') return branchIds.has(account.scope_id)
    if (account.scope_type === 'zone') return zoneIds.has(account.scope_id)
    return areaIds.has(account.scope_id)
  })

  const openingByScope = new Map<string, number>()
  for (const account of allowedAccounts) {
    const key = `${account.scope_type}|${account.scope_id}`
    openingByScope.set(
      key,
      Number(openingByScope.get(key) ?? 0) + Number(account.opening_balance ?? 0),
    )
  }

  let branchSummaries: Awaited<ReturnType<typeof loadMonthlySummaries>>['summaries'] = []
  if (visibleBranches.length > 0) {
    const result = await loadMonthlySummaries(event, scope, {
      months: [],
      scopeType: 'branch',
      latestOnly: true,
    }).catch(() => null)
    branchSummaries = result?.summaries ?? []
  }
  const branchBalances = new Map<string, number>()
  for (const branch of visibleBranches) {
    branchBalances.set(
      branch.id,
      Number(openingByScope.get(`branch|${branch.id}`) ?? 0),
    )
  }
  for (const summary of branchSummaries) {
    if (summary.scope_type !== 'branch') continue
    branchBalances.set(summary.scope_id, Number(summary.totals.closing_bank ?? 0))
  }

  const zoneBalances = new Map<string, number>()
  for (const zone of visibleZones) {
    const zoneBranches = visibleBranches.filter((branch) => branch.zone === zone.id)
    const branchTotal = zoneBranches.reduce(
      (total, branch) => total + Number(branchBalances.get(branch.id) ?? 0),
      0,
    )
    zoneBalances.set(
      zone.id,
      Math.round(
        (branchTotal + Number(openingByScope.get(`zone|${zone.id}`) ?? 0)) * 100,
      ) / 100,
    )
  }

  const areaBalances = new Map<string, number>()
  if (scope.isArea) {
    const involvedAreaIds = [...areaIds]
    for (const areaId of involvedAreaIds) {
      const areaBranches = visibleBranches.filter((branch) => branch.area === areaId)
      let branchTotal = areaBranches.reduce(
        (total, branch) => total + Number(branchBalances.get(branch.id) ?? 0),
        0,
      )
      const areaResult = await loadMonthlySummaries(event, scope, {
        months: [],
        scopeType: 'area',
        scopeId: areaId,
        latestOnly: true,
      }).catch(() => null)
      const areaSummary = (areaResult?.summaries ?? []).find(
        (row) => row.is_consolidated && row.scope_type === 'area',
      )
      const areaClosing = Number(areaSummary?.totals.closing_bank ?? 0)
      const zoneOpening = visibleZones
        .filter((zone) => zone.area === areaId)
        .reduce(
          (total, zone) => total + Number(openingByScope.get(`zone|${zone.id}`) ?? 0),
          0,
        )
      branchTotal =
        Math.round((branchTotal + areaClosing + zoneOpening) * 100) / 100
      areaBalances.set(areaId, branchTotal)
    }
  }

  const scopeNameFor = (type: 'branch' | 'zone' | 'area', id: string) => {
    if (type === 'branch')
      return visibleBranches.find((branch) => branch.id === id)?.name ?? 'Branch'
    if (type === 'zone')
      return visibleZones.find((zone) => zone.id === id)?.name ?? 'Zone'
    return visibleAreas.find((area) => area.id === id)?.name ?? 'Area'
  }
  const scopeBalanceFor = (type: 'branch' | 'zone' | 'area', id: string) => {
    if (type === 'branch') return branchBalances.get(id) ?? 0
    if (type === 'zone') return zoneBalances.get(id) ?? 0
    return areaBalances.get(id) ?? Number(openingByScope.get(`area|${id}`) ?? 0)
  }

  const filteredAccounts = allowedAccounts.filter((account) => {
    if (!rawType || !rawId) return true
    if (rawType === 'branch') {
      return account.scope_type === 'branch' && account.scope_id === rawId
    }
    if (rawType === 'zone') {
      if (account.scope_type === 'zone') return account.scope_id === rawId
      if (account.scope_type === 'branch') {
        return visibleBranches.some(
          (branch) => branch.id === account.scope_id && branch.zone === rawId,
        )
      }
      return false
    }
    if (account.scope_type === 'area') return account.scope_id === rawId
    if (account.scope_type === 'zone') {
      return visibleZones.some(
        (zone) => zone.id === account.scope_id && zone.area === rawId,
      )
    }
    return visibleBranches.some(
      (branch) => branch.id === account.scope_id && branch.area === rawId,
    )
  })

  const accounts = filteredAccounts.map((account) => ({
    id: String(account.id),
    scope_type: account.scope_type,
    scope_id: account.scope_id,
    scope_name: scopeNameFor(account.scope_type, account.scope_id),
    bank_name: String(account.bank_name ?? ''),
    account_name: String(account.account_name ?? ''),
    account_number: account.account_number ? String(account.account_number) : null,
    opening_balance: Number(account.opening_balance ?? 0),
    current_balance: scopeBalanceFor(account.scope_type, account.scope_id),
  }))

  const balanceKeys = new Map<string, { scope_type: 'branch' | 'zone' | 'area'; scope_id: string }>()
  for (const account of filteredAccounts) {
    balanceKeys.set(`${account.scope_type}|${account.scope_id}`, {
      scope_type: account.scope_type,
      scope_id: account.scope_id,
    })
  }
  const balances = [...balanceKeys.values()].map((entry) => {
    const matching = filteredAccounts.filter(
      (account) =>
        account.scope_type === entry.scope_type && account.scope_id === entry.scope_id,
    )
    return {
      scope_type: entry.scope_type,
      scope_id: entry.scope_id,
      scope_name: scopeNameFor(entry.scope_type, entry.scope_id),
      account_count: matching.length,
      opening_balance_total:
        Math.round(
          matching.reduce(
            (total, account) => total + Number(account.opening_balance ?? 0),
            0,
          ) * 100,
        ) / 100,
      current_balance: scopeBalanceFor(entry.scope_type, entry.scope_id),
    }
  })

  let totalCurrentBalance: number
  if (rawType === 'branch' && rawId) totalCurrentBalance = scopeBalanceFor('branch', rawId)
  else if (rawType === 'zone' && rawId) totalCurrentBalance = scopeBalanceFor('zone', rawId)
  else if (rawType === 'area' && rawId) totalCurrentBalance = scopeBalanceFor('area', rawId)
  else if (scope.isArea) {
    const targetAreas =
      scope.areaId && areaIds.has(scope.areaId)
        ? [scope.areaId]
        : visibleAreas.map((area) => area.id)
    totalCurrentBalance = targetAreas.reduce(
      (total, areaId) => total + Number(areaBalances.get(areaId) ?? 0),
      0,
    )
  } else if (visibleZones.length > 0 && scope.zoneIds.length > 0) {
    totalCurrentBalance = visibleZones
      .filter((zone) => scope.zoneIds.includes(zone.id))
      .reduce((total, zone) => total + Number(zoneBalances.get(zone.id) ?? 0), 0)
  } else {
    totalCurrentBalance = visibleBranches.reduce(
      (total, branch) => total + Number(branchBalances.get(branch.id) ?? 0),
      0,
    )
  }

  return {
    data: {
      accounts,
      balances,
      total_opening_balance:
        Math.round(
          accounts.reduce(
            (total, account) => total + Number(account.opening_balance ?? 0),
            0,
          ) * 100,
        ) / 100,
      total_current_balance: Math.round(totalCurrentBalance * 100) / 100,
    },
  }
})
