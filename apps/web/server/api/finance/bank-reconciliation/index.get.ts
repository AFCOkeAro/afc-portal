import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { loadMonthlySummaries } from '../../../utils/finance-summary'
import { adminFetch } from '../../../utils/finance-templates'

interface StatementLine {
  date?: string | null
  transaction_no?: string | null
  details?: string | null
  withdrawal?: number
  deposit?: number
}
interface SavedStatement extends Record<string, unknown> {
  id: string
  bank_account: string
  opening_balance?: number | string | null
  remittance_paid_next_month?: number | string | null
  lines?: unknown
  closing_balance: number
}

function linesOf(value: unknown): StatementLine[] {
  return Array.isArray(value) ? (value as StatementLine[]) : []
}
function statementClosing(opening: unknown, lines: StatementLine[]): number {
  const total = lines.reduce(
    (sum, line) =>
      sum + (Number(line.deposit ?? 0) || 0) - (Number(line.withdrawal ?? 0) || 0),
    Number(opening ?? 0) || 0,
  )
  return Math.round((total + Number.EPSILON) * 100) / 100
}

/** GET /api/finance/bank-reconciliation?branch=&month=YYYY-MM */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const branchId = typeof query.branch === 'string' ? query.branch : ''
  const month = typeof query.month === 'string' ? query.month : ''
  if (!branchId) {
    throw createError({ statusCode: 400, statusMessage: 'Choose a branch' })
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw createError({ statusCode: 400, statusMessage: 'Month must be YYYY-MM' })
  }
  assertBudgetScopeTarget(scope, 'branch', branchId, [])
  const accountsRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_bank_accounts',
    {
      filter: {
        _and: [
          { scope_type: { _eq: 'branch' } },
          { scope_id: { _eq: branchId } },
          { active: { _eq: true } },
        ],
      },
      fields: ['id', 'bank_name', 'account_name', 'account_number', 'opening_balance'],
      limit: -1,
      sort: 'sort_order,bank_name',
    },
  )
  const accounts = accountsRes.data.map((row) => ({
    ...row,
    id: String(row.id),
  }))
  const statementsRes = await adminFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/finance_bank_statements',
    {
      query: {
        filter: {
          _and: [
            { scope_type: { _eq: 'branch' } },
            { scope_id: { _eq: branchId } },
            { period_month: { _eq: month } },
          ],
        },
        limit: -1,
      },
    },
  )
  const statements = statementsRes.data.map((row): SavedStatement => {
    const lines = linesOf(row.lines)
    return {
      ...row,
      id: String(row.id),
      bank_account: String(row.bank_account),
      lines,
      closing_balance: statementClosing(row.opening_balance, lines),
    }
  })
  const summary = await loadMonthlySummaries(event, scope, {
    months: [month],
    scopeType: 'branch',
    branchId,
    latestOnly: false,
  }).catch(() => null)
  const branchSummary = (summary?.summaries ?? []).find(
    (row) => row.scope_type === 'branch' && row.scope_id === branchId,
  )
  const financialClosing = Number(branchSummary?.totals.closing_bank ?? 0)
  const bankClosing = statements.reduce(
    (total, row) => total + Number(row.closing_balance ?? 0),
    0,
  )
  const overrides = statements
    .map((row) => row.remittance_paid_next_month)
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => Number(value))
  const autoRemittance = Number(branchSummary?.totals.total_remittance ?? 0)
  const remittancePaid = overrides.length
    ? overrides.reduce((a, b) => a + b, 0)
    : autoRemittance
  const difference = Math.round((bankClosing - financialClosing) * 100) / 100
  const unreconciled = Math.round((difference - remittancePaid) * 100) / 100
  return {
    data: {
      branch: branchId,
      month,
      bank_accounts: accounts,
      statements,
      reconciliation: {
        balance_per_bank_statement: Math.round(bankClosing * 100) / 100,
        balance_per_financial_statement: Math.round(financialClosing * 100) / 100,
        difference,
        remittance_paid_next_month: Math.round(remittancePaid * 100) / 100,
        auto_remittance: Math.round(autoRemittance * 100) / 100,
        remittance_overridden: overrides.length > 0,
        unreconciled_difference: unreconciled,
      },
      meta: { formula_version: branchSummary?.formula_version ?? null },
    },
  }
})
