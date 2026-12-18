import { createError, defineEventHandler, getHeader, getQuery, readRawBody } from 'h3'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { directusFetch } from '../../utils/directus'
import { mayAdvanceReceipt, receiptPatchForStatus } from '../../utils/whatsapp-receipts'
import { recordWhatsappFeedbackReply } from '../../utils/event-feedback-whatsapp'

interface TemplateStatusValue {
  event?: string
  message_template_id?: string | number
  message_template_name?: string
  message_template_language?: string
  reason?: string
}

interface MessageStatus {
  id?: string
  status?: string
  timestamp?: string
  recipient_id?: string
  errors?: Array<{ code?: number | string; title?: string; message?: string }>
}

interface WebhookButton {
  payload?: string
  text?: string
}

interface WebhookInboundMessage {
  from?: string
  id?: string
  timestamp?: string
  type?: string
  button?: WebhookButton
  interactive?: {
    type?: string
    button_reply?: { id?: string; title?: string }
  }
  text?: { body?: string }
}

interface MessageStatusValue {
  statuses?: MessageStatus[]
  messages?: WebhookInboundMessage[]
  contacts?: Array<{ wa_id?: string }>
}

interface WebhookChange {
  field?: string
  value?: TemplateStatusValue & MessageStatusValue
}

interface WebhookEntry {
  id?: string
  changes?: WebhookChange[]
}

interface WebhookBody {
  object?: string
  entry?: WebhookEntry[]
}

async function recordDeliveryReceipt(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  status: MessageStatus,
): Promise<void> {
  const wamid = String(status.id ?? '').trim()
  const patch = receiptPatchForStatus(status.status)
  if (!wamid || !patch) return
  const error = status.errors?.[0]
  const errorDetail =
    patch.status === 'failed'
      ? `Meta ${String(error?.code ?? 'unknown')}: ${String(error?.title ?? 'delivery failed').slice(0, 120)}`
      : null
  const matches = await directusFetch<{
    data: Array<{
      id: string
      status: string
      channel: string
      contact_value: string | null
    }>
  }>(event, '/items/communication_recipients', {
    accessToken: serverToken,
    query: {
      filter: { provider_message_id: { _eq: wamid } },
      fields: 'id,status,channel,contact_value',
      limit: 10,
    },
  }).catch(() => null)
  const now = new Date().toISOString()
  let phoneDigits = ''
  for (const row of matches?.data ?? []) {
    if (!mayAdvanceReceipt(row.status, patch.status)) continue
    const body: Record<string, unknown> = { status: patch.status }
    if (patch.stampField) body[patch.stampField] = now
    if (errorDetail) body.error_detail = errorDetail
    await directusFetch(event, `/items/communication_recipients/${row.id}`, {
      method: 'PATCH',
      accessToken: serverToken,
      body,
    }).catch(() => null)
    // A delivery receipt proves the number is live: remember it on the
    // matching person row so the office stops guessing about dead phones.
    // Sent alone proves nothing (accepted by Meta, not the handset).
    if (
      row.channel === 'whatsapp' &&
      (patch.status === 'delivered' || patch.status === 'read') &&
      typeof row.contact_value === 'string'
    ) {
      const digits = row.contact_value.replace(/\D/g, '')
      if (digits.length >= 7 && digits.length > phoneDigits.length) phoneDigits = digits
    }
  }
  if (phoneDigits !== '') {
    await stampPhoneVerified(event, serverToken, phoneDigits, now).catch(() => null)
  }
  console.info(
    JSON.stringify({
      event: 'whatsapp_delivery_receipt',
      wamid,
      status: patch.status,
      provider_code: error?.code ?? null,
    }),
  )
}

/**
 * Stamp phone_verified_at on every person whose stored number is the
 * delivered one. Comparison is on the last 10 digits when both sides are
 * long enough (0803… vs +234803… are the same handset); shorter values
 * compare exactly so a short code never verifies a real number.
 */
async function stampPhoneVerified(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  digits: string,
  now: string,
): Promise<void> {
  const tail = digits.slice(-7)
  const rows = await directusFetch<{
    data: Array<{ id: string; phone: string | null }>
  }>(event, '/items/people', {
    accessToken: serverToken,
    query: {
      filter: { phone: { _icontains: tail } },
      fields: 'id,phone',
      limit: 20,
    },
  }).catch(() => null)
  const sameNumber = (stored: string | null): boolean => {
    const a = String(stored ?? '').replace(/\D/g, '')
    if (a === '' || a.length < 7) return false
    if (a.length >= 10 && digits.length >= 10) return a.slice(-10) === digits.slice(-10)
    return a === digits
  }
  const hits = (rows?.data ?? []).filter((row) => sameNumber(row.phone))
  for (const hit of hits) {
    await directusFetch(event, `/items/people/${hit.id}`, {
      method: 'PATCH',
      accessToken: serverToken,
      body: { phone_verified_at: now },
    }).catch(() => null)
  }
}

function signatureMatches(secret: string, raw: string, header: string): boolean {
  const expected = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`
  const given = header.trim()
  if (given.length !== expected.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}

function templatePatch(
  status: string,
): { approval_status?: string; active?: boolean } | null {
  switch (status) {
    case 'APPROVED':
      return { approval_status: 'approved', active: true }
    case 'PENDING':
    case 'IN_APPEAL':
      return { approval_status: 'pending_provider' }
    case 'REJECTED':
    case 'FLAGGED':
      return { approval_status: 'rejected' }
    case 'DISABLED':
    case 'PAUSED':
    case 'DELETED':
      return { active: false }
    default:
      return null
  }
}

/**
 * Meta WhatsApp webhook (POST) — template approval status + v6 "I Will
 * Attend" acknowledgements.
 *
 * Verification is fail-closed:
 *   1. When `NUXT_WHATSAPP_APP_SECRET` is set, the `X-Hub-Signature-256`
 *      HMAC over the raw body must match.
 *   2. Otherwise, the callback URL must carry `?token=<path token>` matching
 *      `NUXT_WHATSAPP_WEBHOOK_PATH_TOKEN`. This is the fallback until the Meta
 *      app secret is available in the deploy env; it is a shared secret in the
 *      webhook URL, not an unauthenticated endpoint.
 *
 * Only `message_template_status_update` events update the portal. The row is
 * matched by provider template name (or id) and channel whatsapp. Sends still
 * require `approval_status = approved`, a provider id and `active = true`, so
 * an unapproved or disabled template cannot send even if this write is wrong.
 *
 * Inbound `messages` entries carry v6 quick-reply taps: a button payload of
 * `ATTEND:<ticket>` stamps `attendance_ack_at/via` on that registration; a
 * tap that only echoes the button text is matched by sender phone to the
 * latest ticketed registration. Ack writes are best-effort intent signals —
 * the PATCH failure is logged, never thrown, and check-in still verifies
 * against the ticket code, not the ack.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const raw = (await readRawBody(event)) ?? ''
  const appSecret = String(config.whatsappAppSecret ?? '').trim()
  const pathToken = String(config.whatsappWebhookPathToken ?? '').trim()

  if (appSecret) {
    const header = getHeader(event, 'x-hub-signature-256') ?? ''
    if (!signatureMatches(appSecret, raw, header)) {
      throw createError({ statusCode: 403, statusMessage: 'Invalid signature' })
    }
  } else if (pathToken) {
    const supplied = String(getQuery(event).token ?? '')
    const a = Buffer.from(supplied)
    const b = Buffer.from(pathToken)
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
    }
  } else {
    throw createError({
      statusCode: 503,
      statusMessage: 'The WhatsApp webhook secret is not configured',
    })
  }

  let body: WebhookBody
  try {
    body = JSON.parse(raw) as WebhookBody
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' })
  }

  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The template store is not configured',
    })
  }

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      // Delivery receipts are logged without the recipient's phone. The
      // operator can correlate a wamid with the resend response, which is
      // enough to tell "accepted" from "delivered" or "failed".
      if (change.field === 'messages') {
        for (const status of change.value?.statuses ?? []) {
          const error = status.errors?.[0]
          console.info(
            JSON.stringify({
              event: 'whatsapp_message_status',
              wamid: status.id ?? null,
              status: status.status ?? null,
              error_code: error?.code ?? null,
              error_title: error?.title ?? null,
            }),
          )
          // Advance the logged recipient row (comms history): open/delivery
          // status lands here. Best-effort like everything else in this loop.
          try {
            await recordDeliveryReceipt(event, serverToken, status)
          } catch {
            console.info(
              JSON.stringify({ event: 'whatsapp_delivery_receipt', outcome: 'failed' }),
            )
          }
        }
        // v6 "I Will Attend" taps land here as button messages. The ack is
        // best-effort: a failed lookup or PATCH is logged, never thrown, so
        // Meta gets its fast 2xx either way.
        for (const inbound of change.value?.messages ?? []) {
          try {
            await recordAttendAck(event, serverToken, inbound)
          } catch {
            console.info(
              JSON.stringify({ event: 'whatsapp_attend_ack', outcome: 'failed' }),
            )
          }
          try {
            const feedback = await recordWhatsappFeedbackReply(
              event,
              serverToken,
              inbound,
            )
            if (feedback.outcome === 'recorded') {
              console.info(
                JSON.stringify({
                  event: 'whatsapp_feedback_reply',
                  outcome: 'recorded',
                  event_id: feedback.eventId ?? null,
                  registration_id: feedback.registrationId ?? null,
                }),
              )
            }
          } catch {
            console.info(
              JSON.stringify({ event: 'whatsapp_feedback_reply', outcome: 'failed' }),
            )
          }
        }
        continue
      }
      if (change.field !== 'message_template_status_update') continue
      const value = change.value
      if (!value?.event) continue
      const status = String(value.event).trim().toUpperCase()
      const patch = templatePatch(status)
      if (!patch) continue
      const name = String(value.message_template_name ?? '').trim()
      const providerId = String(value.message_template_id ?? '').trim()
      if (!name && !providerId) continue

      const filters: Record<string, unknown>[] = []
      if (name) filters.push({ provider_template_id: { _eq: name } })
      if (providerId) filters.push({ provider_template_id: { _eq: providerId } })
      const matches = await directusFetch<{ data: Array<{ id: string; key: string }> }>(
        event,
        '/items/message_templates',
        {
          accessToken: serverToken,
          query: {
            filter: {
              channel: { _eq: 'whatsapp' },
              ...(filters.length === 1 ? filters[0] : { _or: filters }),
            },
            fields: 'id,key',
            limit: 10,
          },
        },
      )
      for (const row of matches.data ?? []) {
        await directusFetch(event, `/items/message_templates/${row.id}`, {
          method: 'PATCH',
          accessToken: serverToken,
          body: patch,
        })
        console.info(
          JSON.stringify({
            event: 'whatsapp_template_status',
            template: name || providerId,
            status,
            mapped: patch,
            template_key: row.key,
          }),
        )
      }
    }
  }

  // Meta retries any non-2xx and expects a fast acknowledgement.
  return { received: true }
})

/**
 * Record a v6 "I Will Attend" tap. Prefers an explicit `ATTEND:<ticket>`
 * button payload (ticket → registration, exact); otherwise a tap that only
 * echoes the button text is matched by sender phone to the latest ticketed
 * registration. Logs the registration id and outcome only — never the phone
 * or the ticket code.
 */
async function recordAttendAck(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  inbound: WebhookInboundMessage,
): Promise<void> {
  const payload =
    inbound.button?.payload ??
    inbound.interactive?.button_reply?.id ??
    inbound.interactive?.button_reply?.title ??
    inbound.button?.text ??
    inbound.text?.body ??
    ''
  const text = String(payload).trim()
  if (text === '') return
  const isAttendTap = /^ATTEND:/i.test(text) || /^i\s+will\s+attend/i.test(text)
  if (!isAttendTap) return

  const code = text.replace(/^ATTEND:/i, '').trim()
  let registrationId: string | null
  if (code !== '' && !/^i\s+will\s+attend/i.test(text)) {
    const byTicket = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/event_registrations',
      {
        accessToken: serverToken,
        query: {
          filter: { ticket_code: { _eq: code } },
          fields: 'id',
          limit: 1,
        },
      },
    ).catch(() => null)
    registrationId = byTicket?.data?.[0]?.id ?? null
    if (!registrationId) {
      console.info(
        JSON.stringify({ event: 'whatsapp_attend_ack', outcome: 'unknown_ticket' }),
      )
      return
    }
  } else {
    const digits = String(inbound.from ?? '').replace(/\D/g, '')
    if (digits.length < 7) {
      console.info(
        JSON.stringify({ event: 'whatsapp_attend_ack', outcome: 'unknown_sender' }),
      )
      return
    }
    const national = digits.startsWith('234') ? `0${digits.slice(3)}` : digits
    const candidates = [digits, national, `+${digits}`, `+${national}`]
    const byPhone = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/event_registrations',
      {
        accessToken: serverToken,
        query: {
          filter: {
            phone: { _in: candidates },
            ticket_code: { _nnull: true },
          },
          sort: ['-created_at'],
          fields: 'id',
          limit: 1,
        },
      },
    ).catch(() => null)
    registrationId = byPhone?.data?.[0]?.id ?? null
    if (!registrationId) {
      console.info(
        JSON.stringify({ event: 'whatsapp_attend_ack', outcome: 'unknown_sender' }),
      )
      return
    }
  }
  await directusFetch(event, `/items/event_registrations/${registrationId}`, {
    method: 'PATCH',
    accessToken: serverToken,
    body: {
      attendance_ack_at: new Date().toISOString(),
      attendance_ack_via: 'whatsapp_button',
    },
  })
  console.info(
    JSON.stringify({
      event: 'whatsapp_attend_ack',
      outcome: 'recorded',
      registration_id: registrationId,
    }),
  )
}
