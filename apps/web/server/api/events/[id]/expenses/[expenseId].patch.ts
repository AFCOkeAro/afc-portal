import type { H3Event } from 'h3'
import { expenseEditSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  type PortalScope,
} from '../../../../utils/portal'
import { assignParsedFields, hasOwn } from '../../../../utils/finance-actors'
import {
  requireActiveCategory,
  requireFinanceEditor,
} from '../../../../utils/event-access'

const SCALAR_FIELDS = [
  'amount',
  'currency',
  'funding_source',
  'spent_on',
  'notes',
] as const
const NULLABLE_SCALARS = ['notes']

async function prepareExpenseEdit(event: H3Event) {
  const scope = await getPortalScope(event)
  const eventId = getRouterParam(event, 'id')
  if (!eventId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and expense ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    eventId,
    'Your role cannot edit expenses on this event',
  )
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = expenseEditSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  return { scope, eventId, body, parsed }
}

async function loadExpenseForEdit(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
  expenseId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', eventId, {
    fields: ['id'],
  })
  const expense = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_expenses',
    expenseId,
    {
      fields: [
        'id',
        'event',
        'category',
        'category_other_label',
        'amount',
        'currency',
        'funding_source',
        'allocation_id',
        'spent_on',
        'receipt',
        'notes',
        'transaction_by_name',
      ],
    },
  )
  if (String(expense.event ?? '') !== eventId) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That expense is not on this event',
    })
  }
  return expense
}

async function applyCategoryPatch(
  event: H3Event,
  scope: PortalScope,
  body: Record<string, unknown>,
  parsed: { data: Record<string, unknown> },
  patch: Record<string, unknown>,
): Promise<void> {
  if (!hasOwn(body, 'category')) return
  const category = String(parsed.data.category ?? '')
  if (!category) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose an expense group',
      data: { code: 'validation_error', fields: { category: 'Choose an expense group' } },
    })
  }
  await requireActiveCategory(event, scope, category, 'category', 'expense_categories')
  patch.category = category
  patch.category_other_label =
    category === 'other' ? (parsed.data.category_other_label ?? null) : null
}

async function fetchEventAllocation(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
  allocationId: string,
): Promise<Record<string, unknown>> {
  const allocations = await listItems<Record<string, unknown>>(
    event,
    scope,
    'event_fund_allocations',
    {
      filter: { _and: [{ id: { _eq: allocationId } }, { event: { _eq: eventId } }] },
      fields: ['id', 'amount'],
      limit: 1,
    },
  )
  const allocation = allocations.data[0]
  if (!allocation) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That fund allocation is not on record for this event',
      data: {
        code: 'unknown_allocation',
        fields: { allocation_id: 'Pick a fund allocation for this event' },
      },
    })
  }
  return allocation
}

async function fetchAllocationDrawn(
  event: H3Event,
  scope: PortalScope,
  allocationId: string,
  expenseId: string,
): Promise<number> {
  const drawn = await listItems<Record<string, unknown>>(event, scope, 'event_expenses', {
    filter: { allocation_id: { _eq: allocationId } },
    fields: ['id', 'amount'],
    limit: -1,
  })
  return drawn.data.reduce((sum, row) => {
    if (String(row.id) === expenseId) return sum
    return sum + Number(row.amount ?? 0)
  }, 0)
}

interface AllocationCheckInput {
  event: H3Event
  scope: PortalScope
  eventId: string
  expenseId: string
  allocationId: string
  nextAmount: number
}

async function assertAllocationFits(input: AllocationCheckInput): Promise<void> {
  const { event, scope, eventId, expenseId, allocationId, nextAmount } = input
  const allocation = await fetchEventAllocation(event, scope, eventId, allocationId)
  const alreadyDrawn = await fetchAllocationDrawn(event, scope, allocationId, expenseId)
  const remaining = Number(allocation.amount ?? 0) - alreadyDrawn
  if (nextAmount <= remaining) return
  throw createError({
    statusCode: 422,
    statusMessage: 'That spend is more than the allocation has left',
    data: {
      code: 'allocation_exceeded',
      fields: {
        amount:
          remaining > 0
            ? `Only ${remaining.toFixed(2)} is left on this allocation`
            : 'This allocation is fully drawn — release more funds or record general spend',
      },
    },
  })
}

interface AllocationPatchInput {
  event: H3Event
  scope: PortalScope
  eventId: string
  expenseId: string
  expense: Record<string, unknown>
  body: Record<string, unknown>
  parsed: { data: Record<string, unknown> }
  patch: Record<string, unknown>
}

async function applyAllocationPatch(input: AllocationPatchInput): Promise<void> {
  const { event, scope, eventId, expenseId, expense, body, parsed, patch } = input
  const editsAllocation = hasOwn(body, 'allocation_id')
  const editsAmount = hasOwn(body, 'amount')
  const target = editsAllocation
    ? ((parsed.data.allocation_id as string | null | undefined) ?? null)
    : ((expense.allocation_id as string | null | undefined) ?? null)
  if (editsAllocation) patch.allocation_id = target
  if (!target || (!editsAllocation && !editsAmount)) return
  const nextAmount = editsAmount
    ? Number(parsed.data.amount ?? 0)
    : Number(expense.amount ?? 0)
  await assertAllocationFits({
    event,
    scope,
    eventId,
    expenseId,
    allocationId: target,
    nextAmount,
  })
}

/**
 * PATCH /api/events/:id/expenses/:expenseId — correct any operational field
 * on an expense: category, label, amount, currency, funding source,
 * allocation, spent date, notes, receipt and transaction person.
 * Event/branch/zone/recorded_by/created_at stay write-once audit columns.
 */
export default defineEventHandler(async (event) => {
  const expenseId = getRouterParam(event, 'expenseId')
  if (!expenseId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and expense ids are required',
    })
  }
  const { scope, eventId, body, parsed } = await prepareExpenseEdit(event)
  try {
    const expense = await loadExpenseForEdit(event, scope, eventId, expenseId)
    const patch: Record<string, unknown> = {}
    if (hasOwn(body, 'receipt')) patch.receipt = parsed.data.receipt ?? null
    await applyCategoryPatch(event, scope, body, parsed, patch)
    assignParsedFields(body, parsed.data, patch, SCALAR_FIELDS, NULLABLE_SCALARS)
    if (hasOwn(body, 'transaction_by_name')) {
      patch.transaction_by_name = parsed.data.transaction_by_name ?? null
    }
    await applyAllocationPatch({
      event,
      scope,
      eventId,
      expenseId,
      expense,
      body,
      parsed,
      patch,
    })
    if (Object.keys(patch).length === 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Nothing to update on this expense',
        data: { code: 'validation_error' },
      })
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_expenses',
      expenseId,
      patch,
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'expense_store', '0044')
  }
})
