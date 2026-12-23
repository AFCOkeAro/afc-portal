import { listEventDriveLinks, resolveEventDriveAccess } from '../../../utils/event-drive'

/** GET /api/events/:id/drive — Event Drive folders for one event. */
export default defineEventHandler(async (event) => {
  const eventId = String(getRouterParam(event, 'id') ?? '')
  if (!eventId) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await resolveEventDriveAccess(event, eventId)
  const links = await listEventDriveLinks(event, eventId)
  return {
    data: links,
    meta: {
      can_manage: access.can_manage,
      source: access.source,
    },
  }
})
