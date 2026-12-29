import { directusFetch } from '../../../../utils/directus'
import { getPortalScope } from '../../../../utils/portal'
import {
  requireAccommodationAccess,
  roomInputSchema,
  toRoomPayload,
} from '../../../../utils/accommodation'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const roomId = getRouterParam(event, 'roomId')
  if (!id || !roomId)
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and room are required',
    })
  await requireAccommodationAccess(event, scope, id, 'update')

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token)
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })

  const existing = await directusFetch<{ data: { event: string } | null }>(
    event,
    `/items/event_rooms/${roomId}`,
    { accessToken: token, query: { fields: 'event' } },
  ).catch(() => null)
  if (!existing?.data || String(existing.data.event) !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Room not found' })
  }

  const parsed = roomInputSchema.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the room details and try again',
      data: {
        code: 'invalid_room',
        fields: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            issue.path.join('.') || 'form',
            issue.message,
          ]),
        ),
      },
    })
  }

  const response = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/event_rooms/${roomId}`,
    {
      method: 'PATCH',
      accessToken: token,
      body: toRoomPayload(parsed.data, id),
    },
  )
  return { data: response.data }
})
