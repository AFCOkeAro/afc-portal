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
  const personId = scope.session.user.personId
  const branchMeta = await adminFetch<{
    data: Array<{ id: string; pastor?: string | null }>
  }>(event, '/items/branches', {
    query: {
      filter: visible.length
        ? { id: { _in: visible.map((row) => row.id) } }
        : { id: { _in: ['00000000-0000-0000-0000-000000000000'] } },
      fields: 'id,pastor',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ id: string; pastor?: string | null }> }))
  const pastorIds = new Set(
    branchMeta.data
      .filter((row) => personId && row.pastor && String(row.pastor) === personId)
      .map((row) => row.id),
  )
  const baseManage =
    scope.isArea ||
    scope.roles.includes('branch_admin') ||
    scope.roles.includes('super_admin') ||
    Boolean(scope.positionalAccess?.treasurerRoles?.length)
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
        can_manage: baseManage || pastorIds.has(branch.id),
      }
    }),
    meta: {
      can_manage: baseManage || pastorIds.size > 0,
    },
  }
})
