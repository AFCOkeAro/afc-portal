import { createError, defineEventHandler, readBody } from 'h3'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  updateItem,
} from '../../../../utils/portal'

/**
 * Attach or replace one expense receipt after the expense was recorded
 * (AFC-1363). The upload endpoint returns a Directus file id; this route only
 * writes that id onto the scoped expense row. Amounts, category and date are
 * deliberately not patchable here.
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
  const receipt = body.receipt === null ? null : String(body.receipt ?? '').trim()
  if (receipt !== null && !/^[0-9a-f-]{36}$/i.test(receipt)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid receipt file id is required',
    })
  }

  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'event_expenses',
    expenseId,
    { receipt },
  )
  return { data: { ...updated, id: String(updated.id) } }
})
