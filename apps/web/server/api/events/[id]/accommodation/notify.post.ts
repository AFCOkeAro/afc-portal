import { directusFetch } from '../../../../utils/directus'
import { getPortalScope } from '../../../../utils/portal'
import { requireAccommodationAccess } from '../../../../utils/accommodation'
import {
  sendRoomWelcomeEmail,
  sendRoomWelcomeWhatsapp,
  type RoomWelcomeInput,
  type RoomWelcomeRecipient,
} from '../../../../utils/room-notify'

const MAX_SENDS = 100

/**
 * POST /api/events/:id/accommodation/notify
 *
 * Sends the allocated room to each attendee via email and WhatsApp. This is
 * the "welcome message" leg of the accommodation tab: staff allocate rooms,
 * then send the room/guide details without re-sending the ticket.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  await requireAccommodationAccess(event, scope, id, 'update')

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const roomId =
    typeof body.room_id === 'string' && body.room_id.trim() ? body.room_id.trim() : null

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token)
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })

  const eventRow = await directusFetch<{
    data: { id: string; title: string; slug: string | null } | null
  }>(event, `/items/events/${id}`, {
    accessToken: token,
    query: { fields: 'id,title,slug' },
  })
  if (!eventRow.data) {
    throw createError({ statusCode: 404, statusMessage: 'Event not found' })
  }

  const allocations = await directusFetch<{
    data: Array<{
      id: string
      room: string
      registration: string
      person: string | null
    }>
  }>(event, '/items/event_room_allocations', {
    accessToken: token,
    query: {
      filter: {
        event: { _eq: id },
        status: { _neq: 'cancelled' },
        ...(roomId ? { room: { _eq: roomId } } : {}),
      },
      fields: 'id,room,registration,person',
      limit: MAX_SENDS,
    },
  })

  const allocationRows = allocations.data ?? []
  if (allocationRows.length === 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'No room allocations to notify yet',
      data: { code: 'no_allocations' },
    })
  }

  const roomIds = [...new Set(allocationRows.map((row) => String(row.room)))]
  const registrationIds = [
    ...new Set(allocationRows.map((row) => String(row.registration))),
  ]
  const [rooms, registrations] = await Promise.all([
    directusFetch<{
      data: Array<{
        id: string
        name: string
        building: string | null
        notes: string | null
      }>
    }>(event, '/items/event_rooms', {
      accessToken: token,
      query: {
        filter: { id: { _in: roomIds } },
        fields: 'id,name,building,notes',
        limit: -1,
      },
    }),
    directusFetch<{
      data: Array<Record<string, unknown>>
    }>(event, '/items/event_registrations', {
      accessToken: token,
      query: {
        filter: { id: { _in: registrationIds } },
        fields: 'id,registrant_first_name,registrant_last_name,email,phone,ticket_code',
        limit: -1,
      },
    }),
  ])

  const roomsById = new Map((rooms.data ?? []).map((room) => [String(room.id), room]))
  const registrationsById = new Map(
    (registrations.data ?? []).map((row) => [String(row.id), row]),
  )

  const base = String(
    useRuntimeConfig(event).public?.siteUrl ?? 'https://office.afcokearo.org',
  )
    .trim()
    .replace(/\/+$/, '')
  const checkInUrl = eventRow.data.slug
    ? `${base}/p/${eventRow.data.slug}`
    : `${base}/events/${id}`

  let sentEmail = 0
  let sentWhatsapp = 0
  let failedEmail = 0
  let failedWhatsapp = 0

  for (const allocation of allocationRows) {
    const room = roomsById.get(String(allocation.room))
    const registration = registrationsById.get(String(allocation.registration))
    if (!room || !registration) continue
    const recipient: RoomWelcomeRecipient = {
      name:
        `${String(registration.registrant_first_name ?? '').trim()} ${String(
          registration.registrant_last_name ?? '',
        ).trim()}`.trim() || 'Guest',
      email: typeof registration.email === 'string' ? registration.email : null,
      phone: typeof registration.phone === 'string' ? registration.phone : null,
      ticketCode:
        typeof registration.ticket_code === 'string' ? registration.ticket_code : null,
    }
    const input: RoomWelcomeInput = {
      eventTitle: String(eventRow.data.title ?? 'the event'),
      roomName: String(room.name ?? 'Room'),
      building: room.building ?? null,
      notes: room.notes ?? null,
      checkInUrl,
    }
    if (recipient.email) {
      if (await sendRoomWelcomeEmail(event, recipient, input)) sentEmail += 1
      else failedEmail += 1
    }
    if (recipient.phone) {
      if (await sendRoomWelcomeWhatsapp(event, recipient, input)) sentWhatsapp += 1
      else failedWhatsapp += 1
    }
  }

  return {
    data: {
      total: allocationRows.length,
      sent_email: sentEmail,
      sent_whatsapp: sentWhatsapp,
      failed_email: failedEmail,
      failed_whatsapp: failedWhatsapp,
    },
  }
})
