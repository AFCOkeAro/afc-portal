import { createError, defineEventHandler, readBody, setHeader } from 'h3'
import { normalizePhoneE164 } from '@afc/shared'
import { logCommsSend } from '../../utils/communication-log'
import { directusFetch } from '../../utils/directus'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import {
  resolveWhatsappEnv,
  sendTicketWhatsappTemplate,
} from '../../utils/whatsapp-transport'

interface RegistrationRow {
  id: string
  ticket_code: string
  registrant_first_name: string
  registrant_last_name: string
  event: string
}

interface EventRow {
  id: string
  title: string
  start_at: string
  end_at: string
  location: string | null
}

interface TemplateRow {
  approval_status: string | null
  provider_template_id: string | null
  active: boolean | null
}

function formatEventDate(startAt: string, endAt: string): string {
  const start = new Date(startAt)
  const end = new Date(endAt)
  if (Number.isNaN(start.getTime())) return 'Date to be confirmed'
  const format = (date: Date) =>
    date.toLocaleDateString('en-NG', {
      timeZone: 'Africa/Lagos',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  if (Number.isNaN(end.getTime()) || format(start) === format(end)) return format(start)
  return `${format(start)} – ${format(end)}`
}

/**
 * Send a friend invitation through the church WhatsApp Cloud API.
 *
 * The ticket code is the bearer key, as with the other confirmation routes.
 * The inviter name is read from the registration, never the body. The
 * provider template is `afc_event_invite`; the route refuses to send unless
 * the message_templates row is approved and carries the provider template
 * name, so an unapproved template can never be used. The caller explicitly
 * selects the Cloud channel and confirms the friend's permission in the UI.
 */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const body = await readBody<Record<string, unknown>>(event)
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  const inviteeName =
    typeof body.invitee_name === 'string' ? body.invitee_name.trim() : ''
  const phone = normalizePhoneE164(
    typeof body.invitee_phone === 'string' ? body.invitee_phone : '',
  )

  if (!code || code.length > 64 || !/^[A-Za-z0-9._-]+$/.test(code)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid ticket code is required',
    })
  }
  if (!inviteeName || inviteeName.length > 120) {
    throw createError({
      statusCode: 400,
      statusMessage: "Enter your friend's name",
      data: { code: 'invalid_invitee_name' },
    })
  }
  if (!phone) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a valid WhatsApp number with country code',
      data: { code: 'invalid_invitee_phone' },
    })
  }

  const clientKey = resolveRateLimitKey(
    event.node.req.headers as Record<string, string | string[] | undefined>,
    event.node.req.socket?.remoteAddress,
    'ticket-whatsapp-invite',
  )
  const ipLimit = checkPublicRateLimit(clientKey)
  const codeLimit = checkPublicRateLimit(`ticket-whatsapp-invite:code:${code}`)
  if (!ipLimit.allowed || !codeLimit.allowed) {
    setHeader(
      event,
      'Retry-After',
      Math.max(
        1,
        Math.ceil(
          (ipLimit.allowed ? codeLimit.retryAfterMs : ipLimit.retryAfterMs) / 1000,
        ),
      ),
    )
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many invitations — try again shortly',
    })
  }

  const registrations = await directusFetch<{ data: RegistrationRow[] }>(
    event,
    '/items/event_registrations',
    {
      query: {
        filter: { ticket_code: { _eq: code } },
        limit: 1,
        fields: 'id,ticket_code,registrant_first_name,registrant_last_name,event',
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
    { query: { fields: 'id,title,start_at,end_at,location' } },
  )
  const eventRow = eventResponse.data
  if (!eventRow) {
    throw createError({ statusCode: 502, statusMessage: 'Event facts unavailable' })
  }

  const templateResponse = await directusFetch<{ data: TemplateRow[] }>(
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
  const template = templateResponse.data?.[0]
  if (
    !template?.active ||
    template.approval_status !== 'approved' ||
    !String(template.provider_template_id ?? '').trim()
  ) {
    throw createError({
      statusCode: 409,
      statusMessage: 'The church WhatsApp invitation template is not approved yet',
      data: { code: 'template_not_approved' },
    })
  }

  const env = resolveWhatsappEnv(useRuntimeConfig(event))
  if (!env) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Church WhatsApp is not configured',
      data: { code: 'whatsapp_unavailable' },
    })
  }

  const inviterName =
    `${registration.registrant_first_name} ${registration.registrant_last_name}`.trim()
  const outcome = await sendTicketWhatsappTemplate({
    env,
    sendKey: `invite:${registration.id}:${Date.now()}`,
    to: phone,
    templateName: String(template.provider_template_id).trim(),
    language: env.templateLang,
    components: [
      {
        type: 'body',
        parameters: [
          { type: 'text', text: inviteeName },
          { type: 'text', text: inviterName },
          { type: 'text', text: eventRow.title },
          {
            type: 'text',
            text: formatEventDate(eventRow.start_at, eventRow.end_at),
          },
          {
            type: 'text',
            text:
              eventRow.location ||
              'Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro',
          },
        ],
      },
    ],
  })

  const commsServerToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (commsServerToken) {
    await logCommsSend(event, commsServerToken, {
      channel: 'whatsapp',
      contact: phone,
      consentBasis: 'inviter_vouched',
      status: outcome.accepted ? 'sent' : 'failed',
      providerReference: outcome.providerReference,
      errorDetail: outcome.accepted ? null : (outcome.error ?? 'whatsapp_failed'),
      messageRef: String(template.provider_template_id).trim(),
      event: String(registration.event ?? ''),
    }).catch(() => null)
  }

  if (!outcome.accepted) {
    throw createError({
      statusCode: 502,
      statusMessage: 'The church WhatsApp invitation could not be sent',
      data: { code: outcome.error ?? 'whatsapp_failed' },
    })
  }

  return { data: { sent: true } }
})
