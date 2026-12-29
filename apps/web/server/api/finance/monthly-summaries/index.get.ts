import { getPortalScope, requireCan } from '../../../utils/portal'
import {
  canManageIntervention,
  loadMonthlySummaries,
  parseSummaryMonths,
} from '../../../utils/finance-summary'

/**
 * GET /api/finance/monthly-summaries — automatic monthly financial summaries
 * built from weekly remittances, other cash inflows, expenses, transfers,
 * attendance and the current WECA formula. No manual statement entry.
 */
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
    fullLines: query.full === '1' || query.full === 'true',
  })
  const visibleSummaries = result.summaries.filter(
    (row) =>
      row.is_consolidated ||
      row.totals.total_inflow !== 0 ||
      row.totals.total_outflow !== 0 ||
      row.attendance.total !== 0 ||
      row.remittance.captured_weeks > 0,
  )
  return {
    data: visibleSummaries,
    meta: {
      months: result.months,
      formula_version: result.formulaVersion,
      can_manage_intervention: canManageIntervention(scope),
      branches: result.branches.map((branch) => ({
        id: branch.id,
        name: branch.name,
        zone: branch.zone,
        area: branch.area,
      })),
    },
  }
})
