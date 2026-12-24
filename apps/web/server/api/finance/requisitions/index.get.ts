import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { adminFetch } from '../../../utils/finance-templates'

/** GET /api/finance/requisitions?status= — branch requisitions in Finance scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const status =
    typeof query.status === 'string' && query.status !== 'all' ? query.status : ''
  const branchesRes = await listItems<{ id: string; name: string }>(
    event,
    scope,
    'branches',
    {
      fields: ['id', 'name'],
      sort: 'name',
      limit: -1,
    },
  )
  const branchSet = new Set(scope.branchIds)
  const visible = branchesRes.data.filter((row) =>
    scope.isArea ? branchSet.size === 0 || branchSet.has(row.id) : branchSet.has(row.id),
  )
  const branchNames = new Map(visible.map((row) => [row.id, row.name]))
  const personId = scope.session.user.personId
  const branchRows = await adminFetch<{
    data: Array<{ id: string; name: string; pastor?: string | null }>
  }>(event, '/items/branches', {
    query: {
      filter: visible.length
        ? { id: { _in: visible.map((row) => row.id) } }
        : { id: { _in: ['00000000-0000-0000-0000-000000000000'] } },
      fields: 'id,name,pastor',
      limit: -1,
    },
  }).catch(() => ({
    data: [] as Array<{ id: string; name: string; pastor?: string | null }>,
  }))
  const pastorBranchIds = branchRows.data
    .filter((row) => personId && row.pastor && String(row.pastor) === personId)
    .map((row) => row.id)
  const meta = {
    can_update:
      scope.isArea ||
      scope.roles.includes('branch_admin') ||
      scope.roles.includes('super_admin') ||
      Boolean(
        scope.positionalAccess?.treasurerRoles?.some((role) =>
          role.includes('treasurer'),
        ),
      ),
    pastor_branch_ids: pastorBranchIds,
    is_super_admin: scope.roles.includes('super_admin'),
  }
  if (visible.length === 0) return { data: [], meta }
  const filter: Record<string, unknown> = {
    branch: { _in: visible.map((row) => row.id) },
  }
  if (status) filter.status = { _eq: status }
  const rows = await adminFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/finance_requisitions',
    {
      query: { filter, sort: '-created_at', limit: 500 },
    },
  )
  return {
    data: rows.data.map((row) => {
      const total = Number(row.total_amount ?? 0)
      const paid = Number(row.paid_amount ?? 0)
      return {
        ...row,
        id: String(row.id),
        branch_name: branchNames.get(String(row.branch)) ?? null,
        total_amount: total,
        paid_amount: paid,
        balance_due: Math.round(Math.max(0, total - paid) * 100) / 100,
        payment_history: Array.isArray(row.payment_history) ? row.payment_history : [],
        can_branch_approve:
          scope.roles.includes('super_admin') ||
          pastorBranchIds.includes(String(row.branch)),
      }
    }),
    meta,
  }
})
