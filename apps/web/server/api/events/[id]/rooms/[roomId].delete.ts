import { directusFetch } from '../../../../utils/directus'
import { getPortalScope } from '../../../../utils/portal'
import { requireAccommodationAccess } from '../../../../utils/accommodation'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const roomId = getRouterParam(event, 'roomId')
  if (!id || !roomId)
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and room are required',
    })
  await requireAccommodationAccess(event, scope, id, 'delete')

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token)
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })

  const room = await directusFetch<{ data: { event: string } | null }>(
    event,
    `/items/event_rooms/${roomId}`,
    { accessToken: token, query: { fields: 'event' } },
  ).catch(() => null)
  if (!room?.data || String(room.data.event) !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Room not found' })
  }

  const allocations = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/event_room_allocations',
    {
      accessToken: token,
      query: {
        filter: { event: { _eq: id }, room: { _eq: roomId } },
        fields: 'id',
        limit: 1,
      },
    },
  )
  if ((allocations.data ?? []).length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'This room still has people allocated. Remove the allocations before deleting the room.',
      data: { code: 'room_not_empty' },
    })
  }

  await directusFetch(event, `/items/event_rooms/${roomId}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id: roomId, deleted: true } }
})
