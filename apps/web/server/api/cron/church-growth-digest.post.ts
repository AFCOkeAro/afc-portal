import type { H3Event } from 'h3'
import {
  resolveGrowthDigestYears,
  sendGrowthDigest,
} from '../../utils/church-growth-digest'

function isLoopback(event: H3Event): boolean {
  const address = event.node.req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/**
 * POST /api/cron/church-growth-digest?dry=1&years=2023,2024,2025,2026
 *
 * Weekly Monday 06:00 Africa/Lagos Church growth digest to area, zone and
 * branch leaders by Telegram and email. Called by the host cron through the
 * container loopback or with the shared cron secret. Defaults to the latest
 * four complete calendar years. `dry=1` builds previews without sending.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const secret = String(config.cronSecret ?? '').trim()
  const supplied = String(getHeader(event, 'x-afc-cron-secret') ?? '').trim()
  if (!isLoopback(event) && (!secret || supplied !== secret)) {
    throw createError({ statusCode: 403, statusMessage: 'Cron access only' })
  }
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The growth digest store is not configured',
      data: { code: 'growth_digest_not_configured' },
    })
  }
  const query = getQuery(event) as Record<string, unknown>
  const years = resolveGrowthDigestYears(query)
  const dry = String(query.dry ?? '') === '1'
  try {
    const result = await sendGrowthDigest(event, {
      years,
      token: serverToken,
      dry,
    })
    return { data: result }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Could not send the church growth digest',
      data: { code: 'growth_digest_failed' },
    })
  }
})
