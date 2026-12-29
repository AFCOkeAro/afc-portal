import { createError, defineEventHandler, getQuery, setHeader } from 'h3'
import { directusFetch } from '../../utils/directus'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { verifySpeakerLink } from '../../utils/speaker-link'

interface EventRow {
  id: string
  slug: string | null
  title: string
  start_at: string
  end_at: string
  location: string | null
  address: string | null
  status: string
  visibility: string
  registration_open: boolean | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9-]{1,80}$/i

export function isPublicEvent(row: EventRow | undefined): row is EventRow {
  return Boolean(row && row.status === 'published' && row.visibility === 'public')
}

/**
 * GET /api/public/speaker-registration?event=<slug>&t=<token>
 *
 * Public facts for the private speaker form. The link token is required: a
 * bare event slug is not enough to reach this surface. Only published, public
 * events are served, and the response carries event copy only (never a
 * registrant row).
 */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const query = getQuery(event)
  const key = typeof query.event === 'string' ? query.event.trim() : ''
  const token = typeof query.t === 'string' ? query.t.trim() : ''
  if (!key || (!UUID.test(key) && !SLUG.test(key))) {
    throw createError({ statusCode: 400, statusMessage: 'A valid event is required' })
  }
  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      event.node.req.headers as Record<string, string | string[] | undefined>,
      event.node.req.socket?.remoteAddress,
      'speaker-context',
    ),
  )
  if (!limit.allowed) {
    setHeader(event, 'Retry-After', Math.max(1, Math.ceil(limit.retryAfterMs / 1000)))
    throw createError({ statusCode: 429, statusMessage: 'Try again shortly' })
  }

  const response = await directusFetch<{ data: EventRow[] }>(event, '/items/events', {
    query: {
      filter: UUID.test(key) ? { id: { _eq: key } } : { slug: { _eq: key } },
      limit: 1,
      fields:
        'id,slug,title,start_at,end_at,location,address,status,visibility,registration_open',
    },
  })
  const row = response.data?.[0]
  if (!isPublicEvent(row)) {
    throw createError({ statusCode: 404, statusMessage: 'That event was not found' })
  }
  const secret = String(useRuntimeConfig(event).sessionSecret ?? '')
  if (!verifySpeakerLink(row.id, token, secret)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This speaker link is not valid',
      data: { code: 'invalid_speaker_link' },
    })
  }
  setHeader(event, 'Cache-Control', 'no-store')
  return {
    data: {
      event: {
        id: row.id,
        slug: row.slug,
        title: row.title,
        start_at: row.start_at,
        end_at: row.end_at,
        location: row.location ?? '',
        address: row.address ?? '',
      },
      open: row.registration_open !== false,
    },
  }
})
