import { getPortalScope, requireCan } from '../../../utils/portal'
import { getCurrentWecaFormula } from '../../../utils/finance-real'
import { loadMonthlySummaries, parseSummaryMonths } from '../../../utils/finance-summary'
import { loadFinanceAreaProfile } from '../../../utils/finance-profile'
import { buildMonthlySummaryWorkbook } from '../../../utils/finance-xlsx'

/** GET /api/finance/monthly-summaries/export-summary.xlsx — linked monthly summary workbook. */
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
  const formula = await getCurrentWecaFormula(event, scope)
  const result = await loadMonthlySummaries(event, scope, {
    months,
    scopeType,
    scopeId: scopeType === 'branch' ? undefined : rawId,
    branchId: scopeType === 'branch' ? rawId : undefined,
    fullLines: false,
  })
  const profile = await loadFinanceAreaProfile(event, {
    areaId: scopeType === 'area' ? rawId : undefined,
    branchId: scopeType === 'branch' ? rawId : undefined,
  })
  const scopeName =
    result.summaries.find((row) => row.is_consolidated)?.scope_name ??
    result.summaries[0]?.scope_name
  const workbook = buildMonthlySummaryWorkbook(result.summaries, result.months, {
    rules: formula.rules,
    scopeType,
    scopeName,
    areaName: profile.areaName,
    overseerName: profile.overseerName,
    overseerActing: profile.overseerActing,
    treasurerName: profile.treasurerName,
    treasurerActing: profile.treasurerActing,
  })
  const filename = `monthly-financial-summary-${scopeType}-${months[0] ?? 'year'}.xlsx`
  setResponseHeader(
    event,
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="${filename}"`)
  return workbook
})
