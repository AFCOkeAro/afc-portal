import { can, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { canManageIntervention } from '../../../utils/finance-summary'

/** GET /api/finance/branch-settings — branch intervention and opening cash settings. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const branches = await listItems<{ id: string; name: string }>(
    event,
    scope,
    'branches',
    {
      fields: ['id', 'name', 'zone', 'area'],
      sort: 'name',
      limit: -1,
    },
  )
  const visible = branches.data.filter(
    (branch) => scope.isArea || scope.branchIds.includes(branch.id),
  )
  const settings = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_branch_settings',
    {
      fields: ['branch', 'pays_intervention', 'opening_cash_balance'],
      limit: -1,
    },
  )
  const byBranch = new Map(settings.data.map((row) => [String(row.branch), row]))
  return {
    data: visible.map((branch) => {
      const row = byBranch.get(branch.id)
      return {
        branch: branch.id,
        branch_name: branch.name,
        pays_intervention: row?.pays_intervention === true,
        opening_cash_balance: Number(row?.opening_cash_balance ?? 0) || 0,
      }
    }),
    meta: {
      can_manage: canManageIntervention(scope),
      can_manage_opening_cash: can(scope, 'branch_financial_records', 'update'),
    },
  }
})
