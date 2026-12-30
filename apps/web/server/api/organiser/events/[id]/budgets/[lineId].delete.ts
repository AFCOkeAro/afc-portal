import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'

/**
 * DELETE /api/organiser/events/:id/budgets/:lineId — remove the latest
 * budget line for a category from the organiser workspace; older revisions
 * stay as history and answer 409.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const lineId = String(getRouterParam(event, 'lineId') ?? '')
  if (!id || !lineId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and budget line are required',
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)

  const lines = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_budgets',
    {
      query: {
        filter: { event: { _eq: id } },
        fields: 'id,category_key,created_at',
        sort: '-created_at',
        limit: -1,
      },
    },
  )
  const mine = (lines.data ?? []).find((row) => String(row.id) === lineId)
  if (!mine) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That budget line is not on this event',
      data: { code: 'not_found' },
    })
  }
  const latestForCategory = (lines.data ?? []).find(
    (row) => String(row.category_key) === String(mine.category_key),
  )
  if (!latestForCategory || String(latestForCategory.id) !== lineId) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only the latest budget line for a category can be removed',
      data: { code: 'budget_line_superseded' },
    })
  }
  await organiserFetch(event, `/items/event_budgets/${lineId}`, {
    method: 'DELETE',
  })
  return { data: { deleted: true, id: lineId } }
})
