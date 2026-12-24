import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { adminFetch } from '../../../utils/finance-templates'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const [branchesRes, linksRes] = await Promise.all([
    listItems<{ id: string; name: string }>(event, scope, 'branches', {
      fields: ['id', 'name'],
      sort: 'name',
      limit: -1,
    }),
    adminFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/finance_requisition_links',
      {
        query: { fields: 'branch,token,updated_by,updated_at', limit: -1 },
      },
    ),
  ])
  const branchSet = new Set(scope.branchIds)
  const visible = branchesRes.data.filter((row) =>
    scope.isArea ? branchSet.size === 0 || branchSet.has(row.id) : branchSet.has(row.id),
  )
  const linkByBranch = new Map(linksRes.data.map((row) => [String(row.branch), row]))
  return {
    data: visible.map((branch) => {
      const link = linkByBranch.get(branch.id)
      return {
        branch: branch.id,
        branch_name: branch.name,
        token: link?.token ? String(link.token) : null,
        path: link?.token ? `/requisition/${String(link.token)}` : null,
        updated_at: link?.updated_at ?? null,
      }
    }),
    meta: {
      can_manage:
        scope.isArea ||
        scope.roles.includes('branch_admin') ||
        Boolean(scope.positionalAccess?.treasurerRoles?.length) ||
        scope.roles.includes('super_admin'),
    },
  }
})
