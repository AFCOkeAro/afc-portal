import { directusFetch } from '../../../../../utils/directus'
import { getPortalScope } from '../../../../../utils/portal'
import { requireAccommodationAccess } from '../../../../../utils/accommodation'
import {
  eligibilityIssuesForRoom,
  eventEligibilityDate,
  loadEligibilityRegistrations,
} from '../../../../../utils/accommodation-eligibility'

/**
 * POST /api/events/:id/rooms/:roomId/move-selected
 * Move only the ticked occupants of one room into another room on the same
 * event. The destination room's eligibility rules and free beds are checked
 * before any allocation is written.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const roomId = getRouterParam(event, 'roomId')
  if (!id || !roomId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and source room are required',
    })
  }
  await requireAccommodationAccess(event, scope, id, 'update')

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const targetRoomId =
    typeof body.target_room_id === 'string' ? body.target_room_id.trim() : ''
  if (!targetRoomId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Pick the destination room',
      data: { code: 'validation_error', fields: { target_room_id: 'Pick a room' } },
    })
  }
  if (targetRoomId === roomId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a different destination room',
      data: { code: 'same_room' },
    })
  }
  const allocationIds = Array.isArray(body.allocation_ids)
    ? [
        ...new Set(
          body.allocation_ids
            .filter((value): value is string => typeof value === 'string')
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ]
    : []
  if (allocationIds.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one person to move',
      data: { code: 'no_people_selected' },
    })
  }
  if (allocationIds.length > 200) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Move at most 200 people at a time',
      data: { code: 'too_many_people' },
    })
  }

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })
  }

  const [source, target] = await Promise.all([
    directusFetch<{ data: { id: string; event: string | null; name: string } | null }>(
      event,
      `/items/event_rooms/${roomId}`,
      { accessToken: token, query: { fields: 'id,event,name' } },
    ).catch(() => null),
    directusFetch<{
      data: {
        id: string
        event: string | null
        name: string
        capacity: number | null
        status: string
        gender: string | null
        age_group: string | null
        participant_category: string | null
        participant_categories: unknown
      } | null
    }>(event, `/items/event_rooms/${targetRoomId}`, {
      accessToken: token,
      query: {
        fields:
          'id,event,name,capacity,status,gender,age_group,participant_category,participant_categories',
      },
    }).catch(() => null),
  ])
  if (!source?.data || String(source.data.event) !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Source room not found on this event',
    })
  }
  if (!target?.data || String(target.data.event) !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Destination room not found on this event',
    })
  }
  if (target.data.status !== 'active') {
    throw createError({
      statusCode: 409,
      statusMessage: 'The destination room is closed for allocation',
      data: { code: 'room_closed' },
    })
  }

  const [selectedRows, targetAllocations] = await Promise.all([
    directusFetch<{ data: Array<{ id: string; registration: string | null }> }>(
      event,
      '/items/event_room_allocations',
      {
        accessToken: token,
        query: {
          filter: {
            event: { _eq: id },
            room: { _eq: roomId },
            id: { _in: allocationIds },
          },
          fields: 'id,registration',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string; registration: string | null }> })),
    directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/event_room_allocations',
      {
        accessToken: token,
        query: {
          filter: { event: { _eq: id }, room: { _eq: targetRoomId } },
          fields: 'id',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> })),
  ])
  const moving = selectedRows.data ?? []
  if (moving.length !== allocationIds.length) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Some selected people are no longer in that room',
      data: { code: 'allocation_not_in_room' },
    })
  }
  const registrationIds = moving
    .map((row) => (row.registration ? String(row.registration) : ''))
    .filter(Boolean)
  const [referenceDate, eligibilityMap] = await Promise.all([
    eventEligibilityDate(event, token, id),
    loadEligibilityRegistrations(event, token, id, registrationIds),
  ])
  const ineligible: Array<{ id: string; name: string; reasons: string[] }> = []
  for (const registrationId of registrationIds) {
    const person = eligibilityMap.get(registrationId)
    if (!person) continue
    const reasons = eligibilityIssuesForRoom(target.data, person, referenceDate)
    if (reasons.length > 0) {
      ineligible.push({ id: person.id, name: person.name, reasons })
    }
  }
  if (ineligible.length > 0) {
    const first = ineligible[0]!
    throw createError({
      statusCode: 422,
      statusMessage: `${first.name} cannot enter ${target.data.name}: ${first.reasons.join('; ')}${ineligible.length > 1 ? ` (+${ineligible.length - 1} more)` : ''}`,
      data: { code: 'room_ineligible', ineligible },
    })
  }
  const capacity = Number(target.data.capacity ?? 0)
  const remaining = Math.max(0, capacity - (targetAllocations.data ?? []).length)
  if (capacity > 0 && moving.length > remaining) {
    throw createError({
      statusCode: 409,
      statusMessage: `${target.data.name} has ${remaining} bed${remaining === 1 ? '' : 's'} left — move fewer people or choose another room.`,
      data: { code: 'room_full', remaining },
    })
  }

  for (const allocation of moving) {
    await directusFetch(event, `/items/event_room_allocations/${allocation.id}`, {
      method: 'PATCH',
      accessToken: token,
      body: { room: targetRoomId },
    })
  }

  return {
    data: {
      moved: moving.length,
      from_room: { id: source.data.id, name: source.data.name },
      to_room: { id: target.data.id, name: target.data.name },
      remaining: remaining - moving.length,
    },
  }
})
