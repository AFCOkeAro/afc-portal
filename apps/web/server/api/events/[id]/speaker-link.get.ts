import { useRuntimeConfig } from '#imports'
import { findScopedItem, getPortalScope, requireCan } from '../../../utils/portal'
import { signSpeakerLink } from '../../../utils/speaker-link'

/**
 * GET /api/events/:id/speaker-link — the private speaker-registration link.
 * Staff with speaker read access get a signed URL for this event. The token is
 * derived from the server-only session secret, so it cannot be minted client
 * side and is not stored anywhere.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_speakers', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const row = await findScopedItem<{ id: string; slug: string | null }>(
    event,
    scope,
    'events',
    id,
    { fields: ['id', 'slug'] },
  )
  const config = useRuntimeConfig(event)
  const secret = String(config.sessionSecret ?? '')
  if (!secret) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The speaker link is not configured',
      data: { code: 'speaker_link_unavailable' },
    })
  }
  const siteUrl = String(config.public?.siteUrl ?? '')
    .trim()
    .replace(/\/+$/, '')
  const slug = String(row.slug ?? '').trim() || String(row.id)
  const token = signSpeakerLink(String(row.id), secret)
  return {
    data: {
      url: `${siteUrl}/speaker/${encodeURIComponent(slug)}?t=${encodeURIComponent(token)}`,
    },
  }
})
