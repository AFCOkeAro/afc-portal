import { branchNames, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import {
  financeAmountsVisible,
  getCurrentWecaFormula,
  mergeFinanceFilters,
  parseFiscalYear,
  resolveFinanceBranchFilter,
  summariseWeeklyMonths,
} from '../../../utils/finance-real'

const FIELDS = [
  'id',
  'branch',
  'period_month',
  'week_no',
  'week_date',
  'bank_amount',
  'cash_amount',
  'tithes_offerings',
  'payments',
  'notes',
  'status',
  'created_by',
  'created_at',
  'updated_at',
]

/**
 * GET /api/finance/weekly-remittances — weekly branch remittance schedule
 * plus per-month WECA 2026 summary. Thresholds are applied to the monthly
 * sum of the week rows (per-month basis), never to an individual week.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const year = parseFiscalYear(query.year)
  const month =
    typeof query.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)
      ? query.month
      : undefined
  const status =
    typeof query.status === 'string' && query.status !== 'all' ? query.status : undefined
  const branchFilter = await resolveFinanceBranchFilter(event, scope, query)
  const periodFilter = month
    ? { period_month: { _eq: `${month}-01` } }
    : {
        period_month: {
          _gte: `${year}-01-01`,
          _lte: `${year}-12-31`,
        },
      }
  const formula = await getCurrentWecaFormula(event, scope)
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    {
      filter: mergeFinanceFilters(
        branchFilter,
        periodFilter,
        status ? { status: { _eq: status } } : undefined,
      ),
      fields: FIELDS,
      sort: '-period_month,week_no',
      limit: -1,
    },
  )
  const names = await branchNames(event, scope)
  const allRows = result.data.map((row) => ({
    ...row,
    id: String(row.id),
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
  }))
  const summary = summariseWeeklyMonths(allRows, formula)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const start = (page - 1) * limit
  const amountsVisible = financeAmountsVisible(scope)
  const rows = allRows.slice(start, start + limit).map((row) =>
    amountsVisible
      ? row
      : {
          ...row,
          bank_amount: null,
          cash_amount: null,
          tithes_offerings: null,
          payments: [],
        },
  )
  return {
    data: rows,
    meta: {
      total: allRows.length,
      page,
      limit,
      amounts_visible: amountsVisible,
      formula: {
        version: formula.version,
        effective_from: formula.effective_from,
        rules: formula.rules,
        notes: formula.notes,
      },
      summary: amountsVisible ? summary : [],
    },
  }
})
