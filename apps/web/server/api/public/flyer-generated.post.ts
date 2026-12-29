import { createError, defineEventHandler, readBody, setHeader } from 'h3'
import { directusFetch } from '../../utils/directus'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9-]{1,80}$/i
const CHANNELS = new Set([
  'download',
  'native',
  'whatsapp',
  'facebook',
  'x',
  'instagram',
  'tiktok',
  'linkedin',
  'telegram',
  'copy',
])

/**
 * POST /api/public/flyer-generated — one anonymous reach row.
 *
 * The confirmation page calls this when a registrant downloads or shares the
 * flyer. Nothing identifying the registrant is sent: event + channel only.
 * The event must be published and public, and the route is rate-limited.
 */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  // The confirmation page sends a CORS-safelisted text/plain body so a
  // cross-origin beacon does not trigger a preflight (the public routes have
  // no OPTIONS handler). Accept either the parsed object or the JSON string.
  const raw = await readBody<Record<string, unknown> | string>(event)
  let body: Record<string, unknown>
  try {
    body =
      typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : (raw ?? {})
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'A valid event is required' })
  }
  const key = String(body?.event ?? '').trim()
  const channel = String(body?.channel ?? 'download').trim()
  if (!key || (!UUID.test(key) && !SLUG.test(key)) || !CHANNELS.has(channel)) {
    throw createError({ statusCode: 400, statusMessage: 'A valid event is required' })
  }
  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      event.node.req.headers as Record<string, string | string[] | undefined>,
      event.node.req.socket?.remoteAddress,
      'flyer-generated',
    ),
  )
  if (!limit.allowed) {
    setHeader(event, 'Retry-After', Math.max(1, Math.ceil(limit.retryAfterMs / 1000)))
    throw createError({ statusCode: 429, statusMessage: 'Try again shortly' })
  }

  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) return { data: { recorded: false } }

  const response = await directusFetch<{
    data: Array<{ id: string; status: string; visibility: string }>
  }>(event, '/items/events', {
    query: {
      filter: UUID.test(key) ? { id: { _eq: key } } : { slug: { _eq: key } },
      limit: 1,
      fields: 'id,status,visibility',
    },
  })
  const row = response.data?.[0]
  if (!row || row.status !== 'published' || row.visibility !== 'public') {
    throw createError({ statusCode: 404, statusMessage: 'That event was not found' })
  }
  await directusFetch(event, '/items/event_flyer_generations', {
    method: 'POST',
    accessToken: serverToken,
    body: { event: row.id, channel },
  })
  return { data: { recorded: true } }
})
