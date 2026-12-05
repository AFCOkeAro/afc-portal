import { createError, defineEventHandler, readBody } from 'h3'
import { missingProfileFields } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { assignImmediateTeam } from '../../../../utils/immediate-team'
import { readSession } from '../../../../utils/session'
import {
  sendTicketEmailDelivery,
  sendTicketWhatsappDelivery,
  type TicketEmailEvent,
  type TicketEmailRegistration,
} from '../../../../utils/ticket-send'

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  date_of_birth: string | null
  branch: string | null
  guardian: string | null
  gender: string | null
  address_house_number: string | null
  address_street: string | null
  address_lga: string | null
  address_city: string | null
  address_state: string | null
  address_country: string | null
  profile_verified_at: string | null
}

interface EventRow {
  id: string
  title: string
  status: string
  registration_open: boolean | null
  registration_visibility: string | null
  branch: string | null
  capacity: number | null
  start_at: string
  end_at: string | null
  location: string | null
  address: string | null
}

interface RegistrationRow {
  id: string
  ticket_code: string | null
  registration_status: string
  event: string
}

function ageFromDob(value: string | null): number | null {
  if (!value) return null
  const born = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(born.getTime())) return null
  const now = new Date()
  let age = now.getUTCFullYear() - born.getUTCFullYear()
  const month = now.getUTCMonth() - born.getUTCMonth()
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1
  return age >= 0 && age <= 120 ? age : null
}

function ageGroup(age: number): 'child' | 'teen' | 'youth' | 'adult' {
  if (age < 13) return 'child'
  if (age < 18) return 'teen'
  if (age <= 35) return 'youth'
  return 'adult'
}

/**
 * One-click member event registration (AFC-1355).
 *
 * A signed-in member already has a membership record, so the event step only
 * needs the event id. The endpoint reuses the person row, enforces the event's
 * public/open state, links the guardian for minors, and creates the same
 * registration row the public form would. The ticket Flow still owns the
 * ticket code; the confirmation email/WhatsApp are best-effort after the row
 * exists and never turn a successful seat into an error.
 */
export default defineEventHandler(async (event) => {
  const session = await readSession(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  }
  const personId = session.session.user.personId
  if (!personId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This account is not linked to a member record',
    })
  }
  const eventId = getRouterParam(event, 'id')
  if (!eventId)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The member registration service is not configured',
    })
  }

  const [personResponse, eventResponse] = await Promise.all([
    directusFetch<{ data: PersonRow }>(event, `/items/people/${personId}`, {
      accessToken: serverToken,
      query: {
        fields:
          'id,first_name,last_name,email,phone,date_of_birth,branch,guardian,gender,address_house_number,address_street,address_lga,address_city,address_state,address_country,profile_verified_at',
      },
    }),
    directusFetch<{ data: EventRow }>(event, `/items/events/${eventId}`, {
      accessToken: serverToken,
      query: {
        fields:
          'id,title,status,registration_open,registration_visibility,branch,capacity,start_at,end_at,location,address',
      },
    }),
  ])
  const person = personResponse.data
  const eventRow = eventResponse.data
  if (!person) {
    throw createError({ statusCode: 404, statusMessage: 'Member record not found' })
  }
  const missing = missingProfileFields(person as unknown as Record<string, unknown>)
  if (missing.length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'Complete your profile before registering for an event. Your details are saved as you go.',
      data: {
        code: 'profile_incomplete',
        missing_fields: missing,
        profile_url: '/member/profile',
      },
    })
  }
  if (!eventRow || eventRow.registration_visibility !== 'public') {
    throw createError({ statusCode: 404, statusMessage: 'That event is not available' })
  }
  if (eventRow.status !== 'published' || eventRow.registration_open !== true) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Registration for that event is not open',
      data: { code: 'registration_closed' },
    })
  }

  const existing = await directusFetch<{ data: RegistrationRow[] }>(
    event,
    '/items/event_registrations',
    {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          event: { _eq: eventId },
          person: { _eq: personId },
          registration_status: { _nin: ['cancelled'] },
        }),
        fields: 'id,ticket_code,registration_status,event',
        limit: 1,
      },
    },
  )
  if (existing.data?.[0]) {
    return { data: { ...existing.data[0], already: true } }
  }

  if (eventRow.capacity !== null) {
    const occupied = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/event_registrations',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({
            event: { _eq: eventId },
            registration_status: { _in: ['pending', 'confirmed'] },
          }),
          fields: 'id',
          limit: -1,
        },
      },
    )
    if ((occupied.data?.length ?? 0) >= eventRow.capacity) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That event is full',
        data: { code: 'event_full' },
      })
    }
  }

  const age = ageFromDob(person.date_of_birth)
  const group = age === null ? 'unknown' : ageGroup(age)
  const minor = age !== null && age < 18
  let guardianName: string | null = null
  let guardianPhone: string | null = null
  let guardianEmail: string | null = null
  if (minor) {
    if (!person.guardian) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'A guardian must be linked to this member before the event registration can continue',
        data: { code: 'guardian_required' },
      })
    }
    const guardian = await directusFetch<{ data: PersonRow }>(
      event,
      `/items/people/${person.guardian}`,
      {
        accessToken: serverToken,
        query: { fields: 'id,first_name,last_name,email,phone' },
      },
    )
    const row = guardian.data
    guardianName = [row?.first_name, row?.last_name].filter(Boolean).join(' ') || null
    guardianPhone = row?.phone ?? null
    guardianEmail = row?.email ?? null
  }

  const name = `${person.first_name ?? ''} ${person.last_name ?? ''}`.trim()
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const idempotencyKey = `member:${personId}:${eventId}`
  let created: RegistrationRow
  try {
    const response = await directusFetch<{ data: RegistrationRow }>(
      event,
      '/items/event_registrations',
      {
        method: 'POST',
        accessToken: serverToken,
        body: {
          event: eventId,
          person: personId,
          registrant_first_name: person.first_name ?? name,
          registrant_last_name: person.last_name ?? '',
          email: person.email,
          phone: person.phone,
          date_of_birth: person.date_of_birth,
          age_group: group,
          branch: person.branch ?? eventRow.branch ?? null,
          guardian_name: guardianName,
          guardian_phone: guardianPhone,
          guardian_email: guardianEmail,
          guardian_consent: minor,
          consent_signed_at: new Date().toISOString(),
          medical_notes:
            typeof body.medical_notes === 'string' ? body.medical_notes : null,
          allergies: typeof body.allergies === 'string' ? body.allergies : null,
          emergency_contact_name:
            typeof body.emergency_contact_name === 'string'
              ? body.emergency_contact_name
              : null,
          emergency_contact_phone:
            typeof body.emergency_contact_phone === 'string'
              ? body.emergency_contact_phone
              : null,
          source: 'public_form',
          registration_status: 'pending',
          participant_category: 'participant',
          idempotency_key: idempotencyKey,
        },
      },
    )
    created = response.data
  } catch (error) {
    // A double-click races the unique (event, idempotency_key) index. Read the
    // row that won instead of creating a second place.
    const replay = await directusFetch<{ data: RegistrationRow[] }>(
      event,
      '/items/event_registrations',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({
            event: { _eq: eventId },
            idempotency_key: { _eq: idempotencyKey },
          }),
          fields: 'id,ticket_code,registration_status,event',
          limit: 1,
        },
      },
    ).catch(() => null)
    if (replay?.data?.[0]) return { data: { ...replay.data[0], already: true } }
    throw error
  }

  const ticketRow: TicketEmailRegistration = {
    id: created.id,
    ticket_code: created.ticket_code,
    registrant_first_name: person.first_name ?? name,
    registrant_last_name: person.last_name ?? '',
    email: person.email,
    phone: person.phone,
    registration_status: created.registration_status,
    event: eventId,
  }
  const ticketEvent: TicketEmailEvent = {
    id: eventRow.id,
    title: eventRow.title,
    start_at: eventRow.start_at,
    end_at: eventRow.end_at,
    address: eventRow.address ?? null,
    location: eventRow.location,
  }
  // Immediate team: assign before the sends so the ticket email + WhatsApp
  // name the team at once. Best-effort — the seat is already saved.
  try {
    const assigned = await assignImmediateTeam(event, {
      eventId,
      registrationId: created.id,
      gender: person.gender ?? null,
      serverToken,
    })
    if (assigned) ticketRow.team_name = assigned.teamName
  } catch {
    // Best-effort: the sends below still go out (email without team rather
    // than no email at all).
  }
  try {
    await sendTicketEmailDelivery(event, ticketRow, ticketEvent, {
      serverToken,
    })
  } catch {
    // The seat is saved; staff can resend from the registration list.
  }
  // The registration above already assigned a team, so the WhatsApp goes out
  // at once. Only an event with teams but a missed assignment holds.
  try {
    await sendTicketWhatsappDelivery(event, ticketRow, ticketEvent, {
      serverToken,
    })
  } catch (error) {
    // team_not_assigned (missed assignment) and channel gates stay skipped,
    // never a 500 over a good seat; the team notify resend carries it.
    const code = (error as { data?: { code?: string } })?.data?.code
    if (code && code !== 'team_not_assigned') {
      // Same best-effort contract as the email leg.
    }
  }

  return {
    data: {
      id: created.id,
      ticket_code: created.ticket_code,
      registration_status: created.registration_status,
      event: eventId,
      event_title: eventRow.title,
      event_start_at: eventRow.start_at,
      event_end_at: eventRow.end_at,
      event_location: eventRow.location,
      already: false,
    },
  }
})
