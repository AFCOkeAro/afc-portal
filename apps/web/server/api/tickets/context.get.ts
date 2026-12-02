import { createError, defineEventHandler, getQuery, setHeader } from 'h3'
import { directusFetch } from '../../utils/directus'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { normalizeFlyerTemplate } from '../../utils/flyer-template'

interface RegistrationRow {
  id: string
  ticket_code: string
  registrant_first_name: string
  registrant_last_name: string
  registration_status: string | null
  event: string
}

interface InviteTemplateRow {
  approval_status: string | null
  provider_template_id: string | null
  active: boolean | null
}

interface EventRow {
  id: string
  slug: string | null
  title: string
  start_at: string
  end_at: string
  location: string | null
  flyer: unknown
}

async function whatsappInviteAvailable(event: Parameters<typeof directusFetch>[0]) {
  try {
    const response = await directusFetch<{ data: InviteTemplateRow[] }>(
      event,
      '/items/message_templates',
      {
        query: {
          filter: { key: { _eq: 'event_invite_wa' } },
          limit: 1,
          fields: 'approval_status,provider_template_id,active',
        },
      },
    )
    const template = response.data?.[0]
    return Boolean(
      template?.active &&
      template.approval_status === 'approved' &&
      String(template.provider_template_id ?? '').trim() !== '',
    )
  } catch {
    return false
  }
}

/**
 * Public confirmation context for one ticket code.
 *
 * The ticket code is the bearer secret already printed in the email/QR. This
 * route returns only what the confirmation page needs to draw the shareable
 * flyer, the calendar links and the inviter signature: the registrant's name,
 * the event facts and the registration status. No email, phone, DOB, medical
 * notes or guardian contact is read or returned.
 */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const raw = getQuery(event).code
  const code = typeof raw === 'string' ? raw.trim() : ''
  if (!code || code.length > 64 || !/^[A-Za-z0-9._-]+$/.test(code)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid ticket code is required',
    })
  }

  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      event.node.req.headers as Record<string, string | string[] | undefined>,
      event.node.req.socket?.remoteAddress,
      'ticket-context',
    ),
  )
  if (!limit.allowed) {
    setHeader(event, 'Retry-After', Math.max(1, Math.ceil(limit.retryAfterMs / 1000)))
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many confirmation lookups — try again shortly',
    })
  }

  const registrations = await directusFetch<{ data: RegistrationRow[] }>(
    event,
    '/items/event_registrations',
    {
      query: {
        filter: { ticket_code: { _eq: code } },
        limit: 1,
        fields:
          'id,ticket_code,registrant_first_name,registrant_last_name,registration_status,event',
      },
    },
  )
  const registration = registrations.data?.[0]
  if (!registration) {
    throw createError({ statusCode: 404, statusMessage: 'That ticket was not found' })
  }

  const eventResponse = await directusFetch<{ data: EventRow }>(
    event,
    `/items/events/${registration.event}`,
    { query: { fields: 'id,slug,title,start_at,end_at,location,flyer' } },
  )
  const eventRow = eventResponse.data
  if (!eventRow) {
    throw createError({ statusCode: 502, statusMessage: 'Event facts unavailable' })
  }

  setHeader(event, 'Cache-Control', 'private, max-age=0, no-store')
  return {
    data: {
      code: registration.ticket_code,
      status: registration.registration_status ?? 'pending',
      inviter_name:
        `${registration.registrant_first_name} ${registration.registrant_last_name}`.trim(),
      whatsapp_invite_available: await whatsappInviteAvailable(event),
      event: {
        slug: eventRow.slug ?? null,
        title: eventRow.title,
        start_at: eventRow.start_at,
        end_at: eventRow.end_at,
        location: eventRow.location ?? '',
      },
      flyer: normalizeFlyerTemplate(eventRow.flyer, eventRow.title),
    },
  }
})
