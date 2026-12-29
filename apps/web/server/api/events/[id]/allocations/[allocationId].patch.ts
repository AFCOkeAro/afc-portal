import { directusFetch } from '../../../../utils/directus'
import { getPortalScope } from '../../../../utils/portal'
import { requireAccommodationAccess } from '../../../../utils/accommodation'
import {
  eligibilityIssuesForRoom,
  eventEligibilityDate,
  loadEligibilityRegistrations,
} from '../../../../utils/accommodation-eligibility'

/**
 * PATCH /api/events/:id/allocations/:allocationId — move a participant
 * to another room (Dec 2026). Validates the allocation and target room
 * belong to this event and the room still has capacity (moving within
 * the same room is a no-op success).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const allocationId = getRouterParam(event, 'allocationId')
  if (!id || !allocationId)
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and allocation are required',
    })
  await requireAccommodationAccess(event, scope, id, 'update')

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token)
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const roomId = typeof body.room_id === 'string' ? body.room_id.trim() : ''
  if (!roomId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Pick the room to move to',
      data: { code: 'validation_error', fields: { room_id: 'Pick a room' } },
    })
  }

  const allocation = await directusFetch<{
    data: {
      id: string
      event: string | null
      room: string | null
      registration: string | null
    } | null
  }>(event, `/items/event_room_allocations/${allocationId}`, {
    accessToken: token,
    query: { fields: 'id,event,room,registration' },
  }).catch(() => null)
  if (!allocation?.data || String(allocation.data.event) !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Allocation not found' })
  }
  if (String(allocation.data.room) === roomId) {
    return { data: { id: allocationId, room_id: roomId, unchanged: true } }
  }

  const room = await directusFetch<{
    data: {
      id: string
      event: string | null
      capacity: number | null
      name: string
      status: string | null
      gender: string | null
      age_group: string | null
      participant_category: string | null
      participant_categories: unknown
    } | null
  }>(event, `/items/event_rooms/${roomId}`, {
    accessToken: token,
    query: {
      fields:
        'id,event,capacity,name,status,gender,age_group,participant_category,participant_categories',
    },
  }).catch(() => null)
  if (!room?.data || String(room.data.event) !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Room not found on this event' })
  }
  if (room.data.status && room.data.status !== 'active') {
    throw createError({
      statusCode: 409,
      statusMessage: 'That room is closed for allocation',
      data: { code: 'room_closed' },
    })
  }
  const registrationId = allocation.data.registration
    ? String(allocation.data.registration)
    : ''
  if (registrationId) {
    const [referenceDate, eligibilityMap] = await Promise.all([
      eventEligibilityDate(event, token, id),
      loadEligibilityRegistrations(event, token, id, [registrationId]),
    ])
    const person = eligibilityMap.get(registrationId)
    if (person) {
      const reasons = eligibilityIssuesForRoom(room.data, person, referenceDate)
      if (reasons.length > 0) {
        throw createError({
          statusCode: 422,
          statusMessage: `${person.name}: ${reasons.join('; ')}`,
          data: {
            code: 'room_ineligible',
            ineligible: [{ id: person.id, name: person.name, reasons }],
          },
        })
      }
    }
  }
  const occupants = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/event_room_allocations',
    {
      accessToken: token,
      query: {
        filter: { room: { _eq: roomId } },
        fields: 'id',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  const capacity = Number(room.data.capacity ?? 0)
  if (capacity > 0 && occupants.data.length >= capacity) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That room is full',
      data: {
        code: 'room_full',
        fields: { room_id: `${room.data.name} has no beds left` },
      },
    })
  }

  await directusFetch(event, `/items/event_room_allocations/${allocationId}`, {
    method: 'PATCH',
    accessToken: token,
    body: { room: roomId },
  })
  return { data: { id: allocationId, room_id: roomId } }
})
