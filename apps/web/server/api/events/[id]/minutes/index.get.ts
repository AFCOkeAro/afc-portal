import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../../utils/portal'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  const rows = await listItems<Record<string, unknown>>(event, scope, 'event_minutes', {
    filter: { event: { _eq: id } },
    fields: ['id', 'title', 'meeting_date', 'body_markdown', 'status', 'created_at'],
    sort: '-meeting_date,-created_at',
    limit: 50,
  })
  return { data: rows.data.map((row) => ({ ...row, id: String(row.id) })) }
})
