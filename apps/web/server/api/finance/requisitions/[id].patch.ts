import { z } from 'zod'
import { getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { adminFetch } from '../../../utils/finance-templates'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'

const schema = z.object({
  action: z.enum(['approve', 'reject', 'include_in_budget', 'archive', 'mark_paid']),
  note: z.string().trim().max(500).optional(),
  week_no: z.coerce.number().int().min(1).max(5).optional(),
  head: z.string().trim().max(120).optional(),
  period_month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
})

/** PATCH /api/finance/requisitions/:id — Pastor approval and Treasurer workflow. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const id = String(getRouterParam(event, 'id') ?? '')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const req = await adminFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/finance_requisitions/${encodeURIComponent(id)}`,
  ).then((res) => res.data)
  if (!req) throw createError({ statusCode: 404, statusMessage: 'Requisition not found' })
  const branchId = String(req.branch)
  assertBudgetScopeTarget(scope, 'branch', branchId, [])
  const branch = await adminFetch<{
    data: {
      id: string
      name: string
      zone?: string | null
      pastor?: string | null
    } | null
  }>(event, `/items/branches/${branchId}`, {
    query: { fields: 'id,name,zone,pastor' },
  }).then((res) => res.data)
  const personId = scope.session.user.personId
  const isPastor = Boolean(
    branch?.pastor && personId && String(branch.pastor) === personId,
  )
  const actorName =
    [scope.session.user.firstName].filter(Boolean).join(' ') || scope.session.user.email
  const now = new Date().toISOString()
  let body: Record<string, unknown>
  if (form.action === 'approve' || form.action === 'reject') {
    if (!isPastor && !scope.roles.includes('super_admin')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Only the branch Pastor can approve or reject a requisition',
      })
    }
    if (String(req.status) !== 'pending_pastor') {
      throw createError({
        statusCode: 409,
        statusMessage: 'This requisition is not awaiting branch Pastor approval',
      })
    }
    body =
      form.action === 'approve'
        ? {
            status: 'approved',
            approval_note: form.note ?? null,
            approved_by: scope.session.user.id,
            approved_by_name: actorName,
            approved_at: now,
          }
        : {
            status: 'rejected',
            rejected_reason: form.note ?? 'Rejected by branch Pastor',
            approved_by: scope.session.user.id,
            approved_by_name: actorName,
            approved_at: now,
          }
  } else {
    requireCan(scope, 'branch_financial_records', 'update')
    if (form.action === 'include_in_budget') {
      if (!['approved', 'included_in_budget'].includes(String(req.status))) {
        throw createError({
          statusCode: 409,
          statusMessage:
            'Only an approved requisition can be included in the weekly budget',
        })
      }
      const requested = Number(req.total_amount ?? 0)
      const head = form.head?.trim() || 'OTHER YOUTH PROGRAMS'
      const periodMonth = form.period_month || now.slice(0, 7)
      const weekNo = form.week_no ?? 1
      const items = Array.isArray(req.items)
        ? (req.items as Array<{
            description?: string
            quantity?: number
            amount?: number
          }>)
        : []
      const details = [
        `Requisition ${id.slice(0, 8).toUpperCase()}`,
        `Requester: ${String(req.requester_name ?? '')}`,
        req.purpose ? String(req.purpose) : '',
        ...items.map(
          (item) =>
            `${String(item.description ?? '')} x${Number(item.quantity ?? 1)} = N${Number(item.amount ?? 0).toLocaleString('en-NG')}`,
        ),
      ]
        .filter(Boolean)
        .join(' | ')
      const budget = await adminFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/finance_weekly_budgets',
        {
          query: {
            filter: {
              _and: [
                { branch: { _eq: branchId } },
                { period_month: { _eq: periodMonth } },
              ],
            },
            fields: 'allocations',
            limit: 1,
          },
        },
      )
      const allocations =
        (budget.data[0]?.allocations as Record<string, number> | undefined) ?? {}
      const opening = Number(allocations[head] ?? 0) || 0
      const approvedRes = await adminFetch<{ data: Array<{ approved_amount?: number }> }>(
        event,
        '/items/finance_weekly_budget_requests',
        {
          query: {
            filter: {
              _and: [
                { branch: { _eq: branchId } },
                { period_month: { _eq: periodMonth } },
                { head: { _eq: head } },
                { status: { _eq: 'approved' } },
              ],
            },
            fields: 'approved_amount',
            limit: -1,
          },
        },
      )
      const approvedSoFar = approvedRes.data.reduce(
        (sum, row) => sum + Number(row.approved_amount ?? 0),
        0,
      )
      const overBudget = requested > Math.max(0, opening - approvedSoFar)
      await adminFetch(event, '/items/finance_weekly_budget_requests', {
        method: 'POST',
        body: {
          branch: branchId,
          period_month: periodMonth,
          week_no: weekNo,
          head,
          details,
          requested_amount: requested,
          approved_amount: 0,
          payee: String(req.requester_name ?? ''),
          over_budget: overBudget,
          status: 'pending_pastor',
          prepared_by: scope.session.user.id,
          prepared_by_name: actorName,
          prepared_at: now,
          created_at: now,
          updated_at: now,
        },
      })
      body = {
        status: 'included_in_budget',
        included_in_weekly_budget: true,
        included_at: now,
        included_by: scope.session.user.id,
      }
    } else if (form.action === 'archive') {
      body = { status: 'archived' }
    } else {
      body = { status: 'paid' }
    }
  }
  const saved = await adminFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/finance_requisitions/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: { ...body, updated_at: now } },
  )
  await notifyBranchSubmission(event, {
    branchId,
    title: `Requisition ${form.action.replace(/_/g, ' ')}`,
    lines: [
      `Branch: ${branch?.name ?? ''}`,
      `Requester: ${String(req.requester_name ?? '')}`,
      `Amount: N${Number(req.total_amount ?? 0).toLocaleString('en-NG')}`,
      form.note ? `Note: ${form.note}` : '',
      req.requester_email ? `Requester email: ${String(req.requester_email)}` : '',
    ].filter(Boolean),
    path: '/finance?tab=requisitions',
  }).catch(() => 0)
  return { data: { ...saved.data, id: String(saved.data.id) } }
})
