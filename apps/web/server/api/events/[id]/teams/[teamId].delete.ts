import { createError } from 'h3'
import {
  deleteItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../../utils/portal'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  const eventId = getRouterParam(event, 'id')
  const teamId = getRouterParam(event, 'teamId')
  if (!eventId || !teamId)
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and team ids are required',
    })
  await findScopedItem(event, scope, 'events', eventId, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  await findScopedItem(event, scope, 'event_teams', teamId, { fields: ['id'] })
  await deleteItem(event, scope, 'event_teams', teamId)
  return { data: { id: teamId } }
})
