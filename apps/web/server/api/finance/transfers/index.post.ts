import { financeTransferFormSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  requireCan,
  throwValidation,
} from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  assertStatementScopeTarget,
  moneyNumber,
  roundMoney,
} from '../../../utils/finance-real'
import { computeAvailableFunds, isFutureDate } from '../../../utils/finance-summary'

/** POST /api/finance/transfers — bank withdrawal or cash lodgement. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'create')
  const parsed = financeTransferFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.scope_type === 'branch') {
    assertBudgetScopeTarget(scope, 'branch', form.scope_id, [])
  } else {
    assertStatementScopeTarget(scope, 'area', form.scope_id)
  }
  if (isFutureDate(form.transfer_date)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Transfers cannot be posted to a future date',
      data: { code: 'future_date' },
    })
  }
  const amount = roundMoney(Math.max(0, moneyNumber(form.amount)))
  if (amount === 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Enter a transfer amount',
      data: { code: 'amount_required' },
    })
  }
  const funds = await computeAvailableFunds(
    event,
    scope,
    form.scope_type,
    form.scope_id,
    form.transfer_date,
  )
  if (form.kind === 'bank_withdrawal' && amount > funds.bank) {
    throw createError({
      statusCode: 422,
      statusMessage: `Only ₦${funds.bank.toLocaleString('en-NG')} bank funds are available to withdraw`,
      data: { code: 'insufficient_bank', available_bank: funds.bank },
    })
  }
  if (form.kind === 'cash_lodgement' && amount > funds.cash) {
    throw createError({
      statusCode: 422,
      statusMessage: `Only ₦${funds.cash.toLocaleString('en-NG')} cash is available to lodge`,
      data: { code: 'insufficient_cash', available_cash: funds.cash },
    })
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_transfers',
    {
      scope_type: form.scope_type,
      scope_id: form.scope_id,
      period_month: `${form.transfer_date.slice(0, 7)}-01`,
      transfer_date: form.transfer_date,
      kind: form.kind,
      amount: amount.toFixed(2),
      reference: form.reference ?? null,
      note: form.note ?? null,
      created_by: scope.session.user.id,
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
