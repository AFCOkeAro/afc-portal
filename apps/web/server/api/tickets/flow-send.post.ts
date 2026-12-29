import { createError, defineEventHandler, getHeader, readBody } from 'h3'
import { directusFetch } from '../../utils/directus'
import { assignImmediateTeam } from '../../utils/immediate-team'
import { sendTicketEmailDelivery } from '../../utils/ticket-send'

interface RegistrationRow {
  id: string
  ticket_code: string | null
  registrant_first_name: string
  registrant_last_name: string
  email: string | null
  phone: string | null
  person: string | null
  team: string | null
  team_name?: string | null
  registration_status: string
  event: string
  ticket_email_sent_at: string | null
}

interface EventRow {
  id: string
  title: string
  start_at: string
  end_at: string
  location: string | null
}

/**
 * Flow-triggered ticket email (AFC-1250).
 *
 * The Directus Flow assigns `ticket_code`, then calls this route with the
 * registration id. The route reads the stored row (never a request-supplied
 * recipient), builds the QR PNG + .ics, sends via SMTP, and stamps
 * `ticket_email_sent_at` so a second call is `already_sent` (F1).
 *
 * QR: raw ticket_code exactly, matching TicketQr/KioskBadge and the check-in
 * scan path (no signing, no URL). It is inlined as a CID attachment so the
 * image renders without a remote-image fetch; the text code is the fallback.
 * .ics: attached, generated from the event row (no hardcoded dates), TZID
 * Africa/Lagos, organizer YDD Lagos North. DESCRIPTIONS carry name + code +
 * event facts only; no DOB, medical, allergies, or emergency contacts (F3).
 *
 * Auth: the Flow sends x-afc-flow-secret; the value is server-only env
 * (NUXT_TICKET_FLOW_SECRET), never in the client bundle or logs.
 */
export default defineEventHandler(async (event) => {
  const secret = String(process.env.NUXT_TICKET_FLOW_SECRET ?? '')
  if (!secret) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Ticket delivery is not configured',
      data: { code: 'ticket_delivery_unavailable' },
    })
  }
  if (getHeader(event, 'x-afc-flow-secret') !== secret) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      data: { code: 'unauthorized' },
    })
  }

  const body = (await readBody(event)) as Record<string, unknown> | null
  const registrationId = String(body?.registration_id ?? '').trim()
  if (!registrationId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A registration id is required',
      data: { code: 'registration_id_required' },
    })
  }

  const registrationResponse = await directusFetch<{ data: RegistrationRow }>(
    event,
    `/items/event_registrations/${registrationId}`,
    {
      query: {
        fields:
          'id,ticket_code,registrant_first_name,registrant_last_name,email,phone,person,team,registration_status,event,ticket_email_sent_at',
      },
    },
  )
  const row = registrationResponse.data
  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Registration not found' })
  }
  if (!row.ticket_code || row.ticket_code.trim() === '') {
    throw createError({
      statusCode: 409,
      statusMessage: 'The ticket code is not ready',
      data: { code: 'ticket_not_ready' },
    })
  }
  if (!row.email || row.email.trim() === '') {
    throw createError({
      statusCode: 409,
      statusMessage: 'No stored email for this registration',
      data: { code: 'missing_recipient' },
    })
  }
  if (row.ticket_email_sent_at) {
    return { status: 'already_sent' }
  }

  const eventResponse = await directusFetch<{ data: EventRow }>(
    event,
    `/items/events/${row.event}`,
    { query: { fields: 'id,title,start_at,end_at,location' } },
  )
  const eventRow = eventResponse.data
  if (!eventRow) {
    throw createError({ statusCode: 502, statusMessage: 'Event facts unavailable' })
  }

  // Immediate team: the Flow is the durable ticket-email path, so it assigns
  // as a safety net in case the create route's assignment did not land
  // (race, older row, staff API path). Best-effort — the email still sends.
  if (!row.team) {
    try {
      const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
      let gender: string | null = null
      if (row.person) {
        const person = await directusFetch<{ data: { gender: string | null } }>(
          event,
          `/items/people/${row.person}`,
          { accessToken: serverToken, query: { fields: 'gender' } },
        ).catch(() => null)
        gender = person?.data?.gender ?? null
      }
      const assigned = await assignImmediateTeam(event, {
        eventId: row.event,
        registrationId: row.id,
        gender,
        serverToken,
      })
      if (assigned) row.team_name = assigned.teamName
    } catch {
      // Best-effort: the ticket email still sends with the QR.
    }
  }

  await sendTicketEmailDelivery(event, row, eventRow)

  return { status: 'sent' }
})
