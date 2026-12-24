import { financeTransferPatchSchema } from '@afc/shared'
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

/** PATCH /api/finance/transfers/:id — correct a transfer entry. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A transfer id is required' })
  const existingRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_transfers',
    {
      filter: { id: { _eq: id } },
      fields: ['*'],
      limit: 1,
    },
  )
  const existing = existingRes.data[0]
  if (!existing)
    throw createError({ statusCode: 404, statusMessage: 'That transfer was not found' })
  const existingType = String(existing.scope_type) as 'branch' | 'area'
  const existingScopeId = String(existing.scope_id)
  if (
    existingType === 'branch'
      ? !scope.isArea && !scope.branchIds.includes(existingScopeId)
      : !scope.isArea
  ) {
    throw createError({ statusCode: 404, statusMessage: 'That transfer was not found' })
  }
  const parsed = financeTransferPatchSchema.safeParse(await readBody(event))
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
  const nextDate =
    patch.transfer_date ?? String(existing.transfer_date ?? '').slice(0, 10)
  const nextKind = patch.kind ?? String(existing.kind)
  const nextAmount =
    patch.amount !== undefined
      ? roundMoney(Math.max(0, moneyNumber(patch.amount)))
      : roundMoney(moneyNumber(existing.amount))
  if (isFutureDate(nextDate)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Transfers cannot be posted to a future date',
      data: { code: 'future_date' },
    })
  }
  if (patch.transfer_date !== undefined || patch.scope_type || patch.scope_id) {
    body.transfer_date = nextDate
    body.period_month = `${nextDate.slice(0, 7)}-01`
    body.scope_type = nextType
    body.scope_id = nextScopeId
  }
  if (patch.kind !== undefined) body.kind = nextKind
  if (patch.amount !== undefined) body.amount = nextAmount.toFixed(2)
  if (patch.reference !== undefined) body.reference = patch.reference ?? null
  if (patch.note !== undefined) body.note = patch.note ?? null
  if (
    patch.amount !== undefined ||
    patch.kind !== undefined ||
    patch.transfer_date !== undefined ||
    patch.scope_type !== undefined ||
    patch.scope_id !== undefined
  ) {
    const funds = await computeAvailableFunds(
      event,
      scope,
      nextType,
      nextScopeId,
      nextDate,
      { transferId: id },
    )
    if (nextKind === 'bank_withdrawal' && nextAmount > funds.bank) {
      throw createError({
        statusCode: 422,
        statusMessage: `Only ₦${funds.bank.toLocaleString('en-NG')} bank funds are available to withdraw`,
        data: { code: 'insufficient_bank', available_bank: funds.bank },
      })
    }
    if (nextKind === 'cash_lodgement' && nextAmount > funds.cash) {
      throw createError({
        statusCode: 422,
        statusMessage: `Only ₦${funds.cash.toLocaleString('en-NG')} cash is available to lodge`,
        data: { code: 'insufficient_cash', available_cash: funds.cash },
      })
    }
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_transfers',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
