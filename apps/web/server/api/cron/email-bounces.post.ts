import type { H3Event } from 'h3'
import { syncEmailBounces } from '../../utils/email-bounces'

/**
 * POST /api/cron/email-bounces?dry=1&limit=250
 *
 * Polls the events@ mailbox "Failed Message" folder for new Mail Delivery
 * Subsystem bounces. A hard bounce flags the matching person account and
 * adds a communication_suppressions email row; mailbox-full and delay notices
 * are logged/ignored without suppressing. Loopback (host cron) or the shared
 * cron secret only.
 */
function isLoopback(event: H3Event): boolean {
  const address = event.node.req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const secret = String(config.cronSecret ?? '').trim()
  const supplied = String(getHeader(event, 'x-afc-cron-secret') ?? '').trim()
  if (!isLoopback(event) && (!secret || supplied !== secret)) {
    throw createError({ statusCode: 403, statusMessage: 'Cron access only' })
  }
  const query = getQuery(event)
  const dry = String(query.dry ?? '') === '1'
  const rawLimit = Number(query.limit ?? 250)
  const limit = Number.isFinite(rawLimit) ? rawLimit : 250
  const summary = await syncEmailBounces(event, { dry, limit })
  if (!summary.configured) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The bounce mailbox is not configured',
      data: { code: 'bounce_mailbox_unconfigured' },
    })
  }
  return { data: summary }
})
