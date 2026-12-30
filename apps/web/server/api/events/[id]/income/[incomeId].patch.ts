import { incomeFormSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  type PortalScope,
} from '../../../../utils/portal'
import { hasOwn, mergeEditableRow } from '../../../../utils/finance-actors'
import { requireFinanceEditor } from '../../../../utils/event-access'

type FinanceEvent = Parameters<typeof findScopedItem>[0]

const EDITABLE_KEYS = [
  'source',
  'source_other_label',
  'amount',
  'currency',
  'received_on',
  'reference',
  'notes',
  'transaction_by_name',
  'receipt',
] as const
const BLANK_FIELDS = ['source_other_label', 'reference', 'notes', 'transaction_by_name']

function updatePayload(form: Record<string, unknown>): Record<string, unknown> {
  return {
    source: form.source,
    source_other_label: form.source_other_label ?? null,
    amount: form.amount,
    currency: form.currency,
    received_on: form.received_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: form.transaction_by_name ?? null,
    receipt: form.receipt ?? null,
    updated_at: new Date().toISOString(),
  }
}

function mergeIncomeForm(
  income: Record<string, unknown>,
  body: Record<string, unknown>,
): Record<string, unknown> {
  const merged = mergeEditableRow(income, body, EDITABLE_KEYS, BLANK_FIELDS)
  const clearsLabel =
    hasOwn(body, 'source') &&
    body.source !== 'other' &&
    !hasOwn(body, 'source_other_label')
  if (clearsLabel) merged.source_other_label = ''
  return merged
}

async function loadIncomeForEdit(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  incomeId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
  })
  const income = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_income',
    incomeId,
    { fields: ['id', 'event', 'voided_at', ...EDITABLE_KEYS] },
  )
  if (String(income.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That income record is not on this event',
    })
  }
  if (income.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That income record has been voided',
      data: { code: 'income_voided' },
    })
  }
  return income
}

/**
 * PATCH /api/events/:id/income/:incomeId — correct an income receipt:
 * source, other label, amount, currency, received date, reference, notes and
 * transaction person. Event/branch/zone/recorded_by remain write-once.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const incomeId = getRouterParam(event, 'incomeId')
  if (!id || !incomeId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and income ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot edit programme finance on this event',
  )
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this income record',
      data: { code: 'validation_error' },
    })
  }
  try {
    const income = await loadIncomeForEdit(event, scope, id, incomeId)
    const parsed = incomeFormSchema.safeParse(mergeIncomeForm(income, body))
    if (!parsed.success) throwValidation(parsed.error)
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_income',
      incomeId,
      updatePayload(parsed.data),
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'income_store', '0169')
  }
})
