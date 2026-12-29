import { createError } from 'h3'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  updateItem,
} from '../../../../utils/portal'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  const eventId = getRouterParam(event, 'id')
  const minuteId = getRouterParam(event, 'minuteId')
  if (!eventId || !minuteId)
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and minute ids are required',
    })
  await findScopedItem(event, scope, 'events', eventId, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  await findScopedItem(event, scope, 'event_minutes', minuteId, { fields: ['id'] })
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (body.title !== undefined) patch.title = String(body.title).trim().slice(0, 200)
  if (body.body_markdown !== undefined)
    patch.body_markdown = String(body.body_markdown ?? '')
  if (body.status !== undefined)
    patch.status = body.status === 'final' ? 'final' : 'draft'
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'event_minutes',
    minuteId,
    patch,
  )
  return { data: updated }
})
