import { z } from 'zod'
import { getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import { assertBudgetScopeTarget, roundMoney } from '../../../utils/finance-real'
import { adminFetch } from '../../../utils/finance-templates'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'

const schema = z.object({
  action: z.enum([
    'approve',
    'reject',
    'include_in_budget',
    'archive',
    'mark_paid',
    'part_pay',
  ]),
  note: z.string().trim().max(500).optional(),
  amount: z.coerce.number().min(0).optional(),
  week_no: z.coerce.number().int().min(1).max(5).optional(),
  head: z.string().trim().max(120).optional(),
  account: z.string().uuid().optional(),
  period_month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
})

/** PATCH /api/finance/requisitions/:id — Pastor approval, funding and Treasurer workflow. */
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
  const totalAmount = roundMoney(Number(req.total_amount ?? 0))
  let paidAmount = roundMoney(Number(req.paid_amount ?? 0))
  let balanceDue = roundMoney(Math.max(0, totalAmount - paidAmount))
  let body: Record<string, unknown> = {}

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
      if (!['approved', 'part_paid', 'included_in_budget'].includes(String(req.status))) {
        throw createError({
          statusCode: 409,
          statusMessage:
            'Only an approved or part-paid requisition can be included in the weekly budget',
        })
      }
      if (balanceDue <= 0) {
        throw createError({
          statusCode: 409,
          statusMessage: 'This requisition is already fully paid',
        })
      }
      let accountId: string | null = null
      let head = form.head?.trim() || ''
      if (form.account) {
        const account = await adminFetch<{
          data: {
            id: string
            name: string
            sage_code?: string | null
            qb_code?: string | null
            active?: boolean
            scope_level?: string | null
          } | null
        }>(event, `/items/finance_accounts/${encodeURIComponent(form.account)}`, {
          query: { fields: 'id,name,sage_code,qb_code,active,scope_level' },
        }).then((res) => res.data)
        if (
          !account ||
          account.active === false ||
          !['branch', 'both'].includes(String(account.scope_level ?? 'branch'))
        ) {
          throw createError({
            statusCode: 422,
            statusMessage: 'Choose an active branch chart of account code',
          })
        }
        accountId = String(account.id)
        head = String(account.name)
      }
      if (!head) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose the chart of account code for this requisition',
        })
      }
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
        `Balance included: N${balanceDue.toLocaleString('en-NG')}`,
        ...items.map(
          (item) =>
            `${String(item.description ?? '')} x${Number(item.quantity ?? 1)} = N${Number(item.amount ?? 0).toLocaleString('en-NG')}`,
        ),
      ]
        .filter(Boolean)
        .join(' | ')
      await adminFetch(event, '/items/finance_weekly_budget_requests', {
        method: 'POST',
        body: {
          branch: branchId,
          period_month: periodMonth,
          week_no: weekNo,
          head,
          account: accountId,
          details,
          requested_amount: balanceDue,
          approved_amount: balanceDue,
          payee: String(req.requester_name ?? ''),
          over_budget: false,
          // Branch Pastor approval is the final approval for a requisition.
          status: 'approved',
          prepared_by: scope.session.user.id,
          prepared_by_name: actorName,
          prepared_at: now,
          branch_pastor_by: req.approved_by ?? null,
          branch_pastor_name: req.approved_by_name ?? null,
          branch_pastor_at: req.approved_at ?? null,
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
    } else if (form.action === 'part_pay' || form.action === 'mark_paid') {
      if (!['approved', 'part_paid', 'included_in_budget'].includes(String(req.status))) {
        throw createError({
          statusCode: 409,
          statusMessage: 'Only an approved or part-paid requisition can be paid',
        })
      }
      if (balanceDue <= 0) {
        throw createError({
          statusCode: 409,
          statusMessage: 'This requisition is already fully paid',
        })
      }
      const requestedPay =
        form.action === 'mark_paid'
          ? balanceDue
          : roundMoney(Math.max(0, Number(form.amount ?? 0)))
      if (requestedPay <= 0) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Enter the amount paid now',
        })
      }
      if (requestedPay > balanceDue + 0.001) {
        throw createError({
          statusCode: 422,
          statusMessage: `Payment cannot exceed the balance due of N${balanceDue.toLocaleString('en-NG')}`,
        })
      }
      const payment = roundMoney(Math.min(balanceDue, requestedPay))
      const history = Array.isArray(req.payment_history)
        ? (req.payment_history as Array<Record<string, unknown>>)
        : []
      paidAmount = roundMoney(paidAmount + payment)
      balanceDue = roundMoney(Math.max(0, totalAmount - paidAmount))
      const nextStatus = balanceDue <= 0.001 ? 'paid' : 'part_paid'
      body = {
        status: nextStatus,
        paid_amount: paidAmount.toFixed(2),
        payment_history: [
          ...history,
          {
            amount: payment,
            date: now,
            by: scope.session.user.id,
            by_name: actorName,
            note: form.note ?? null,
          },
        ],
      }
    } else if (form.action === 'archive') {
      body = { status: 'archived' }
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
      `Amount: N${totalAmount.toLocaleString('en-NG')}`,
      form.action === 'part_pay' || form.action === 'mark_paid'
        ? `Paid to date: N${paidAmount.toLocaleString('en-NG')} · Balance: N${balanceDue.toLocaleString('en-NG')}`
        : '',
      form.note ? `Note: ${form.note}` : '',
      req.requester_email ? `Requester email: ${String(req.requester_email)}` : '',
    ].filter(Boolean),
    path: '/finance?tab=requisitions',
  }).catch(() => 0)
  return { data: { ...saved.data, id: String(saved.data.id) } }
})
