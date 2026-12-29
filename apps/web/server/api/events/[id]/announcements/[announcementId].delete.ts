import { directusFetch } from '../../../../utils/directus'
import { requireEventArea } from '../../../../utils/event-access'
import { getPortalScope } from '../../../../utils/portal'

/** DELETE /api/events/:id/announcements/:announcementId */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const announcementId = getRouterParam(event, 'announcementId')
  if (!id || !announcementId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and announcement are required',
    })
  }
  await requireEventArea(event, scope, id, 'announcements', {
    collection: 'events',
    action: 'update',
  })
  const token = String(useRuntimeConfig(event).directusServerToken ?? '') || scope.token
  const existing = await directusFetch<{
    data: { id: string; event?: string | null } | null
  }>(event, `/items/event_announcements/${announcementId}`, {
    accessToken: token,
    query: { fields: 'id,event' },
  }).catch(() => null)
  if (!existing?.data || String(existing.data.event ?? '') !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Announcement not found' })
  }
  await directusFetch(event, `/items/event_announcements/${announcementId}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id: announcementId, deleted: true } }
})
