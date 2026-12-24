import { z } from 'zod'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
} from '../../../utils/portal'
import { assertBudgetScopeTarget, moneyNumber } from '../../../utils/finance-real'
import { adminFetch, asRecord, normalName } from '../../../utils/finance-templates'

const schema = z.object({
  branch: z.string().uuid(),
  period_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  week_no: z.coerce.number().int().min(1).max(5),
  head: z.string().trim().min(1).max(120),
  details: z.string().trim().max(500).optional(),
  requested_amount: z.coerce.number().min(0),
  payee: z.string().trim().max(160).optional(),
  witness_name: z.string().trim().max(160).optional(),
})

/** POST /api/finance/weekly-budgets/requests — treasury staff prepares a weekly expense request. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const [budgetsRes, requestsRes, accountsRes] = await Promise.all([
    adminFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/finance_weekly_budgets',
      {
        query: {
          filter: {
            _and: [
              { branch: { _eq: form.branch } },
              { period_month: { _eq: form.period_month } },
            ],
          },
          fields: 'id,allocations',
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
            _and: [
              { branch: { _eq: form.branch } },
              { period_month: { _eq: form.period_month } },
              { status: { _eq: 'approved' } },
            ],
          },
          fields: 'head,approved_amount',
          limit: -1,
        },
      },
    ),
    listItems<{ id: string; name: string; scope_level: string }>(
      event,
      scope,
      'finance_accounts',
      {
        filter: { active: { _eq: true } },
        fields: ['id', 'name', 'scope_level'],
        limit: -1,
      },
    ),
  ])
  const allocations = asRecord(budgetsRes.data[0]?.allocations)
  const opening = moneyNumber(allocations[form.head] ?? 0)
  const alreadyApproved = requestsRes.data
    .filter((row) => String(row.head) === form.head)
    .reduce((total, row) => total + moneyNumber(row.approved_amount ?? 0), 0)
  const overBudget = form.requested_amount > Math.max(0, opening - alreadyApproved)
  const branchResult = await adminFetch<{ data: { pastor?: string | null } | null }>(
    event,
    `/items/branches/${form.branch}`,
    { query: { fields: 'id,pastor' } },
  ).catch(() => ({ data: null }))
  const accounts = accountsRes.data.filter((row) => row.scope_level === 'branch')
  const headEntry = (
    await import('../../../utils/finance-templates')
  ).WEEKLY_BUDGET_HEADS.find((entry) => entry.head === form.head)
  const account = headEntry
    ? (accounts.find((row) => normalName(row.name) === normalName(headEntry.accountName))
        ?.id ?? null)
    : null
  const created = await adminFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/finance_weekly_budget_requests',
    {
      method: 'POST',
      body: {
        branch: form.branch,
        period_month: form.period_month,
        week_no: form.week_no,
        head: form.head,
        account,
        details: form.details || null,
        requested_amount: form.requested_amount,
        approved_amount: 0,
        payee: form.payee || null,
        over_budget: overBudget,
        status: 'pending_pastor',
        prepared_by: scope.session.user.id,
        prepared_by_name:
          [scope.session.user.firstName].filter(Boolean).join(' ') ||
          scope.session.user.email,
        prepared_at: new Date().toISOString(),
        witness_name: form.witness_name || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    },
  )
  return {
    data: { ...created.data, id: String(created.data.id) },
    meta: { over_budget: overBudget, branch_pastor: branchResult.data?.pastor ?? null },
  }
})
