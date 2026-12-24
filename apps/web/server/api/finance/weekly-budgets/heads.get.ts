import { getPortalScope, requireCan } from '../../../utils/portal'
import { WEEKLY_BUDGET_HEADS } from '../../../utils/finance-templates'

/** GET /api/finance/weekly-budgets/heads — the 46 approved budget heads. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  return { data: WEEKLY_BUDGET_HEADS }
})
