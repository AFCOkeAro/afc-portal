import { financeWeeklyRemittancePatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  resolveBranch,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { moneyNumber, roundMoney } from '../../../utils/finance-real'

const TRANSITIONS: Record<string, string | undefined> = {
  draft: 'submitted',
  submitted: 'confirmed',
}

/** PATCH /api/finance/weekly-remittances/:id — edit or advance a week row. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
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
        'status',
        'bank_amount',
        'cash_amount',
        'tithes_offerings',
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
  if (patch.branch !== undefined) {
    const branch = resolveBranch(scope, patch.branch)
    if (!branch) {
      throw createError({ statusCode: 400, statusMessage: 'A branch is required' })
    }
    body.branch = branch
  }
  if (patch.period_month !== undefined) body.period_month = patch.period_month
  if (patch.week_no !== undefined) body.week_no = patch.week_no
  if (patch.week_date !== undefined) body.week_date = patch.week_date ?? null
  if (patch.bank_amount !== undefined || patch.cash_amount !== undefined) {
    const currentBank =
      existing.bank_amount !== undefined && existing.bank_amount !== null
        ? moneyNumber(existing.bank_amount)
        : moneyNumber(existing.tithes_offerings)
    const currentCash =
      existing.cash_amount !== undefined && existing.cash_amount !== null
        ? moneyNumber(existing.cash_amount)
        : 0
    const bank =
      patch.bank_amount !== undefined
        ? roundMoney(Math.max(0, moneyNumber(patch.bank_amount)))
        : roundMoney(Math.max(0, currentBank))
    const cash =
      patch.cash_amount !== undefined
        ? roundMoney(Math.max(0, moneyNumber(patch.cash_amount)))
        : roundMoney(Math.max(0, currentCash))
    body.bank_amount = bank.toFixed(2)
    body.cash_amount = cash.toFixed(2)
    body.tithes_offerings = roundMoney(bank + cash).toFixed(2)
  } else if (patch.tithes_offerings !== undefined) {
    body.bank_amount = roundMoney(
      Math.max(0, moneyNumber(patch.tithes_offerings)),
    ).toFixed(2)
    body.cash_amount = '0.00'
    body.tithes_offerings = roundMoney(
      Math.max(0, moneyNumber(patch.tithes_offerings)),
    ).toFixed(2)
  }
  if (patch.payments !== undefined) body.payments = patch.payments
  if (patch.notes !== undefined) body.notes = patch.notes ?? null
  if (patch.status !== undefined && patch.status !== currentStatus) {
    if (TRANSITIONS[currentStatus] !== patch.status) {
      throw createError({
        statusCode: 409,
        statusMessage: `A ${currentStatus} remittance moves to ${TRANSITIONS[currentStatus] ?? 'nowhere'} next`,
        data: { code: 'invalid_transition', status: currentStatus },
      })
    }
    body.status = patch.status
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
