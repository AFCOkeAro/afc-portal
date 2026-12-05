import { createError, defineEventHandler, readBody } from 'h3'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../../utils/portal'
import {
  sendTicketEmailDelivery,
  sendTicketWhatsappDelivery,
} from '../../../../utils/ticket-send'
import type {
  TicketEmailEvent,
  TicketEmailRegistration,
} from '../../../../utils/ticket-send'

const CHANNELS = ['email', 'whatsapp', 'both'] as const
type Channel = (typeof CHANNELS)[number]

interface ChannelResult {
  status: 'sent' | 'failed'
  code?: string
  message?: string
  provider_reference?: string | null
  /** Numeric Meta error code on provider refusals (safe: a number carries no PII). */
  provider_code?: number | null
}

function failure(cause: unknown): ChannelResult {
  const error = cause as {
    statusMessage?: string
    message?: string
    data?: { code?: string }
  }
  return {
    status: 'failed',
    code: error?.data?.code ?? 'send_failed',
    message: error?.statusMessage ?? error?.message ?? 'The message could not be sent',
  }
}

/**
 * Human message for a WhatsApp provider refusal. The numeric Meta code is
 * appended when present so staff can quote it instead of retrying blindly:
 * 132000-series means the template parameters or approval do not match
 * what Meta approved, 131030 means the number is not on WhatsApp. The
 * provider's message text is never surfaced: it can echo the recipient or
 * the ticket preview.
 */
function whatsappFailureMessage(
  error: string | null,
  providerCode: number | null,
): string {
  const suffix = providerCode !== null ? ` (provider code ${providerCode})` : ''
  if (error === 'already_sent') return 'Already sent — not sent again'
  if (error === 'http_error' && providerCode !== null) {
    if (providerCode === 131030) return `That number is not on WhatsApp${suffix}`
    if (providerCode >= 132000 && providerCode < 133000)
      return `The message does not match the approved WhatsApp template${suffix} — check the template approval and try again`
    return `The provider did not accept the WhatsApp message${suffix}`
  }
  if (error === 'network_error') return 'The provider could not be reached — try again'
  return `The provider did not accept the WhatsApp message${suffix}`
}

/**
 * Staff resend of one registration's ticket (AFC-1352).
 *
 * This is the manual repair path for a confirmation the public hook missed.
 * It reads the stored row (never a request-supplied recipient), so staff can
 * resend to the email/phone on the registration but cannot redirect it. The
 * `event_registrations` update grant scopes the action to the caller's branch.
 *
 * A failed channel is reported per-channel rather than thrown for the whole
 * request: a bad email address must not prevent the WhatsApp ticket, and the
 * UI needs the real outcome for each.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_registrations', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A registration id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const channel = String(body.channel ?? 'both') as Channel
  if (!(CHANNELS as readonly string[]).includes(channel)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Channel must be email, whatsapp or both',
      data: { code: 'invalid_channel' },
    })
  }

  const registration = await findScopedItem<TicketEmailRegistration>(
    event,
    scope,
    'event_registrations',
    id,
    {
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
      ],
    },
  )
  const eventRow = await findScopedItem<TicketEmailEvent>(
    event,
    scope,
    'events',
    registration.event,
    {
      fields: ['id', 'title', 'start_at', 'end_at', 'location', 'address'],
      scope: eventScopeFilter(scope),
    },
  )

  const data: { email?: ChannelResult; whatsapp?: ChannelResult } = {}

  const commsServerToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (channel === 'email' || channel === 'both') {
    try {
      await sendTicketEmailDelivery(event, registration, eventRow, {
        serverToken: commsServerToken,
      })
      data.email = { status: 'sent' }
    } catch (cause) {
      data.email = failure(cause)
    }
  }

  if (channel === 'whatsapp' || channel === 'both') {
    try {
      const outcome = await sendTicketWhatsappDelivery(event, registration, eventRow, {
        serverToken: commsServerToken,
      })
      data.whatsapp = outcome.accepted
        ? { status: 'sent', provider_reference: outcome.providerReference }
        : {
            status: 'failed',
            code: outcome.error ?? 'whatsapp_failed',
            message: whatsappFailureMessage(outcome.error, outcome.providerCode),
            provider_code: outcome.providerCode,
          }
    } catch (cause) {
      data.whatsapp = failure(cause)
    }
  }

  console.info(
    JSON.stringify({
      event: 'ticket_resend',
      registration_id: registration.id,
      channel,
      email_status: data.email?.status ?? null,
      whatsapp_status: data.whatsapp?.status ?? null,
      whatsapp_code: data.whatsapp?.code ?? null,
      whatsapp_provider_code: data.whatsapp?.provider_code ?? null,
    }),
  )

  return {
    data,
    meta: {
      registration_id: registration.id,
      ticket_code: registration.ticket_code,
    },
  }
})
