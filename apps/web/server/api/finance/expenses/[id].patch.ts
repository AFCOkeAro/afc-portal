import { financeExpensePatchSchema } from '@afc/shared'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  assertStatementScopeTarget,
  moneyNumber,
  roundMoney,
} from '../../../utils/finance-real'
import { computeAvailableFunds, isFutureDate } from '../../../utils/finance-summary'

/** PATCH /api/finance/expenses/:id — correct an expense. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An expense id is required' })
  const existingRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_expenses',
    { filter: { id: { _eq: id } }, fields: ['*'], limit: 1 },
  )
  const existing = existingRes.data[0]
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'That expense was not found' })
  }
  const existingType = String(existing.scope_type) as 'branch' | 'area'
  const existingScopeId = String(existing.scope_id)
  if (
    existingType === 'branch'
      ? !scope.isArea && !scope.branchIds.includes(existingScopeId)
      : !scope.isArea
  ) {
    throw createError({ statusCode: 404, statusMessage: 'That expense was not found' })
  }
  const parsed = financeExpensePatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const patch = parsed.data
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const nextType = patch.scope_type ?? existingType
  const nextScopeId = patch.scope_id ?? existingScopeId
  if (patch.scope_type !== undefined || patch.scope_id !== undefined) {
    if (nextType === 'branch') {
      assertBudgetScopeTarget(scope, 'branch', nextScopeId, [])
    } else {
      assertStatementScopeTarget(scope, 'area', nextScopeId)
    }
  }
  const nextDate = patch.expense_date ?? String(existing.expense_date ?? '').slice(0, 10)
  if (isFutureDate(nextDate)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Expenses cannot be posted to a future date',
      data: { code: 'future_date' },
    })
  }
  if (patch.expense_date !== undefined) body.expense_date = nextDate
  if (patch.expense_date !== undefined || patch.scope_type || patch.scope_id) {
    body.period_month = `${nextDate.slice(0, 7)}-01`
    body.scope_type = nextType
    body.scope_id = nextScopeId
  }
  if (patch.account !== undefined) {
    const accounts = await listItems<Record<string, unknown>>(
      event,
      scope,
      'finance_accounts',
      {
        filter: {
          _and: [
            { id: { _eq: patch.account } },
            { active: { _eq: true } },
            { section: { _in: ['capital', 'programme', 'recurrent'] } },
          ],
        },
        fields: ['id', 'scope_level'],
        limit: 1,
      },
    )
    const account = accounts.data[0]
    if (
      !account ||
      (account.scope_level !== nextType && account.scope_level !== 'both')
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose an expense chart account for this scope',
        data: { code: 'account_invalid' },
      })
    }
    body.account = patch.account
  }
  const nextBank =
    patch.bank_amount !== undefined
      ? roundMoney(Math.max(0, moneyNumber(patch.bank_amount)))
      : roundMoney(moneyNumber(existing.bank_amount))
  const nextCash =
    patch.cash_amount !== undefined
      ? roundMoney(Math.max(0, moneyNumber(patch.cash_amount)))
      : roundMoney(moneyNumber(existing.cash_amount))
  if (patch.bank_amount !== undefined) body.bank_amount = nextBank.toFixed(2)
  if (patch.cash_amount !== undefined) body.cash_amount = nextCash.toFixed(2)
  if (
    patch.bank_amount !== undefined ||
    patch.cash_amount !== undefined ||
    patch.scope_type !== undefined ||
    patch.scope_id !== undefined ||
    patch.expense_date !== undefined
  ) {
    const funds = await computeAvailableFunds(
      event,
      scope,
      nextType,
      nextScopeId,
      nextDate,
      { expenseId: id },
    )
    if (nextCash > funds.cash) {
      throw createError({
        statusCode: 422,
        statusMessage: `Only ₦${funds.cash.toLocaleString('en-NG')} cash is available`,
        data: { code: 'insufficient_cash', available_cash: funds.cash },
      })
    }
    if (nextBank > 0 && nextBank > funds.bank) {
      throw createError({
        statusCode: 422,
        statusMessage:
          funds.bank <= 0
            ? 'There are no bank funds available for this branch'
            : `Only ₦${funds.bank.toLocaleString('en-NG')} bank funds are available`,
        data: { code: 'insufficient_bank', available_bank: funds.bank },
      })
    }
  }
  for (const key of ['payee', 'reference', 'bank', 'note', 'status'] as const) {
    if (patch[key] !== undefined) body[key] = patch[key] ?? null
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_expenses',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
