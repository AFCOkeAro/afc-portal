import { allocationFormSchema } from '@afc/shared'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  type PortalScope,
} from '../../../../utils/portal'
import { hasOwn, mergeEditableRow } from '../../../../utils/finance-actors'
import { requireFinanceEditor } from '../../../../utils/event-access'

type FinanceEvent = Parameters<typeof findScopedItem>[0]

const EDITABLE_KEYS = [
  'holder_person',
  'holder_label',
  'amount',
  'currency',
  'purpose',
  'allocated_on',
  'attachment_id',
  'reference',
  'notes',
  'transaction_by_name',
] as const
const BLANK_FIELDS = ['reference', 'notes', 'transaction_by_name']
const ID_FIELDS = ['holder_person', 'attachment_id']

function allocationPayload(form: Record<string, unknown>): Record<string, unknown> {
  return {
    holder_person: form.holder_person ?? null,
    holder_label: form.holder_label,
    amount: form.amount,
    currency: form.currency,
    purpose: form.purpose,
    allocated_on: form.allocated_on,
    attachment_id: form.attachment_id ?? null,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: form.transaction_by_name ?? null,
    updated_at: new Date().toISOString(),
  }
}

function mergeAllocationForm(
  allocation: Record<string, unknown>,
  body: Record<string, unknown>,
): Record<string, unknown> {
  const merged = mergeEditableRow(allocation, body, EDITABLE_KEYS, BLANK_FIELDS)
  for (const field of ID_FIELDS) {
    if (hasOwn(body, field) && body[field] === '') merged[field] = null
  }
  return merged
}

async function loadAllocationForEdit(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  allocationId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  const allocation = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_fund_allocations',
    allocationId,
    { fields: ['id', 'event', ...EDITABLE_KEYS] },
  )
  if (String(allocation.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That allocation is not on this event',
    })
  }
  return allocation
}

async function assertAllocationCoversDrawn(
  event: FinanceEvent,
  scope: PortalScope,
  allocationId: string,
  amount: number,
): Promise<void> {
  const drawn = await listItems<Record<string, unknown>>(event, scope, 'event_expenses', {
    filter: { allocation_id: { _eq: allocationId } },
    fields: ['amount'],
    limit: -1,
  })
  const alreadyDrawn = drawn.data.reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
  if (amount >= alreadyDrawn) return
  throw createError({
    statusCode: 422,
    statusMessage: 'That amount is below what has already been spent from this release',
    data: {
      code: 'allocation_below_drawn',
      fields: {
        amount: `${alreadyDrawn.toFixed(2)} has already been spent from this release`,
      },
    },
  })
}

async function parseAllocationEdit(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  allocationId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this allocation',
      data: { code: 'validation_error' },
    })
  }
  const allocation = await loadAllocationForEdit(event, scope, id, allocationId)
  const parsed = allocationFormSchema.safeParse(mergeAllocationForm(allocation, body))
  if (!parsed.success) throwValidation(parsed.error)
  return parsed.data
}

/**
 * PATCH /api/events/:id/fund-allocations/:allocationId — correct a release
 * of funds to a team leader: holder, amount, currency, purpose, date,
 * evidence attachment, reference, notes and transaction person. The new
 * amount cannot fall below what expenses have already drawn against it.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const allocationId = getRouterParam(event, 'allocationId')
  if (!id || !allocationId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and allocation ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot edit released programme funds on this event',
  )
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  try {
    const form = await parseAllocationEdit(event, scope, id, allocationId, body)
    await assertAllocationCoversDrawn(event, scope, allocationId, Number(form.amount))
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_fund_allocations',
      allocationId,
      allocationPayload(form),
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'allocation_store', '0170')
  }
})
