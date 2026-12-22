import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'

/** DELETE /api/organiser/events/:id/announcements/:announcementId */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const announcementId = String(getRouterParam(event, 'announcementId') ?? '')
  if (!id || !announcementId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and announcement are required',
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'announcements', access.readOnly)
  const existing = await organiserFetch<{
    data: { id: string; event?: string | null } | null
  }>(event, `/items/event_announcements/${announcementId}`, {
    query: { fields: 'id,event' },
  }).catch(() => null)
  if (!existing?.data || String(existing.data.event ?? '') !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Announcement not found' })
  }
  await organiserFetch(event, `/items/event_announcements/${announcementId}`, {
    method: 'DELETE',
  })
  return { data: { id: announcementId, deleted: true } }
})
