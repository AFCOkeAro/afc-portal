import { financeWeeklyRemittancePatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  resolveBranch,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { moneyNumber, roundMoney } from '../../../utils/finance-real'
import {
  canApproveLateWeek,
  dateKey,
  isFutureDate,
  isLateWeekDate,
  monthKey,
  weekSundayForMonth,
} from '../../../utils/finance-summary'
import {
  replaceWeeklyInflows,
  validateInflowAccounts,
} from '../../../utils/finance-weekly'

const TRANSITIONS: Record<string, string | undefined> = {
  draft: 'submitted',
  submitted: 'confirmed',
}

/** PATCH /api/finance/weekly-remittances/:id — edit or advance a week row. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A remittance id is required' })
  const existing = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    id,
    {
      fields: [
        'id',
        'branch',
        'period_month',
        'week_no',
        'week_date',
        'bank_amount',
        'cash_amount',
        'tithes_offerings',
        'no_entry',
        'late_approval_required',
        'approval_status',
        'late_reason',
        'approved_by',
        'approved_at',
        'payments',
        'notes',
        'status',
      ],
    },
  )
  const currentStatus = String(existing.status ?? 'draft')
  if (currentStatus === 'confirmed') {
    throw createError({
      statusCode: 409,
      statusMessage: 'A confirmed remittance cannot be edited',
      data: { code: 'remittance_confirmed' },
    })
  }
  const parsed = financeWeeklyRemittancePatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const patch = parsed.data
  const nextBranch =
    patch.branch !== undefined
      ? (() => {
          const branch = resolveBranch(scope, patch.branch)
          if (!branch) {
            throw createError({ statusCode: 400, statusMessage: 'A branch is required' })
          }
          body.branch = branch
          return branch
        })()
      : String(existing.branch)
  const nextMonth =
    patch.period_month !== undefined
      ? String(patch.period_month).slice(0, 10)
      : dateKey(existing.period_month)
  const nextWeekNo =
    patch.week_no !== undefined ? patch.week_no : Number(existing.week_no ?? 1)
  if (patch.period_month !== undefined) body.period_month = nextMonth
  if (patch.week_no !== undefined) body.week_no = nextWeekNo
  const keyChanged =
    nextBranch !== String(existing.branch) ||
    nextMonth !== dateKey(existing.period_month) ||
    nextWeekNo !== Number(existing.week_no)
  const nextWeekDate =
    patch.week_date !== undefined
      ? dateKey(patch.week_date)
      : keyChanged
        ? weekSundayForMonth(monthKey(nextMonth), nextWeekNo)
        : dateKey(existing.week_date) ||
          weekSundayForMonth(monthKey(nextMonth), nextWeekNo)
  if (patch.week_date !== undefined || keyChanged) body.week_date = nextWeekDate
  if (isFutureDate(nextWeekDate)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Income cannot be posted to a future date',
      data: { code: 'future_date' },
    })
  }
  const currentBank =
    existing.bank_amount !== undefined && existing.bank_amount !== null
      ? moneyNumber(existing.bank_amount)
      : moneyNumber(existing.tithes_offerings)
  const currentCash =
    existing.cash_amount !== undefined && existing.cash_amount !== null
      ? moneyNumber(existing.cash_amount)
      : 0
  const nextNoEntry =
    patch.no_entry !== undefined ? patch.no_entry : existing.no_entry === true
  if (patch.no_entry !== undefined) body.no_entry = nextNoEntry
  let bank =
    patch.bank_amount !== undefined
      ? roundMoney(Math.max(0, moneyNumber(patch.bank_amount)))
      : roundMoney(Math.max(0, currentBank))
  let cash =
    patch.cash_amount !== undefined
      ? roundMoney(Math.max(0, moneyNumber(patch.cash_amount)))
      : roundMoney(Math.max(0, currentCash))
  if (nextNoEntry) {
    if (bank > 0 || cash > 0) {
      if (
        patch.bank_amount !== undefined ||
        patch.cash_amount !== undefined ||
        patch.no_entry === true
      ) {
        throw createError({
          statusCode: 422,
          statusMessage:
            'A no-entry week cannot carry Tithes & Offering amounts — clear them first',
          data: { code: 'no_entry_amount' },
        })
      }
    }
    bank = 0
    cash = 0
  }
  if (
    patch.bank_amount !== undefined ||
    patch.cash_amount !== undefined ||
    patch.no_entry !== undefined ||
    patch.tithes_offerings !== undefined
  ) {
    if (
      patch.tithes_offerings !== undefined &&
      patch.bank_amount === undefined &&
      patch.cash_amount === undefined
    ) {
      bank = roundMoney(Math.max(0, moneyNumber(patch.tithes_offerings)))
      cash = 0
    }
    body.bank_amount = bank.toFixed(2)
    body.cash_amount = cash.toFixed(2)
    body.tithes_offerings = roundMoney(bank + cash).toFixed(2)
  }
  if (patch.payments !== undefined) body.payments = patch.payments
  if (patch.notes !== undefined) body.notes = patch.notes ?? null

  const contentEdited =
    patch.bank_amount !== undefined ||
    patch.cash_amount !== undefined ||
    patch.tithes_offerings !== undefined ||
    patch.no_entry !== undefined ||
    patch.week_date !== undefined ||
    keyChanged ||
    patch.inflows !== undefined
  const lateRequired = isLateWeekDate(nextWeekDate)
  const wasApproved = String(existing.approval_status ?? 'not_required') === 'approved'
  const approver = canApproveLateWeek(scope)
  if (patch.status !== undefined && patch.status !== currentStatus) {
    if (TRANSITIONS[currentStatus] !== patch.status) {
      throw createError({
        statusCode: 409,
        statusMessage: `A ${currentStatus} remittance moves to ${TRANSITIONS[currentStatus] ?? 'nowhere'} next`,
        data: { code: 'invalid_transition', status: currentStatus },
      })
    }
    const effectiveApproval = lateRequired
      ? wasApproved
        ? 'approved'
        : approver
          ? 'approved'
          : 'pending'
      : 'not_required'
    if (
      patch.status === 'confirmed' &&
      effectiveApproval !== 'approved' &&
      effectiveApproval !== 'not_required'
    ) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'Late past-week remittance needs zone approval before it can be confirmed',
        data: { code: 'late_approval_required' },
      })
    }
    body.status = patch.status
  }
  if (contentEdited) {
    if (lateRequired) {
      body.late_approval_required = true
      const approval = approver || wasApproved ? 'approved' : 'pending'
      body.approval_status = approval
      if (approval === 'approved') {
        body.approved_by = scope.session.user.id
        body.approved_at = new Date().toISOString()
      } else {
        body.approved_by = null
        body.approved_at = null
      }
    } else {
      body.late_approval_required = false
      body.approval_status = 'not_required'
      body.approved_by = null
      body.approved_at = null
    }
  } else if (patch.status === 'submitted' && lateRequired && !wasApproved && approver) {
    body.approval_status = 'approved'
    body.approved_by = scope.session.user.id
    body.approved_at = new Date().toISOString()
  }

  if (patch.inflows !== undefined || keyChanged) {
    const currentInflows = await listItems<Record<string, unknown>>(
      event,
      scope,
      'finance_inflows',
      {
        filter: {
          _and: [
            { scope_type: { _eq: 'branch' } },
            { scope_id: { _eq: String(existing.branch) } },
            { period_month: { _eq: dateKey(existing.period_month) } },
            { week_no: { _eq: Number(existing.week_no) } },
          ],
        },
        fields: ['account', 'bank_amount', 'cash_amount', 'note'],
        limit: -1,
      },
    )
    const rawInflows =
      patch.inflows !== undefined
        ? patch.inflows
        : currentInflows.data.map((row) => ({
            account: String(row.account),
            bank_amount: row.bank_amount,
            cash_amount: row.cash_amount,
            note: row.note ? String(row.note) : undefined,
          }))
    const validated = await validateInflowAccounts(event, scope, 'branch', rawInflows)
    if (!keyChanged) {
      // replaceWeeklyInflows removes old and inserts new for the same key.
    }
    await replaceWeeklyInflows(
      event,
      scope,
      {
        branch: nextBranch,
        period_month: nextMonth,
        week_no: nextWeekNo,
        week_date: nextWeekDate,
      },
      validated,
    )
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
