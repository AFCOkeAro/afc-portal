import {
  contactMatchesRegistration,
  resolveResendEligibility,
  suppressionHashesFor,
} from '../../../../utils/communication-resend'
import type { CommsLogConsentBasis } from '../../../../utils/communication-log'
import { directusFetch } from '../../../../utils/directus'
import { HARDENING_COLLECTIONS } from '../../../../utils/hardening'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../../utils/portal'
import {
  sendTicketEmailDelivery,
  sendTicketWhatsappDelivery,
  type TicketEmailEvent,
  type TicketEmailRegistration,
} from '../../../../utils/ticket-send'

/**
 * POST /api/communications/recipients/:id/resend — retry one failed send.
 *
 * A failed row may be retried exactly where it failed: the same channel,
 * the same contact, never redirected. Only ticket sends are replayable —
 * the registration row carries every input the original send needed, so
 * the retry re-runs the same delivery path (not a reconstruction).
 * Campaign, invite, welcome and birthday rows fail closed with a named
 * reason instead of an invented message.
 *
 * Guards, in order: failed rows only; a matching active registration on
 * the row's event; no opt-out since the failure; no successful send since
 * the failure. A successful retry writes a fresh history row through the
 * delivery path itself, so the audit trail shows the retry as its own send
 * and the original failed row stays untouched.
 *
 * Event resolution (same-event only): the communication header's event FK
 * first (the event the failure was logged against), else the matching
 * invite-linked event for the row's contact, else fail closed. A search
 * across every event would let a stale contact match a different event's
 * seat, so the resend replays onto the same event it failed for — or not
 * at all.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'communications', 'create')
  requireCan(scope, 'event_registrations', 'read')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A recipient id is required' })
  }

  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The messaging service is not configured',
      data: { code: 'messaging_unavailable' },
    })
  }

  const row = await findScopedItem<{
    id: string
    communication: string | null
    channel: string | null
    contact_value: string | null
    contact_hash: string | null
    status: string | null
    consent_basis: string | null
    message_rendered: string | null
  }>(event, scope, 'communication_recipients', id, {
    fields: [
      'id',
      'communication',
      'channel',
      'contact_value',
      'contact_hash',
      'status',
      'consent_basis',
      'message_rendered',
    ],
  })
  if (row.status !== 'failed') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only failed sends can be retried',
      data: { code: 'not_failed' },
    })
  }
  if (row.channel !== 'whatsapp' && row.channel !== 'email') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only WhatsApp and email tickets can be retried from history',
      data: { code: 'resend_not_supported' },
    })
  }
  const channel = row.channel
  const contact = String(row.contact_value ?? '').trim()
  if (!contact) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This row has no contact to resend to',
      data: { code: 'no_matching_registration' },
    })
  }
  if (!row.communication) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This send has no linked message to retry',
      data: { code: 'resend_not_supported' },
    })
  }
  const communication = await findScopedItem<{
    id: string
    event: string | null
    event_invite: string | null
  }>(event, scope, 'communications', String(row.communication), {
    fields: ['id', 'event', 'event_invite'],
  })
  let eventId = communication.event ? String(communication.event) : null
  // Fallback: ticket-table invites carry event_invite + recipient contact,
  // so the event the recipient row belongs to is recoverable even when the
  // header's event FK was not stamped at log time.
  if (!eventId && communication.event_invite) {
    const invite = await findScopedItem<{ event: string | null }>(
      event,
      scope,
      'event_invites',
      String(communication.event_invite),
      { fields: ['event'] },
    ).catch(() => null)
    if (invite?.event) eventId = String(invite.event)
  }
  if (!eventId) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'This failed send is not linked to an event, so it cannot be retried. Re-send it from the event page instead.',
      data: { code: 'no_matching_registration' },
    })
  }

  // The registration carrying the ticket: same event, same contact. Email
  // matches case-insensitively; phones match across national and
  // international spellings. No match, no resend — never a redirected one.
  let registration: TicketEmailRegistration | null = null
  if (contact.includes('@')) {
    const found = await listItems<TicketEmailRegistration>(
      event,
      scope,
      'event_registrations',
      {
        filter: { event: { _eq: eventId }, email: { _eq: contact.toLowerCase() } },
        fields: [
          'id',
          'ticket_code',
          'registrant_first_name',
          'registrant_last_name',
          'email',
          'phone',
          'registration_status',
          'event',
          'ticket_email_sent_at',
          'ticket_whatsapp_sent_at',
        ],
        limit: 3,
      },
    ).catch(() => null)
    const hit = (found?.data ?? []).find((candidate) =>
      contactMatchesRegistration(contact, {
        email: candidate.email,
        phone: candidate.phone,
      }),
    )
    if (hit) registration = hit
  } else {
    const digits = contact.replace(/\D/g, '')
    const variants = [...new Set([contact, `+${digits}`, digits])].filter(Boolean)
    const found = await listItems<TicketEmailRegistration>(
      event,
      scope,
      'event_registrations',
      {
        filter: { event: { _eq: eventId }, phone: { _in: variants } },
        fields: [
          'id',
          'ticket_code',
          'registrant_first_name',
          'registrant_last_name',
          'email',
          'phone',
          'registration_status',
          'event',
          'ticket_email_sent_at',
          'ticket_whatsapp_sent_at',
        ],
        limit: 5,
      },
    ).catch(() => null)
    const hit = (found?.data ?? []).find((candidate) =>
      contactMatchesRegistration(contact, {
        email: candidate.email,
        phone: candidate.phone,
      }),
    )
    if (hit) registration = hit
  }
  if (!registration) {
    throw createError({
      statusCode: 409,
      statusMessage: 'No matching event registration to resend to',
      data: { code: 'no_matching_registration' },
    })
  }
  if (
    registration.registration_status === 'cancelled' ||
    registration.registration_status === 'no_show'
  ) {
    throw createError({
      statusCode: 409,
      statusMessage: 'The registration is no longer active',
      data: { code: 'registration_cancelled' },
    })
  }

  // Opt-out re-check: the failure predates this decision, and a STOP since
  // then must hold. The row's own hash plus the deterministic writer hashes
  // cover every hash this repo writes; a lookup failure fails closed.
  const hashes = [
    ...(typeof row.contact_hash === 'string' && row.contact_hash !== ''
      ? [row.contact_hash]
      : []),
    ...suppressionHashesFor(contact),
  ]
  let suppressed: boolean
  try {
    const hits = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      `/items/${HARDENING_COLLECTIONS.suppressions}`,
      {
        accessToken: serverToken,
        query: {
          filter: {
            contact_hash: { _in: hashes },
            channel: { _in: [channel, 'all'] },
          },
          fields: 'id',
          limit: 1,
        },
      },
    )
    suppressed = (hits.data ?? []).length > 0
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: 'The opt-out check is unavailable — try again shortly',
      data: { code: 'suppression_lookup_failed' },
    })
  }

  const alreadySent =
    channel === 'whatsapp'
      ? Boolean(registration.ticket_whatsapp_sent_at)
      : Boolean(registration.ticket_email_sent_at)
  const eligibility = resolveResendEligibility({
    status: row.status,
    hasRegistration: true,
    registrationActive: true,
    alreadySent,
    suppressed,
  })
  if (!eligibility.ok) {
    throw createError({
      statusCode: 409,
      statusMessage: eligibility.message ?? 'This send cannot be retried',
      data: { code: eligibility.code ?? 'not_failed' },
    })
  }

  const eventRow = await findScopedItem<TicketEmailEvent>(
    event,
    scope,
    'events',
    eventId,
    {
      fields: ['id', 'title', 'start_at', 'end_at', 'location', 'address'],
      scope: eventScopeFilter(scope),
    },
  )
  const consentBasis = ((): CommsLogConsentBasis => {
    const basis = String(row.consent_basis ?? '')
    return basis === 'explicit_opt_in' ||
      basis === 'guardian' ||
      basis === 'legitimate_interest' ||
      basis === 'inviter_vouched'
      ? basis
      : 'legitimate_interest'
  })()
  const logComms = {
    serverToken,
    consentBasis,
    messageRef:
      typeof row.message_rendered === 'string' ? row.message_rendered : undefined,
  }
  if (channel === 'whatsapp') {
    const outcome = await sendTicketWhatsappDelivery(
      event,
      registration,
      eventRow,
      logComms,
    )
    if (!outcome.accepted) {
      if (outcome.error === 'already_sent') {
        throw createError({
          statusCode: 409,
          statusMessage: 'The ticket has been sent since the failure',
          data: { code: 'already_sent' },
        })
      }
      throw createError({
        statusCode: 502,
        statusMessage:
          'The WhatsApp resend was not accepted — the retry is logged in history',
        data: {
          code: outcome.error ?? 'whatsapp_failed',
          providerCode: outcome.providerCode ?? null,
        },
      })
    }
    return {
      data: {
        resent: true,
        channel: 'whatsapp' as const,
        registration_id: registration.id,
        provider_reference: outcome.providerReference,
      },
    }
  }
  try {
    await sendTicketEmailDelivery(event, registration, eventRow, logComms)
  } catch (cause) {
    const details = cause as {
      statusCode?: number
      statusMessage?: string
      data?: Record<string, unknown>
    }
    throw createError({
      statusCode: details?.statusCode === 409 ? 409 : 502,
      statusMessage:
        typeof details?.statusMessage === 'string'
          ? details.statusMessage
          : 'The email resend failed — the retry is logged in history',
      data: details?.data ?? { code: 'email_failed' },
    })
  }
  return {
    data: { resent: true, channel: 'email' as const, registration_id: registration.id },
  }
})
