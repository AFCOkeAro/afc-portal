import { directusFetch } from '../../../../../utils/directus'
import { getPortalScope } from '../../../../../utils/portal'
import { requireAccommodationAccess } from '../../../../../utils/accommodation'
import {
  eligibilityIssuesForRoom,
  eventEligibilityDate,
  loadEligibilityRegistrations,
} from '../../../../../utils/accommodation-eligibility'

const MAX_ALLOCATIONS = 100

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

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const registrationIds = Array.isArray(body.registration_ids)
    ? [
        ...new Set(
          body.registration_ids.filter(
            (value): value is string => typeof value === 'string',
          ),
        ),
      ]
    : []
  if (registrationIds.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one person to allocate',
      data: { code: 'no_registrations_selected' },
    })
  }
  if (registrationIds.length > MAX_ALLOCATIONS) {
    throw createError({
      statusCode: 400,
      statusMessage: `Allocate at most ${MAX_ALLOCATIONS} people at a time`,
      data: { code: 'too_many_registrations' },
    })
  }

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token)
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })

  const room = await directusFetch<{
    data: {
      id: string
      event: string
      capacity: number
      status: string
      name: string
      gender: string | null
      age_group: string | null
      participant_category: string | null
      participant_categories: unknown
    } | null
  }>(event, `/items/event_rooms/${roomId}`, {
    accessToken: token,
    query: {
      fields:
        'id,event,capacity,status,name,gender,age_group,participant_category,participant_categories',
    },
  }).catch(() => null)
  if (!room?.data || String(room.data.event) !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Room not found' })
  }
  if (room.data.status !== 'active') {
    throw createError({
      statusCode: 409,
      statusMessage: 'That room is closed for allocation',
      data: { code: 'room_closed' },
    })
  }

  const [current, registrations, alreadyAllocated] = await Promise.all([
    directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/event_room_allocations',
      {
        accessToken: token,
        query: {
          filter: { event: { _eq: id }, room: { _eq: roomId } },
          fields: 'id',
          limit: -1,
        },
      },
    ),
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_registrations',
      {
        accessToken: token,
        query: {
          filter: {
            event: { _eq: id },
            id: { _in: registrationIds },
            registration_status: { _neq: 'cancelled' },
          },
          fields:
            'id,person,registrant_first_name,registrant_last_name,registration_status',
          limit: -1,
        },
      },
    ),
    directusFetch<{ data: Array<{ registration: string }> }>(
      event,
      '/items/event_room_allocations',
      {
        accessToken: token,
        query: {
          filter: { event: { _eq: id }, registration: { _in: registrationIds } },
          fields: 'registration',
          limit: -1,
        },
      },
    ),
  ])

  const already = new Set(
    (alreadyAllocated.data ?? []).map((row) => String(row.registration)),
  )
  const eligible = (registrations.data ?? []).filter(
    (row) => !already.has(String(row.id)),
  )
  if (eligible.length === 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Everyone selected is already allocated to a room',
      data: { code: 'already_allocated' },
    })
  }
  const [referenceDate, eligibilityMap] = await Promise.all([
    eventEligibilityDate(event, token, id),
    loadEligibilityRegistrations(
      event,
      token,
      id,
      eligible.map((row) => String(row.id)),
    ),
  ])
  const ineligible: Array<{ id: string; name: string; reasons: string[] }> = []
  for (const row of eligible) {
    const person = eligibilityMap.get(String(row.id))
    if (!person) continue
    const reasons = eligibilityIssuesForRoom(room.data, person, referenceDate)
    if (reasons.length > 0) {
      ineligible.push({ id: person.id, name: person.name, reasons })
    }
  }
  if (ineligible.length > 0) {
    const first = ineligible[0]!
    throw createError({
      statusCode: 422,
      statusMessage:
        `${first.name}: ${first.reasons.join('; ')}` +
        (ineligible.length > 1 ? ` (+${ineligible.length - 1} more)` : ''),
      data: { code: 'room_ineligible', ineligible },
    })
  }
  const remaining = Math.max(0, Number(room.data.capacity) - (current.data ?? []).length)
  if (eligible.length > remaining) {
    throw createError({
      statusCode: 409,
      statusMessage: `That room has ${remaining} bed${remaining === 1 ? '' : 's'} left — select fewer people.`,
      data: { code: 'room_full', remaining },
    })
  }

  const created = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_room_allocations',
    {
      method: 'POST',
      accessToken: token,
      body: eligible.map((row) => ({
        event: id,
        room: roomId,
        registration: String(row.id),
        person: typeof row.person === 'string' ? row.person : null,
        status: 'allocated',
        allocated_by: scope.session.user.id,
      })),
    },
  )

  return {
    data: created.data ?? [],
    meta: {
      room: room.data.name,
      allocated: (created.data ?? []).length,
      remaining: remaining - (created.data ?? []).length,
    },
  }
})
