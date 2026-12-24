import { financeWeeklyRemittanceFormSchema } from '@afc/shared'
import {
  createItem,
  deleteItem,
  getPortalScope,
  listItems,
  requireCan,
  resolveBranch,
  throwValidation,
} from '../../../utils/portal'
import { moneyNumber, roundMoney } from '../../../utils/finance-real'
import {
  canApproveLateWeek,
  isFutureDate,
  isLateWeekDate,
  monthKey,
  weekSundayForMonth,
} from '../../../utils/finance-summary'
import {
  validateInflowAccounts,
  replaceWeeklyInflows,
} from '../../../utils/finance-weekly'

/** POST /api/finance/weekly-remittances — capture one week's remittance. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'create')
  const parsed = financeWeeklyRemittanceFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const branch = resolveBranch(scope, form.branch)
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A branch is required',
      data: { code: 'branch_required' },
    })
  }
  const weekDate =
    form.week_date ?? weekSundayForMonth(monthKey(form.period_month), form.week_no)
  if (isFutureDate(weekDate)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Income cannot be posted to a future date',
      data: { code: 'future_date' },
    })
  }
  let bank = roundMoney(Math.max(0, moneyNumber(form.bank_amount)))
  let cash = roundMoney(Math.max(0, moneyNumber(form.cash_amount)))
  if (form.no_entry) {
    if (bank > 0 || cash > 0) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'A no-entry week cannot carry Tithes & Offering amounts — clear them first',
        data: { code: 'no_entry_amount' },
      })
    }
    bank = 0
    cash = 0
  }
  const existing = await listItems<{ id: string }>(
    event,
    scope,
    'finance_weekly_remittances',
    {
      filter: {
        _and: [
          { branch: { _eq: branch } },
          { period_month: { _eq: form.period_month } },
          { week_no: { _eq: form.week_no } },
        ],
      },
      fields: ['id'],
      limit: 1,
    },
  )
  if (existing.data[0]) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That branch already has a remittance captured for this week',
      data: { code: 'week_exists', id: String(existing.data[0].id) },
    })
  }
  const inflows = await validateInflowAccounts(event, scope, 'branch', form.inflows)
  const lateRequired = isLateWeekDate(weekDate)
  const approver = canApproveLateWeek(scope)
  const approvalStatus = lateRequired
    ? approver
      ? 'approved'
      : 'pending'
    : 'not_required'
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    {
      branch,
      period_month: form.period_month,
      week_no: form.week_no,
      week_date: weekDate,
      bank_amount: bank.toFixed(2),
      cash_amount: cash.toFixed(2),
      tithes_offerings: roundMoney(bank + cash).toFixed(2),
      no_entry: form.no_entry,
      late_approval_required: lateRequired,
      approval_status: approvalStatus,
      ...(lateRequired ? { late_reason: form.notes ?? null } : {}),
      ...(approvalStatus === 'approved'
        ? { approved_by: scope.session.user.id, approved_at: new Date().toISOString() }
        : {}),
      payments: form.payments,
      notes: form.notes ?? null,
      status: 'draft',
      created_by: scope.session.user.id,
    },
  )
  const weeklyId = String(created.id)
  try {
    await replaceWeeklyInflows(
      event,
      scope,
      {
        branch,
        period_month: form.period_month,
        week_no: form.week_no,
        week_date: weekDate,
      },
      inflows,
    )
  } catch (error) {
    await deleteItem(event, scope, 'finance_weekly_remittances', weeklyId).catch(
      () => undefined,
    )
    throw error
  }
  return {
    data: {
      ...created,
      id: weeklyId,
      week_date: weekDate,
      approval_status: approvalStatus,
      late_approval_required: lateRequired,
      inflows,
    },
  }
})
