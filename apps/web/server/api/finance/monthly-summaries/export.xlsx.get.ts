import { getPortalScope, requireCan } from '../../../utils/portal'
import { loadMonthlySummaries, parseSummaryMonths } from '../../../utils/finance-summary'
import { loadFinanceAreaProfile } from '../../../utils/finance-profile'
import { buildFinanceWorkbook } from '../../../utils/finance-xlsx'

/** GET /api/finance/monthly-summaries/export.xlsx — template-matched workbook. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const { months } = parseSummaryMonths(event)
  const rawType = query.scope_type
  const scopeType =
    rawType === 'zone' || rawType === 'area' || rawType === 'branch' ? rawType : 'branch'
  const rawId =
    typeof query.scope_id === 'string' &&
    query.scope_id.length > 0 &&
    query.scope_id !== 'all'
      ? query.scope_id
      : undefined
  const result = await loadMonthlySummaries(event, scope, {
    months,
    scopeType,
    scopeId: scopeType === 'branch' ? undefined : rawId,
    branchId: scopeType === 'branch' ? rawId : undefined,
    fullLines: true,
  })
  const profile = await loadFinanceAreaProfile(event, {
    areaId: scopeType === 'area' ? rawId : undefined,
    branchId: scopeType === 'branch' ? rawId : undefined,
  })
  const branchNames = new Map(result.branches.map((branch) => [branch.id, branch.name]))
  const workbook = buildFinanceWorkbook({
    summaries: result.summaries,
    months: result.months,
    scopeType,
    branchNames,
    areaName: profile.areaName,
  })
  const filename = `monthly-financial-statement-${scopeType}-${months[0] ?? 'year'}.xlsx`
  setResponseHeader(
    event,
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="${filename}"`)
  return workbook
})
