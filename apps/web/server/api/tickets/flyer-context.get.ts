import { createError, defineEventHandler, getQuery, setHeader } from 'h3'
import { directusFetch } from '../../utils/directus'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { normalizeFlyerTemplate } from '../../utils/flyer-template'

interface EventRow {
  id: string
  slug: string | null
  title: string
  start_at: string
  end_at: string
  location: string | null
  status: string
  visibility: string
  flyer: unknown
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9-]{1,80}$/i

/**
 * Public event facts for the standalone flyer page (no ticket code needed).
 *
 * Returns only published, public events and only the copy the flyer draws.
 * `open` is false after the event ends; the page then closes the creator while
 * the event facts remain readable. No registrant data is read.
 */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const raw = getQuery(event).event
  const key = typeof raw === 'string' ? raw.trim() : ''
  if (!key || (!UUID.test(key) && !SLUG.test(key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid event slug or id is required',
    })
  }

  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      event.node.req.headers as Record<string, string | string[] | undefined>,
      event.node.req.socket?.remoteAddress,
      'ticket-flyer-context',
    ),
  )
  if (!limit.allowed) {
    setHeader(event, 'Retry-After', Math.max(1, Math.ceil(limit.retryAfterMs / 1000)))
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many flyer lookups — try again shortly',
    })
  }

  const response = await directusFetch<{ data: EventRow[] }>(event, '/items/events', {
    query: {
      filter: UUID.test(key) ? { id: { _eq: key } } : { slug: { _eq: key } },
      limit: 1,
      fields: 'id,slug,title,start_at,end_at,location,status,visibility,flyer',
    },
  })
  const row = response.data?.[0]
  if (!row || row.status !== 'published' || row.visibility !== 'public') {
    throw createError({ statusCode: 404, statusMessage: 'That event was not found' })
  }

  const ended = new Date(row.end_at).getTime() < Date.now()
  setHeader(event, 'Cache-Control', 'public, max-age=60')
  return {
    data: {
      event: {
        id: row.id,
        slug: row.slug,
        title: row.title,
        start_at: row.start_at,
        end_at: row.end_at,
        location: row.location ?? '',
      },
      flyer: normalizeFlyerTemplate(row.flyer, row.title),
      open: !ended,
    },
  }
})
