import { financeExpenseFormSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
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

/** POST /api/finance/expenses — record an expense from available chart codes. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'create')
  const parsed = financeExpenseFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.scope_type === 'branch') {
    assertBudgetScopeTarget(scope, 'branch', form.scope_id, [])
  } else {
    assertStatementScopeTarget(scope, 'area', form.scope_id)
  }
  if (isFutureDate(form.expense_date)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Expenses cannot be posted to a future date',
      data: { code: 'future_date' },
    })
  }
  const accounts = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    {
      filter: {
        _and: [
          { id: { _eq: form.account } },
          { active: { _eq: true } },
          { section: { _in: ['capital', 'programme', 'recurrent'] } },
        ],
      },
      fields: ['id', 'name', 'section', 'scope_level'],
      limit: 1,
    },
  )
  const account = accounts.data[0]
  if (
    !account ||
    (account.scope_level !== form.scope_type && account.scope_level !== 'both')
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose an expense chart account for this scope',
      data: { code: 'account_invalid' },
    })
  }
  const bank = roundMoney(Math.max(0, moneyNumber(form.bank_amount)))
  const cash = roundMoney(Math.max(0, moneyNumber(form.cash_amount)))
  if (bank === 0 && cash === 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Enter a bank or cash expense amount',
      data: { code: 'amount_required' },
    })
  }
  const funds = await computeAvailableFunds(
    event,
    scope,
    form.scope_type,
    form.scope_id,
    form.expense_date,
  )
  if (cash > funds.cash) {
    throw createError({
      statusCode: 422,
      statusMessage: `Only ₦${funds.cash.toLocaleString('en-NG')} cash is available — record a bank withdrawal first`,
      data: { code: 'insufficient_cash', available_cash: funds.cash },
    })
  }
  if (bank > 0 && bank > funds.bank) {
    throw createError({
      statusCode: 422,
      statusMessage:
        funds.bank <= 0
          ? 'There are no bank funds available for this branch'
          : `Only ₦${funds.bank.toLocaleString('en-NG')} bank funds are available`,
      data: { code: 'insufficient_bank', available_bank: funds.bank },
    })
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_expenses',
    {
      scope_type: form.scope_type,
      scope_id: form.scope_id,
      period_month: `${form.expense_date.slice(0, 7)}-01`,
      expense_date: form.expense_date,
      account: form.account,
      bank_amount: bank.toFixed(2),
      cash_amount: cash.toFixed(2),
      payee: form.payee ?? null,
      reference: form.reference ?? null,
      bank: form.bank ?? null,
      note: form.note ?? null,
      status: form.status,
      created_by: scope.session.user.id,
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
