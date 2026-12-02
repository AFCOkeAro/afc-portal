import { createError, defineEventHandler, getHeader, getQuery, readRawBody } from 'h3'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { directusFetch } from '../../utils/directus'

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

interface MessageStatusValue {
  statuses?: MessageStatus[]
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
 * Meta WhatsApp webhook (POST) — template approval status.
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
