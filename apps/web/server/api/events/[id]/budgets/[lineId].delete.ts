import {
  can,
  deleteItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
} from '../../../../utils/portal'
import { collaboratorHasArea } from '../../../../utils/event-access'

/**
 * DELETE /api/events/:id/budgets/:lineId — remove a budget line (Dec 2026).
 *
 * A category planned by mistake (or no longer allocated) can be taken off
 * the budget. Only the latest line per category is deletable — deleting a
 * superseded revision would silently rewrite planned history, so older
 * rows answer 409. Same finance gate as recording a budget.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const lineId = getRouterParam(event, 'lineId')
  if (!id || !lineId)
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and budget line are required',
    })

  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'budget')
  if (!can(scope, 'events', 'update') && !can(scope, 'event_expenses', 'create')) {
    if (!collaboratorOk) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot change budgets on this event',
        data: { code: 'forbidden' },
      })
    }
  }

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const lines = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_budgets',
      {
        filter: { event: { _eq: id } },
        fields: ['id', 'category_key', 'created_at'],
        sort: '-created_at',
        limit: -1,
      },
    )
    const mine = lines.data.find((row) => String(row.id) === lineId)
    if (!mine) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That budget line is not on this event',
        data: { code: 'not_found' },
      })
    }
    const latestForCategory = lines.data.find(
      (row) => String(row.category_key) === String(mine.category_key),
    )
    if (!latestForCategory || String(latestForCategory.id) !== lineId) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Only the latest budget line for a category can be removed',
        data: { code: 'budget_line_superseded' },
      })
    }
    await deleteItem(event, scope, 'event_budgets', lineId)
    return { data: { deleted: true, id: lineId } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'budget_store', '0045')
  }
})
