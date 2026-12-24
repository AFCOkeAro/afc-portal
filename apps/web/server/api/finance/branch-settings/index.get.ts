import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { canManageIntervention } from '../../../utils/finance-summary'

/** GET /api/finance/branch-settings — intervention-fund branch setting. */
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
    { fields: ['branch', 'pays_intervention'], limit: -1 },
  )
  const byBranch = new Map(
    settings.data.map((row) => [String(row.branch), row.pays_intervention === true]),
  )
  return {
    data: visible.map((branch) => ({
      branch: branch.id,
      branch_name: branch.name,
      pays_intervention: byBranch.get(branch.id) === true,
    })),
    meta: { can_manage: canManageIntervention(scope) },
  }
})
