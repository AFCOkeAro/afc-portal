import {
  getPortalScope,
  listItems,
  requireCan,
  scopeZoneIds,
} from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  financeAmountsVisible,
  loadActiveFinanceAccounts,
  mergeFinanceFilters,
  moneyNumber,
  parseFiscalYear,
  parseQuartersQuery,
  roundMoney,
} from '../../../utils/finance-real'
import { financeQuarterSetMonths } from '@afc/shared'

interface BudgetRow extends Record<string, unknown> {
  id: string
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  fiscal_year: number
  status: string
  notes: string | null
}

interface BranchMeta {
  id: string
  name: string
  zone: string | null
  area: string | null
}

/**
 * GET /api/finance/budgets — branch budgets with quarter-based actual and
 * variance review. Zone and area requests return a rolled-up view summing the
 * branch budgets and branch actuals under them; only branch budget rows exist.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const year = parseFiscalYear(query.year)
  const quarters = parseQuartersQuery(event)
  const monthNumbers = financeQuarterSetMonths(quarters)
  const selectedDates = new Set(
    monthNumbers.map((month) => `${year}-${String(month).padStart(2, '0')}-01`),
  )
  const visibleZones = await scopeZoneIds(event, scope)
  const amountsVisible = financeAmountsVisible(scope)

  const requestedType =
    query.scope_type === 'branch' ||
    query.scope_type === 'zone' ||
    query.scope_type === 'area'
      ? (query.scope_type as 'branch' | 'zone' | 'area')
      : undefined
  const requestedScopeId =
    typeof query.scope_id === 'string' && query.scope_id.length > 0
      ? query.scope_id
      : undefined
  // Zone is the consolidated sum of its branch budgets; area owns its own
  // budget rows using area chart accounts.
  const aggregateTarget =
    requestedType === 'zone' && requestedScopeId
      ? { type: 'zone' as const, id: requestedScopeId }
      : null
  if (requestedType && requestedScopeId) {
    assertBudgetScopeTarget(scope, requestedType, requestedScopeId, visibleZones)
  }

  const accounts = await loadActiveFinanceAccounts(event, scope)
  const branchesRes = await listItems<BranchMeta>(event, scope, 'branches', {
    fields: ['id', 'name', 'zone', 'area'],
    limit: -1,
  }).catch(() => ({ data: [] as BranchMeta[] }))
  const branchById = new Map(branchesRes.data.map((row) => [String(row.id), row]))
  const zonesRes = await listItems<{ id: string; name: string }>(event, scope, 'zones', {
    fields: ['id', 'name'],
    limit: -1,
  }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const zoneById = new Map(zonesRes.data.map((row) => [String(row.id), row.name]))
  const areasRes = await listItems<{ id: string; name: string }>(event, scope, 'areas', {
    fields: ['id', 'name'],
    limit: -1,
  }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const areaById = new Map(areasRes.data.map((row) => [String(row.id), row.name]))

  const aggregateBranchIds = aggregateTarget
    ? branchesRes.data
        .filter((branch) => branch.zone === aggregateTarget.id)
        .map((branch) => branch.id)
    : []

  let budgets: BudgetRow[] = []
  if (aggregateTarget) {
    if (aggregateBranchIds.length > 0) {
      const result = await listItems<BudgetRow>(event, scope, 'finance_budgets', {
        filter: {
          _and: [
            { fiscal_year: { _eq: year } },
            { scope_type: { _eq: 'branch' } },
            { scope_id: { _in: aggregateBranchIds } },
          ],
        },
        fields: ['*'],
        sort: 'created_at',
        limit: -1,
      })
      budgets = result.data
    }
  } else {
    const budgetResult = await listItems<BudgetRow>(event, scope, 'finance_budgets', {
      filter: mergeFinanceFilters(
        { fiscal_year: { _eq: year } },
        requestedType && requestedScopeId
          ? { scope_type: { _eq: requestedType }, scope_id: { _eq: requestedScopeId } }
          : undefined,
      ),
      fields: ['*'],
      sort: 'created_at',
      limit: -1,
    })
    budgets = budgetResult.data.filter((budget) => {
      if (scope.isArea) return true
      if (budget.scope_type === 'branch')
        return scope.branchIds.includes(String(budget.scope_id))
      if (budget.scope_type === 'zone')
        return visibleZones.includes(String(budget.scope_id))
      return false
    })
  }

  const budgetIds = budgets.map((budget) => String(budget.id))
  const linesResult = budgetIds.length
    ? await listItems<Record<string, unknown>>(event, scope, 'finance_budget_lines', {
        filter: { budget: { _in: budgetIds } },
        fields: ['id', 'budget', 'account', 'amount', 'monthly_phasing'],
        sort: 'id',
        limit: -1,
      })
    : { data: [] as Array<Record<string, unknown>> }
  const linesByBudget = new Map<string, Array<Record<string, unknown>>>()
  for (const line of linesResult.data) {
    const key = String(line.budget)
    const list = linesByBudget.get(key) ?? []
    list.push(line)
    linesByBudget.set(key, list)
  }

  // Actuals come from the automatic monthly records (weekly Tithes, other
  // inflows and expenses) rather than the retired manual statement entry.
  const selectedMonths = [...selectedDates]
  const tithesAccount = accounts.find(
    (account) =>
      account.section === 'income' &&
      (account.scope_level === 'branch' || account.scope_level === 'both') &&
      String(account.name ?? '')
        .toLowerCase()
        .includes('tithes & offering'),
  )
  const [weeklyActualRes, inflowActualRes, expenseActualRes] = await Promise.all([
    listItems<Record<string, unknown>>(event, scope, 'finance_weekly_remittances', {
      filter: { period_month: { _in: selectedMonths } },
      fields: [
        'id',
        'branch',
        'period_month',
        'bank_amount',
        'cash_amount',
        'tithes_offerings',
        'no_entry',
      ],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_inflows', {
      filter: { period_month: { _in: selectedMonths } },
      fields: [
        'id',
        'scope_type',
        'scope_id',
        'period_month',
        'account',
        'bank_amount',
        'cash_amount',
      ],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_expenses', {
      filter: { period_month: { _in: selectedMonths } },
      fields: [
        'id',
        'scope_type',
        'scope_id',
        'period_month',
        'account',
        'bank_amount',
        'cash_amount',
        'status',
      ],
      limit: -1,
    }),
  ])
  const actualByScope = new Map<string, Map<string, number>>()
  const addActual = (
    scopeType: 'branch' | 'area',
    scopeId: string,
    accountId: string,
    amount: number,
  ) => {
    const key = `${scopeType}|${scopeId}`
    const map = actualByScope.get(key) ?? new Map<string, number>()
    map.set(accountId, roundMoney((map.get(accountId) ?? 0) + amount))
    actualByScope.set(key, map)
  }
  if (tithesAccount) {
    for (const row of weeklyActualRes.data) {
      if (row.no_entry === true) continue
      const hasBank =
        row.bank_amount !== undefined &&
        row.bank_amount !== null &&
        String(row.bank_amount) !== ''
      const hasCash =
        row.cash_amount !== undefined &&
        row.cash_amount !== null &&
        String(row.cash_amount) !== ''
      const total =
        hasBank || hasCash
          ? moneyNumber(row.bank_amount) + moneyNumber(row.cash_amount)
          : moneyNumber(row.tithes_offerings)
      if (total === 0) continue
      addActual('branch', String(row.branch), String(tithesAccount.id), total)
    }
  }
  for (const row of inflowActualRes.data) {
    const amount = moneyNumber(row.bank_amount) + moneyNumber(row.cash_amount)
    if (amount === 0) continue
    addActual(
      String(row.scope_type) === 'area' ? 'area' : 'branch',
      String(row.scope_id),
      String(row.account),
      amount,
    )
  }
  for (const row of expenseActualRes.data) {
    if (String(row.status ?? 'confirmed') === 'draft') continue
    const amount = moneyNumber(row.bank_amount) + moneyNumber(row.cash_amount)
    if (amount === 0) continue
    addActual(
      String(row.scope_type) === 'area' ? 'area' : 'branch',
      String(row.scope_id),
      String(row.account),
      amount,
    )
  }

  function actualsForScope(
    scopeType: 'branch' | 'area',
    scopeIds: string[],
  ): Map<string, number> {
    const merged = new Map<string, number>()
    for (const scopeId of scopeIds) {
      const map = actualByScope.get(`${scopeType}|${scopeId}`)
      if (!map) continue
      for (const [accountId, amount] of map) {
        merged.set(accountId, roundMoney((merged.get(accountId) ?? 0) + amount))
      }
    }
    return merged
  }

  function buildRows(
    accountScope: string,
    budgetByAccount: Map<string, number>,
    actuals: Map<string, number>,
  ) {
    const monthCount = monthNumbers.length
    return amountsVisible
      ? accounts
          .filter(
            (account) =>
              account.scope_level === accountScope || account.scope_level === 'both',
          )
          .map((account) => {
            const accountId = String(account.id)
            const budgetAmount = budgetByAccount.get(accountId) ?? 0
            const actual = roundMoney(actuals.get(accountId) ?? 0)
            const annualized = monthCount > 0 ? roundMoney((actual * 12) / monthCount) : 0
            const variance = roundMoney(annualized - budgetAmount)
            const variancePct = budgetAmount > 0 ? variance / budgetAmount : null
            const section = String(account.section ?? 'income')
            let interpretation = '—'
            if (budgetAmount !== 0 || actual !== 0) {
              const incomeLike = section === 'income' || section === 'intercompany'
              const favourable = incomeLike ? variance >= 0 : variance <= 0
              interpretation =
                variance === 0 ? 'On budget' : favourable ? 'Favourable' : 'Adverse'
            }
            return {
              account: accountId,
              sage_code: account.sage_code ?? null,
              qb_code: account.qb_code ?? null,
              name: account.name,
              section,
              budget: budgetAmount,
              actual,
              annualized,
              variance,
              variance_pct: variancePct,
              interpretation,
            }
          })
      : []
  }

  function totalsFor(rows: ReturnType<typeof buildRows>) {
    if (!amountsVisible) return null
    return rows.reduce(
      (sum, row) => ({
        budget: roundMoney(sum.budget + row.budget),
        actual: roundMoney(sum.actual + row.actual),
        annualized: roundMoney(sum.annualized + row.annualized),
      }),
      { budget: 0, actual: 0, annualized: 0 },
    )
  }

  let data: Array<Record<string, unknown>>
  if (aggregateTarget) {
    const budgetByAccount = new Map<string, number>()
    const aggregatedLines: Array<Record<string, unknown>> = []
    for (const budget of budgets) {
      for (const line of linesByBudget.get(String(budget.id)) ?? []) {
        const accountId = String(line.account)
        const amount = moneyNumber(line.amount)
        budgetByAccount.set(accountId, (budgetByAccount.get(accountId) ?? 0) + amount)
        aggregatedLines.push({
          id: `aggregate:${String(budget.id)}:${accountId}`,
          account: accountId,
          amount,
          monthly_phasing: line.monthly_phasing ?? [],
        })
      }
    }
    const actuals = actualsForScope('branch', aggregateBranchIds)
    const rows = buildRows('branch', budgetByAccount, actuals)
    const scopeName = zoneById.get(aggregateTarget.id) ?? null
    data = [
      {
        id: `aggregate:${aggregateTarget.type}:${aggregateTarget.id}:${year}`,
        aggregate: true,
        branch_budgets: budgets.length,
        scope_type: aggregateTarget.type,
        scope_id: aggregateTarget.id,
        scope_name: scopeName,
        fiscal_year: year,
        status: 'aggregated',
        notes: null,
        created_at: null,
        updated_at: null,
        lines: amountsVisible ? aggregatedLines : [],
        comparison: {
          quarters,
          months_selected: monthNumbers,
          rows,
          totals: totalsFor(rows),
        },
      },
    ]
  } else {
    data = budgets.map((budget) => {
      const scopeType = budget.scope_type
      const scopeId = String(budget.scope_id)
      const targetType: 'branch' | 'area' = scopeType === 'area' ? 'area' : 'branch'
      const targetIds = scopeType === 'zone' ? [] : [scopeId]
      const lines = linesByBudget.get(String(budget.id)) ?? []
      const budgetByAccount = new Map(
        lines.map((line) => [String(line.account), moneyNumber(line.amount)]),
      )
      const rows = buildRows(
        targetType,
        budgetByAccount,
        actualsForScope(targetType, targetIds),
      )
      const scopeName =
        scopeType === 'branch'
          ? (branchById.get(scopeId)?.name ?? null)
          : scopeType === 'zone'
            ? (zoneById.get(scopeId) ?? null)
            : (areaById.get(scopeId) ?? null)
      const safeLines = amountsVisible
        ? lines.map((line) => ({
            id: String(line.id),
            account: String(line.account),
            amount: moneyNumber(line.amount),
            monthly_phasing: line.monthly_phasing ?? [],
          }))
        : []
      return {
        id: String(budget.id),
        aggregate: false,
        branch_budgets: 1,
        scope_type: scopeType,
        scope_id: scopeId,
        scope_name: scopeName,
        fiscal_year: budget.fiscal_year,
        status: budget.status,
        notes: budget.notes ?? null,
        created_at: budget.created_at,
        updated_at: budget.updated_at,
        lines: safeLines,
        comparison: {
          quarters,
          months_selected: monthNumbers,
          rows,
          totals: totalsFor(rows),
        },
      }
    })
  }

  return {
    data,
    meta: { amounts_visible: amountsVisible, quarters, months: monthNumbers },
  }
})
