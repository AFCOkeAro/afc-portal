import { getPortalScope, requireCan } from '../../../utils/portal'
import { financeQuarterLabel } from '@afc/shared'
import { loadFinanceBudgets } from '../../../utils/finance-budget-report'
import { loadFinanceAreaProfile } from '../../../utils/finance-profile'
import {
  buildBudgetVarianceWorkbook,
  type BudgetWorkbookScope,
} from '../../../utils/finance-xlsx'

/** GET /api/finance/budgets/export.xlsx — professional budget variance workbook. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const result = await loadFinanceBudgets(event)
  if (!result.meta.amounts_visible) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Budget amounts are restricted on this account',
      data: { code: 'amounts_restricted' },
    })
  }
  const budgets = result.data as unknown as BudgetWorkbookScope[]
  const wanted =
    typeof query.budget_id === 'string' && query.budget_id.length > 0
      ? query.budget_id
      : ''
  const budget = (wanted ? budgets.find((row) => row.id === wanted) : null) ?? budgets[0]
  if (!budget) {
    throw createError({
      statusCode: 404,
      statusMessage: 'No budget exists for this scope and year',
      data: { code: 'budget_not_found' },
    })
  }
  const profile = await loadFinanceAreaProfile(event, {
    areaId: budget.scope_type === 'area' ? budget.scope_id : undefined,
    branchId: budget.scope_type === 'branch' ? budget.scope_id : undefined,
  })
  const quarterLabels =
    budget.comparison.quarters.length > 0
      ? budget.comparison.quarters
          .map((quarter) => financeQuarterLabel(quarter as never))
          .join(', ')
      : 'Full Year'
  const workbook = buildBudgetVarianceWorkbook({
    budget,
    profile,
    quarterLabels: `${quarterLabels} (${budget.comparison.months_selected.length} month(s))`,
  })
  const scopePart = String(budget.scope_name ?? budget.scope_id)
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
  const filename = `budget-variance-${scopePart}-${budget.fiscal_year}.xlsx`
  setResponseHeader(
    event,
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="${filename}"`)
  return workbook
})
