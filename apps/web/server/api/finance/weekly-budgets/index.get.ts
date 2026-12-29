import { can, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { sundayDatesInMonth } from '../../../utils/finance-summary'
import {
  WEEKLY_BUDGET_HEADS,
  adminFetch,
  asRecord,
  normalName,
  sumNumbers,
  weekSunday,
} from '../../../utils/finance-templates'

/** GET /api/finance/weekly-budgets?branch=&month=YYYY-MM */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const branchId = typeof query.branch === 'string' ? query.branch : ''
  const month = typeof query.month === 'string' ? query.month : ''
  if (!branchId) throw createError({ statusCode: 400, statusMessage: 'Choose a branch' })
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw createError({ statusCode: 400, statusMessage: 'Month must be YYYY-MM' })
  }
  assertBudgetScopeTarget(scope, 'branch', branchId, [])
  const [accountsRes, budgetsRes, requestsRes, branchRes, zonesRes] = await Promise.all([
    listItems<{ id: string; name: string; scope_level: string; active: boolean }>(
      event,
      scope,
      'finance_accounts',
      {
        filter: { active: { _eq: true } },
        fields: ['id', 'name', 'scope_level'],
        limit: -1,
      },
    ),
    adminFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/finance_weekly_budgets',
      {
        query: {
          filter: {
            _and: [{ branch: { _eq: branchId } }, { period_month: { _eq: month } }],
          },
          limit: 1,
        },
      },
    ),
    adminFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/finance_weekly_budget_requests',
      {
        query: {
          filter: {
            _and: [{ branch: { _eq: branchId } }, { period_month: { _eq: month } }],
          },
          sort: 'week_no,created_at',
          limit: -1,
        },
      },
    ),
    adminFetch<{
      data: {
        id: string
        name: string
        zone?: string | null
        pastor?: string | null
      } | null
    }>(event, `/items/branches/${branchId}`, {
      query: { fields: 'id,name,zone,pastor' },
    }).catch(() => ({ data: null })),
    adminFetch<{ data: Array<{ id: string; name: string; leader?: string | null }> }>(
      event,
      '/items/zones',
      { query: { fields: 'id,name,leader', limit: -1 } },
    ).catch(() => ({ data: [] })),
  ])
  const accountByName = new Map(
    accountsRes.data
      .filter((row) => row.scope_level === 'branch')
      .map((row) => [normalName(row.name), String(row.id)]),
  )
  const heads = WEEKLY_BUDGET_HEADS.map((entry) => ({
    head: entry.head,
    account: accountByName.get(normalName(entry.accountName)) ?? null,
    account_name: entry.accountName,
  }))
  const budget = budgetsRes.data[0] ?? null
  const allocations = asRecord(budget?.allocations)
  interface BudgetRequestRow extends Record<string, unknown> {
    id: string
    branch: string
    head: string
    week_no: number
    status: string
    requested_amount: number
    approved_amount: number
    over_budget: boolean
  }
  const requests: BudgetRequestRow[] = requestsRes.data.map((row) => ({
    ...row,
    id: String(row.id),
    branch: String(row.branch),
    head: String(row.head ?? ''),
    week_no: Number(row.week_no ?? 0),
    status: String(row.status ?? 'pending_pastor'),
    requested_amount: Number(row.requested_amount ?? 0),
    approved_amount: Number(row.approved_amount ?? 0),
    over_budget: row.over_budget === true,
  }))
  const branch = branchRes.data
  const zone = (zonesRes.data ?? []).find((row) => row.id === branch?.zone)
  const personId = scope.session.user.personId
  const isBranchPastor = Boolean(
    branch?.pastor && personId && String(branch.pastor) === personId,
  )
  const isZonalPastor = Boolean(
    zone?.leader && personId && String(zone.leader) === personId,
  )
  const isZoneTreasurer = Boolean(
    zone?.id &&
    scope.positionalAccess?.treasurerScopes?.some(
      (entry) => entry.role === 'zone_treasurer' && entry.zone === zone.id,
    ),
  )
  const approvedByHead = new Map<string, number>()
  for (const row of requests) {
    if (row.status !== 'approved') continue
    const head = String(row.head)
    approvedByHead.set(
      head,
      (approvedByHead.get(head) ?? 0) + Number(row.approved_amount ?? 0),
    )
  }
  const headBalances = heads.map((entry) => {
    const opening = Number(allocations[entry.head] ?? 0) || 0
    const approved = approvedByHead.get(entry.head) ?? 0
    return {
      ...entry,
      opening,
      approved,
      remaining: Math.round((opening - approved) * 100) / 100,
      over_budget: false,
    }
  })
  const weekCount = sundayDatesInMonth(month).length
  const weeks = Array.from({ length: weekCount }, (_, index) => {
    const weekNo = index + 1
    const rows = requests.filter((row) => Number(row.week_no) === weekNo)
    return {
      week_no: weekNo,
      sunday_date: weekSunday(month, weekNo),
      requested: sumNumbers(rows.map((row) => row.requested_amount)),
      approved: sumNumbers(rows.map((row) => row.approved_amount)),
      count: rows.length,
    }
  })
  return {
    data: {
      branch: branchId,
      branch_name: branch?.name ?? null,
      zone_name: zone?.name ?? null,
      period_month: month,
      week_count: weekCount,
      budget,
      allocations,
      heads,
      head_balances: headBalances,
      requests,
      weeks,
      totals: {
        opening: sumNumbers(Object.values(allocations)),
        requested: sumNumbers(requests.map((row) => row.requested_amount)),
        approved: sumNumbers(
          requests
            .filter((row) => row.status === 'approved')
            .map((row) => row.approved_amount),
        ),
        remaining: sumNumbers(
          headBalances.map((entry) => entry.opening - entry.approved),
        ),
      },
      can: {
        prepare: can(scope, 'branch_financial_records', 'update'),
        branch_approve: isBranchPastor || scope.roles.includes('super_admin'),
        zonal_approve:
          isZonalPastor || isZoneTreasurer || scope.roles.includes('super_admin'),
        witness:
          scope.positionalAccess?.treasurerRoles?.includes('witness') === true ||
          scope.roles.includes('super_admin'),
        manage_budget: can(scope, 'branch_financial_records', 'update'),
      },
    },
  }
})
