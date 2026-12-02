import { createError } from 'h3'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
} from '../../../utils/portal'
import { requireEventArea } from '../../../utils/event-access'
import { normalizeFlyerTemplate } from '../../../utils/flyer-template'

interface EventFlyerRow {
  id: string
  title: string
  start_at: string
  end_at: string
  location: string | null
  flyer: unknown
}

/**
 * GET /api/events/:id/flyer — the admin flyer template for one event.
 *
 * Requires the event update grant (or the event's details collaborator
 * area). Returns the stored template merged over the defaults, so the editor
 * always has a complete form.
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

  const row = await findScopedItem<EventFlyerRow>(event, scope, 'events', id, {
    fields: ['id', 'title', 'start_at', 'end_at', 'location', 'flyer'],
    scope: eventScopeFilter(scope),
  })

  return {
    data: {
      event: {
        id: row.id,
        title: row.title,
        start_at: row.start_at,
        end_at: row.end_at,
        location: row.location ?? '',
      },
      flyer: normalizeFlyerTemplate(row.flyer, row.title),
    },
  }
})
