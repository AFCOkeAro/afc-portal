import { branchNames, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import {
  assertStatementScopeTarget,
  computeStatementTotals,
  financeAmountsVisible,
  lineContribution,
  loadActiveFinanceAccounts,
  mergeFinanceFilters,
  parseFiscalYear,
  parseQuartersQuery,
  resolveFinanceBranchFilter,
} from '../../../utils/finance-real'
import { financeQuarterSetMonths } from '@afc/shared'

const STATEMENT_FIELDS = [
  'id',
  'scope_type',
  'scope_id',
  'period_month',
  'status',
  'lines',
  'bank_accounts',
  'cash_in_hand',
  'reconciliation',
  'notes',
  'prepared_by',
  'created_at',
  'updated_at',
]

/** GET /api/finance/statements — monthly branch/area financial statements. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const year = parseFiscalYear(query.year)
  const quarters = parseQuartersQuery(event)
  const month =
    typeof query.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)
      ? query.month
      : undefined
  const periodDates = month
    ? [`${month}-01`]
    : financeQuarterSetMonths(quarters).map(
        (m) => `${year}-${String(m).padStart(2, '0')}-01`,
      )
  const conditions: Array<Record<string, unknown>> = [
    { period_month: { _in: periodDates } },
  ]
  const scopeType =
    query.scope_type === 'branch' || query.scope_type === 'area'
      ? (query.scope_type as 'branch' | 'area')
      : undefined
  const rawScopeId =
    typeof query.scope_id === 'string' && query.scope_id.length > 0
      ? query.scope_id
      : undefined
  if (scopeType && rawScopeId) {
    assertStatementScopeTarget(scope, scopeType, rawScopeId)
    conditions.push({ scope_type: { _eq: scopeType } }, { scope_id: { _eq: rawScopeId } })
  } else {
    const branchFilter = await resolveFinanceBranchFilter(event, scope, query)
    if (branchFilter) {
      conditions.push(
        { scope_type: { _eq: 'branch' } },
        { scope_id: branchFilter.branch },
      )
    }
  }
  const status =
    typeof query.status === 'string' && query.status !== 'all' ? query.status : undefined
  if (status) conditions.push({ status: { _eq: status } })

  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_monthly_statements',
    {
      filter: mergeFinanceFilters(...conditions),
      fields: STATEMENT_FIELDS,
      sort: '-period_month,created_at',
      limit: -1,
    },
  )
  const names = await branchNames(event, scope)
  const areasRes = await listItems<{ id: string; name: string }>(event, scope, 'areas', {
    fields: ['id', 'name'],
    limit: -1,
  }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const areaNames = new Map(areasRes.data.map((row) => [String(row.id), row.name]))
  const accounts = await loadActiveFinanceAccounts(event, scope)
  const accountById = new Map(accounts.map((row) => [String(row.id), row]))
  const amountsVisible = financeAmountsVisible(scope)

  const allRows = result.data.map((row) => {
    const scopeKey = row.scope_type === 'area' ? areaNames : names
    const totals = computeStatementTotals(
      row.lines as Record<string, unknown>,
      row.bank_accounts,
      row.cash_in_hand,
    )
    const sectionTotals: Record<string, number> = {}
    for (const [accountId, line] of Object.entries(
      (row.lines as Record<string, unknown> | null) ?? {},
    )) {
      const account = accountById.get(accountId)
      if (!account) continue
      const section = String(account.section ?? 'other')
      sectionTotals[section] =
        (sectionTotals[section] ?? 0) + lineContribution(line).total
    }
    const base = {
      ...row,
      id: String(row.id),
      scope_name: scopeKey.get(String(row.scope_id)) ?? null,
      totals,
      section_totals: sectionTotals,
    }
    if (amountsVisible) return base
    return {
      ...base,
      lines: {},
      bank_accounts: [],
      cash_in_hand: null,
      reconciliation: {},
      totals: null,
      section_totals: {},
    }
  })
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const start = (page - 1) * limit
  return {
    data: allRows.slice(start, start + limit),
    meta: {
      total: allRows.length,
      page,
      limit,
      amounts_visible: amountsVisible,
      quarters,
      months: financeQuarterSetMonths(quarters),
    },
  }
})
