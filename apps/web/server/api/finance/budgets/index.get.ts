import {
  getPortalScope,
  listItems,
  requireCan,
  scopeZoneIds,
} from '../../../utils/portal'
import {
  financeAmountsVisible,
  loadActiveFinanceAccounts,
  moneyNumber,
  parseFiscalYear,
  parseQuartersQuery,
  roundMoney,
  assertBudgetScopeTarget,
  lineContribution,
  mergeFinanceFilters,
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

/** GET /api/finance/budgets — budgets with quarter-based actual/variance review. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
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
  if (requestedType && requestedScopeId) {
    assertBudgetScopeTarget(scope, requestedType, requestedScopeId, visibleZones)
  }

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
  const budgets = budgetResult.data.filter((budget) => {
    if (scope.isArea) return true
    if (budget.scope_type === 'branch')
      return scope.branchIds.includes(String(budget.scope_id))
    if (budget.scope_type === 'zone')
      return visibleZones.includes(String(budget.scope_id))
    return false
  })

  const accounts = await loadActiveFinanceAccounts(event, scope)
  const accountById = new Map(accounts.map((row) => [String(row.id), row]))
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

  const budgetIds = budgets.map((budget) => String(budget.id))
  const linesResult = budgetIds.length
    ? await listItems<Record<string, unknown>>(event, scope, 'finance_budget_lines', {
        filter: { budget: { _in: budgetIds } },
        fields: ['id', 'budget', 'account', 'amount', 'monthly_phasing'],
        sort: 'created_at',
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

  const statementsResult = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_monthly_statements',
    {
      filter: {
        _and: [
          { scope_type: { _eq: 'branch' } },
          { status: { _in: ['submitted', 'confirmed'] } },
          { period_month: { _gte: `${year}-01-01`, _lte: `${year}-12-31` } },
        ],
      },
      fields: ['scope_type', 'scope_id', 'period_month', 'lines'],
      limit: -1,
    },
  )
  const statements = statementsResult.data.filter((statement) =>
    selectedDates.has(String(statement.period_month ?? '').slice(0, 10)),
  )

  const data = budgets.map((budget) => {
    const scopeType = budget.scope_type
    const scopeId = String(budget.scope_id)
    const targetBranches =
      scopeType === 'branch'
        ? [scopeId]
        : branchesRes.data
            .filter((branch) =>
              scopeType === 'zone' ? branch.zone === scopeId : branch.area === scopeId,
            )
            .map((branch) => branch.id)
    const targetSet = new Set(targetBranches)
    const actuals = new Map<string, number>()
    for (const statement of statements) {
      if (!targetSet.has(String(statement.scope_id))) continue
      for (const [accountId, line] of Object.entries(
        (statement.lines as Record<string, unknown> | null) ?? {},
      )) {
        actuals.set(
          accountId,
          (actuals.get(accountId) ?? 0) + lineContribution(line).total,
        )
      }
    }
    const lines = linesByBudget.get(String(budget.id)) ?? []
    const budgetByAccount = new Map(
      lines.map((line) => [String(line.account), moneyNumber(line.amount)]),
    )
    const accountScope = scopeType === 'branch' ? 'branch' : 'area'
    const monthCount = monthNumbers.length
    const rows = amountsVisible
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
    const scopeName =
      scopeType === 'branch'
        ? (branchById.get(scopeId)?.name ?? null)
        : scopeType === 'zone'
          ? (zoneById.get(scopeId) ?? null)
          : (areaById.get(scopeId) ?? null)
    const totals = amountsVisible
      ? rows.reduce(
          (sum, row) => ({
            budget: roundMoney(sum.budget + row.budget),
            actual: roundMoney(sum.actual + row.actual),
            annualized: roundMoney(sum.annualized + row.annualized),
          }),
          { budget: 0, actual: 0, annualized: 0 },
        )
      : null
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
        totals,
      },
    }
  })

  // Keep unused lookup referenced for future account-level expansion.
  void accountById
  return {
    data,
    meta: { amounts_visible: amountsVisible, quarters, months: monthNumbers },
  }
})
