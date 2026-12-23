import { createError, defineEventHandler, readBody } from 'h3'
import { expenseEditSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

/**
 * Edit one expense's group (category) and transaction person, or attach /
 * replace its receipt (AFC-1363). Amounts and date stay immutable; the route
 * never touches event/branch/zone/recorded_by audit columns.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'update')

  const eventId = getRouterParam(event, 'id')
  const expenseId = getRouterParam(event, 'expenseId')
  if (!eventId || !expenseId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and expense ids are required',
    })
  }

  await findScopedItem(event, scope, 'events', eventId, { fields: ['id'] })
  const expense = await findScopedItem<{ id: string; event: string | null }>(
    event,
    scope,
    'event_expenses',
    expenseId,
    { fields: ['id', 'event'] },
  )
  if (String(expense.event ?? '') !== eventId) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That expense is not on this event',
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const patch: Record<string, unknown> = {}

  if (Object.prototype.hasOwnProperty.call(body, 'receipt')) {
    const receipt = body.receipt === null ? null : String(body.receipt ?? '').trim()
    if (receipt !== null && !/^[0-9a-f-]{36}$/i.test(receipt)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A valid receipt file id is required',
      })
    }
    patch.receipt = receipt
  }

  const editsGroup = Object.prototype.hasOwnProperty.call(body, 'category')
  const editsLabel = Object.prototype.hasOwnProperty.call(body, 'category_other_label')
  const editsActor = Object.prototype.hasOwnProperty.call(body, 'transaction_by_name')
  if (editsGroup || editsLabel || editsActor) {
    const parsed = expenseEditSchema.safeParse(body)
    if (!parsed.success) throwValidation(parsed.error)
    if (editsGroup) {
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
    if (editsActor) {
      patch.transaction_by_name = parsed.data.transaction_by_name ?? null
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
})
