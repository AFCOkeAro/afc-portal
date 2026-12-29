import { z } from 'zod'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  eligibilityIssuesForRoom,
  eventEligibilityDate,
  loadEligibilityRegistrations,
} from '../../../../utils/accommodation-eligibility'
import { requireTelegramScannerEvent } from '../../../../utils/telegram-badge-scanner'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import { throwStoreUnavailable, throwValidation } from '../../../../utils/portal'

const schema = z.object({
  event: z.string().uuid(),
  registration_id: z.string().uuid(),
  room_id: z.string().uuid(),
})

interface RegistrationRow {
  id: string
  event?: string | null
  person?: string | null
  registrant_first_name?: string | null
  registrant_last_name?: string | null
  registration_status?: string | null
}

interface RoomRow {
  id: string
  event?: string | null
  name: string
  room_code?: string | null
  building?: string | null
  capacity?: number | null
  status?: string | null
  gender?: string | null
  age_group?: string | null
  participant_category?: string | null
  participant_categories?: unknown
}

interface AllocationRow {
  id: string
  room: string
  status?: string | null
}

const UUID_RE = /^[0-9a-f-]{36}$/i

function roomSummary(room: RoomRow) {
  return {
    id: String(room.id),
    name: String(room.name ?? 'Room'),
    room_code:
      typeof room.room_code === 'string' && room.room_code.trim()
        ? room.room_code.trim()
        : null,
    building:
      typeof room.building === 'string' && room.building.trim()
        ? room.building.trim()
        : null,
  }
}

/**
 * POST /api/telegram/mini/badge-scanner/room — allocate or change one
 * attendee's room from the Telegram scanner result. The destination room must
 * be active on the event, have a free bed, and satisfy gender/age/category
 * eligibility; an existing allocation is moved rather than duplicated.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canScanBadges) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot allocate rooms for check-in',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event).catch(() => ({})))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const token = await directusAdminToken(event)
  await requireTelegramScannerEvent(event, token, access, form.event)

  const [registration, room, existingAllocations] = await Promise.all([
    directusFetch<{ data: RegistrationRow | null }>(
      event,
      `/items/event_registrations/${form.registration_id}`,
      {
        accessToken: token,
        query: {
          fields:
            'id,event,person,registrant_first_name,registrant_last_name,registration_status',
        },
      },
    )
      .then((res) => res.data)
      .catch(() => null),
    directusFetch<{ data: RoomRow | null }>(event, `/items/event_rooms/${form.room_id}`, {
      accessToken: token,
      query: {
        fields:
          'id,event,name,room_code,building,capacity,status,gender,age_group,participant_category,participant_categories',
      },
    })
      .then((res) => res.data)
      .catch(() => null),
    directusFetch<{ data: AllocationRow[] }>(event, '/items/event_room_allocations', {
      accessToken: token,
      query: {
        filter: {
          event: { _eq: form.event },
          registration: { _eq: form.registration_id },
        },
        fields: 'id,room,status',
        sort: '-allocated_at',
        limit: 5,
      },
    })
      .then((res) => res.data ?? [])
      .catch(() => [] as AllocationRow[]),
  ])

  if (!registration || String(registration.event ?? '') !== form.event) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That registration is not on this event',
      data: { code: 'not_found' },
    })
  }
  if (String(registration.registration_status ?? '') === 'cancelled') {
    throw createError({
      statusCode: 409,
      statusMessage: 'That registration was cancelled — it cannot be allocated a room',
      data: { code: 'registration_cancelled' },
    })
  }
  if (!room || String(room.event ?? '') !== form.event) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That room is not on this event',
      data: { code: 'room_not_found' },
    })
  }
  if (String(room.status ?? 'active') !== 'active') {
    throw createError({
      statusCode: 409,
      statusMessage: 'That room is closed for allocation',
      data: { code: 'room_closed' },
    })
  }

  const current = existingAllocations.find(
    (row) => String(row.status ?? 'allocated') !== 'cancelled',
  )
  if (current && String(current.room) === form.room_id) {
    return {
      data: {
        allocation_id: String(current.id),
        registration_id: form.registration_id,
        room: roomSummary(room),
        moved: false,
        unchanged: true,
        message: `Already allocated to ${room.name}.`,
      },
    }
  }

  const [occupancy, referenceDate, eligibilityMap] = await Promise.all([
    directusFetch<{ data: Array<{ id: string; status?: string | null }> }>(
      event,
      '/items/event_room_allocations',
      {
        accessToken: token,
        query: {
          filter: { event: { _eq: form.event }, room: { _eq: form.room_id } },
          fields: 'id,status',
          limit: -1,
        },
      },
    )
      .then((res) => res.data ?? [])
      .catch(() => []),
    eventEligibilityDate(event, token, form.event),
    loadEligibilityRegistrations(event, token, form.event, [form.registration_id]),
  ])
  const occupied = occupancy.filter(
    (row) => String(row.status ?? 'allocated') !== 'cancelled',
  ).length
  const capacity = Number(room.capacity ?? 0)
  if (capacity > 0 && occupied >= capacity) {
    throw createError({
      statusCode: 409,
      statusMessage: `That room is full — no free bed left (${occupied}/${capacity}).`,
      data: { code: 'room_full', capacity, occupied },
    })
  }
  const person = eligibilityMap.get(form.registration_id)
  if (person) {
    const reasons = eligibilityIssuesForRoom(room, person, referenceDate)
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

  const allocatedBy = access.userId && UUID_RE.test(access.userId) ? access.userId : null
  try {
    if (current) {
      const updated = await directusFetch<{ data: AllocationRow }>(
        event,
        `/items/event_room_allocations/${String(current.id)}`,
        {
          method: 'PATCH',
          accessToken: token,
          body: {
            room: form.room_id,
            status: 'allocated',
            allocated_at: new Date().toISOString(),
            allocated_by: allocatedBy,
          },
        },
      )
      return {
        data: {
          allocation_id: String(updated.data?.id ?? current.id),
          registration_id: form.registration_id,
          room: roomSummary(room),
          moved: true,
          unchanged: false,
          message: `Moved to ${room.name}.`,
        },
      }
    }
    const created = await directusFetch<{ data: AllocationRow }>(
      event,
      '/items/event_room_allocations',
      {
        method: 'POST',
        accessToken: token,
        body: {
          event: form.event,
          room: form.room_id,
          registration: form.registration_id,
          person:
            registration.person ??
            (typeof person?.person === 'string' ? person.person : null),
          status: 'allocated',
          allocated_by: allocatedBy,
          notes: 'Allocated from Telegram scanner',
        },
      },
    )
    return {
      data: {
        allocation_id: String(created.data?.id ?? ''),
        registration_id: form.registration_id,
        room: roomSummary(room),
        moved: false,
        unchanged: false,
        message: `Allocated to ${room.name}.`,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_room_allocations', '0098')
  }
})
