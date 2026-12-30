import { createError, defineEventHandler, readBody } from 'h3'
import { expenseEditSchema } from '@afc/shared'
import { collaboratorHasArea } from '../../../../utils/event-access'
import {
  can,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/**
 * PATCH /api/events/:id/expenses/:expenseId — correct any operational field
 * on an expense (Dec 2026): category, other label, amount, currency, funding
 * source, allocation, spent date, notes, receipt and transaction person.
 * Event/branch/zone/recorded_by/created_at stay write-once audit columns.
 * Allocation draws are re-checked against the allocation's remaining balance
 * excluding this expense's own old amount.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const eventId = getRouterParam(event, 'id')
  const expenseId = getRouterParam(event, 'expenseId')
  if (!eventId || !expenseId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and expense ids are required',
    })
  }

  const collaboratorOk = await collaboratorHasArea(event, scope, eventId, 'budget')
  if (
    !can(scope, 'event_expenses', 'update') &&
    !can(scope, 'event_expenses', 'create') &&
    !can(scope, 'events', 'update') &&
    !collaboratorOk
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit expenses on this event',
      data: { code: 'forbidden' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = expenseEditSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)

  try {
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

    const patch: Record<string, unknown> = {}

    if (hasOwn(body, 'receipt')) {
      patch.receipt = parsed.data.receipt ?? null
    }

    if (hasOwn(body, 'category')) {
      const category = parsed.data.category
      if (!category) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Choose an expense group',
          data: {
            code: 'validation_error',
            fields: { category: 'Choose an expense group' },
          },
        })
      }
      const kinds = await listItems<{ key: string; active: boolean }>(
        event,
        scope,
        'expense_categories',
        {
          filter: { key: { _eq: category } },
          fields: ['key', 'active'],
          limit: 1,
        },
      )
      const kind = kinds.data[0]
      if (!kind) {
        throw createError({
          statusCode: 400,
          statusMessage: 'That expense group is not on record',
          data: {
            code: 'unknown_category',
            fields: { category: 'Pick a listed category' },
          },
        })
      }
      if (!kind.active) {
        throw createError({
          statusCode: 400,
          statusMessage: 'That expense group is retired',
          data: {
            code: 'category_inactive',
            fields: { category: 'Pick an active category' },
          },
        })
      }
      patch.category = category
      patch.category_other_label =
        category === 'other' ? (parsed.data.category_other_label ?? null) : null
    }

    if (hasOwn(body, 'amount')) patch.amount = parsed.data.amount
    if (hasOwn(body, 'currency')) patch.currency = parsed.data.currency
    if (hasOwn(body, 'funding_source')) {
      patch.funding_source = parsed.data.funding_source
    }
    if (hasOwn(body, 'spent_on')) patch.spent_on = parsed.data.spent_on
    if (hasOwn(body, 'notes')) patch.notes = parsed.data.notes ?? null
    if (hasOwn(body, 'transaction_by_name')) {
      patch.transaction_by_name = parsed.data.transaction_by_name ?? null
    }

    const editsAllocation = hasOwn(body, 'allocation_id')
    const editsAmount = hasOwn(body, 'amount')
    const targetAllocationId = editsAllocation
      ? (parsed.data.allocation_id ?? null)
      : ((expense.allocation_id as string | null | undefined) ?? null)
    if (editsAllocation) patch.allocation_id = targetAllocationId

    if (targetAllocationId && (editsAllocation || editsAmount)) {
      const allocations = await listItems<Record<string, unknown>>(
        event,
        scope,
        'event_fund_allocations',
        {
          filter: {
            _and: [{ id: { _eq: targetAllocationId } }, { event: { _eq: eventId } }],
          },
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
      const drawn = await listItems<Record<string, unknown>>(
        event,
        scope,
        'event_expenses',
        {
          filter: { allocation_id: { _eq: targetAllocationId } },
          fields: ['id', 'amount'],
          limit: -1,
        },
      )
      const alreadyDrawn = drawn.data.reduce((sum, row) => {
        if (String(row.id) === expenseId) return sum
        return sum + Number(row.amount ?? 0)
      }, 0)
      const remaining = Number(allocation.amount ?? 0) - alreadyDrawn
      const nextAmount = editsAmount
        ? Number(parsed.data.amount ?? 0)
        : Number(expense.amount ?? 0)
      if (nextAmount > remaining) {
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
    }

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
