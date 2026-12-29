import { directusFetch } from '../../../../utils/directus'
import { automationToken } from '../../../../utils/automation-rules'
import { resolveEventDriveAccess } from '../../../../utils/event-drive'

/** DELETE /api/events/:id/drive/:linkId — remove an Event Drive link. */
export default defineEventHandler(async (event) => {
  const eventId = String(getRouterParam(event, 'id') ?? '')
  const linkId = String(getRouterParam(event, 'linkId') ?? '')
  if (!eventId || !linkId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event id and link id are required',
    })
  }
  const access = await resolveEventDriveAccess(event, eventId)
  if (!access.can_manage) {
    throw createError({
      statusCode: 403,
      statusMessage: 'You have read-only access to this event drive',
      data: { code: 'organiser_area_read_only', area: 'drive' },
    })
  }
  const token = await automationToken(event)
  const existing = await directusFetch<{
    data: { id: string; event: string } | null
  }>(event, `/items/event_drive_links/${linkId}`, {
    accessToken: token,
    query: { fields: 'id,event' },
  }).catch(() => ({ data: null }))
  if (!existing?.data || String(existing.data.event) !== eventId) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That Event Drive folder was not found',
      data: { code: 'not_found' },
    })
  }
  await directusFetch(event, `/items/event_drive_links/${linkId}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id: linkId, deleted: true } }
})
