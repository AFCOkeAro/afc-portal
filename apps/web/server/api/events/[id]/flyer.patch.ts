import { createError } from 'h3'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  updateItem,
} from '../../../utils/portal'
import { requireEventArea } from '../../../utils/event-access'
import { flyerTemplateBytes, normalizeFlyerTemplate } from '../../../utils/flyer-template'

interface EventRow {
  id: string
  title: string
}

/**
 * PATCH /api/events/:id/flyer — save the admin flyer template (AFC-1345).
 *
 * Only the template fields are accepted; the unknown ones are dropped by the
 * normaliser. The background may be a resized data URL (the admin UI renders
 * the upload to 1080x1080 in the browser) or an https URL. A data URL over
 * ~2.5 MB is rejected rather than stored.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  if (!can(scope, 'events', 'update')) {
    await requireEventArea(event, scope, id, 'details', {
      collection: 'events',
      action: 'update',
    })
  }

  const row = await findScopedItem<EventRow>(event, scope, 'events', id, {
    fields: ['id', 'title'],
    scope: eventScopeFilter(scope),
  })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const flyer = normalizeFlyerTemplate(body, row.title)
  if (flyerTemplateBytes(flyer) > 2_600_000) {
    throw createError({
      statusCode: 413,
      statusMessage: 'The background image is too large — use an image under about 2 MB',
      data: {
        code: 'flyer_background_too_large',
        fields: { backgroundUrl: 'Too large' },
      },
    })
  }

  const updated = await updateItem<Record<string, unknown>>(event, scope, 'events', id, {
    flyer,
  })

  return {
    data: {
      flyer: normalizeFlyerTemplate(updated.flyer, row.title),
    },
  }
})
