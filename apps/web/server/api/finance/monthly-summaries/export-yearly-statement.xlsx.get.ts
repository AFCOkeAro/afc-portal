import { getPortalScope, requireCan } from '../../../utils/portal'
import { loadMonthlySummaries } from '../../../utils/finance-summary'
import { parseFiscalYear } from '../../../utils/finance-real'
import { loadFinanceAreaProfile } from '../../../utils/finance-profile'
import { buildYearlyFinancialStatementWorkbook } from '../../../utils/finance-xlsx'

/** GET /api/finance/monthly-summaries/export-yearly-statement.xlsx — statement per branch. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const year = parseFiscalYear(query.year)
  const months = [
    `${year - 1}-12`,
    ...Array.from(
      { length: 12 },
      (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
    ),
  ]
  const rawType =
    query.scope_type === 'zone' ||
    query.scope_type === 'area' ||
    query.scope_type === 'branch'
      ? query.scope_type
      : 'branch'
  const rawId =
    typeof query.scope_id === 'string' &&
    query.scope_id.length > 0 &&
    query.scope_id !== 'all'
      ? query.scope_id
      : undefined
  const result = await loadMonthlySummaries(event, scope, {
    year,
    months,
    scopeType: 'branch',
    branchId: rawType === 'branch' ? rawId : undefined,
    fullLines: true,
  })
  let selectedBranches = result.branches
  if (rawType === 'zone' && rawId) {
    selectedBranches = selectedBranches.filter((branch) => branch.zone === rawId)
  } else if (rawType === 'area' && rawId) {
    selectedBranches = selectedBranches.filter((branch) => branch.area === rawId)
  }
  const branchIds = new Set(selectedBranches.map((branch) => branch.id))
  const selectedSummaries = result.summaries.filter(
    (row) => row.scope_type === 'branch' && branchIds.has(row.scope_id),
  )
  const profile = await loadFinanceAreaProfile(event, {
    areaId: rawType === 'area' ? rawId : undefined,
    branchId: rawType === 'branch' ? rawId : undefined,
  })
  const workbook = buildYearlyFinancialStatementWorkbook({
    year,
    summaries: selectedSummaries,
    branches: selectedBranches.map((branch) => ({ id: branch.id, name: branch.name })),
    profile,
  })
  const filename = `consolidated-yearly-statement-${year}.xlsx`
  setResponseHeader(
    event,
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="${filename}"`)
  return workbook
})
