import { departmentalReturnFormSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  type PortalScope,
} from '../../../../utils/portal'
import { hasOwn, mergeEditableRow } from '../../../../utils/finance-actors'
import {
  requireActiveCategory,
  requireFinanceEditor,
} from '../../../../utils/event-access'

const EDITABLE_KEYS = [
  'department_label',
  'category_key',
  'amount',
  'currency',
  'returned_on',
  'reference',
  'notes',
  'transaction_by_name',
  'receipt',
] as const
const BLANK_FIELDS = ['reference', 'notes', 'transaction_by_name']
type FinanceEvent = Parameters<typeof requireFinanceEditor>[0]

function updatePayload(form: Record<string, unknown>): Record<string, unknown> {
  return {
    department_label: form.department_label,
    category_key: form.category_key,
    amount: form.amount,
    currency: form.currency,
    returned_on: form.returned_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: form.transaction_by_name ?? null,
    receipt: form.receipt ?? null,
    updated_at: new Date().toISOString(),
  }
}

async function loadReturnForEdit(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  returnId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
  })
  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_departmental_returns',
    returnId,
    { fields: ['id', 'event', 'voided_at', ...EDITABLE_KEYS] },
  )
  if (String(row.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That departmental return is not on this event',
    })
  }
  if (row.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That departmental return has been deleted',
      data: { code: 'departmental_return_voided' },
    })
  }
  return row
}

/** PATCH /api/events/:id/departmental-returns/:returnId — correct a return. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const returnId = getRouterParam(event, 'returnId')
  if (!id || !returnId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and departmental return ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot edit departmental returns on this event',
  )
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this departmental return',
      data: { code: 'validation_error' },
    })
  }
  try {
    const row = await loadReturnForEdit(event, scope, id, returnId)
    const merged = mergeEditableRow(row, body, EDITABLE_KEYS, BLANK_FIELDS)
    const parsed = departmentalReturnFormSchema.safeParse(merged)
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data
    await requireActiveCategory(event, scope, form.category_key, 'category_key')
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_departmental_returns',
      returnId,
      updatePayload(form),
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'departmental_return_store', '0301')
  }
})
