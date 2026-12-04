import { createError } from 'h3'
import {
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../../utils/portal'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const title = String(body.title ?? '')
    .trim()
    .slice(0, 200)
  const meetingDate = String(body.meeting_date ?? '').trim()
  if (!title)
    throw createError({ statusCode: 400, statusMessage: 'Give the minutes a title' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meetingDate))
    throw createError({ statusCode: 400, statusMessage: 'Choose the meeting date' })
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'event_minutes',
    {
      event: id,
      title,
      meeting_date: meetingDate,
      body_markdown: String(body.body_markdown ?? ''),
      status: body.status === 'final' ? 'final' : 'draft',
      created_by: scope.session.user.id,
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
