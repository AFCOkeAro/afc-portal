import { directusFetch } from '../../../utils/directus'
import { getPortalScope } from '../../../utils/portal'
import {
  requireAccommodationAccess,
  roomInputSchema,
  toRoomPayload,
} from '../../../utils/accommodation'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  await requireAccommodationAccess(event, scope, id, 'create')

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

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token)
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })

  const response = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_rooms',
    { method: 'POST', accessToken: token, body: toRoomPayload(parsed.data, id) },
  )
  return { data: response.data }
})
