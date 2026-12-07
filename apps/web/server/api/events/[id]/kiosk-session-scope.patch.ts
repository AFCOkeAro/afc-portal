import { z } from 'zod'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { requireEventArea } from '../../../utils/event-access'

const scopeSchema = z.object({
  kiosk_session_scope: z.enum(['today', 'today_or_upcoming', 'all_upcoming']),
})

/**
 * PATCH /api/events/:id/kiosk-session-scope — kiosk session-list scope.
 *
 * Tiny dedicated route (not part of the big event form): operators choose
 * how wide the kiosk picker is — today only, today else upcoming (default),
 * or all upcoming sessions. Gated on the events update grant (or a details
 * collaborator grant), validated by a narrow zod schema, stored via the
 * admin token so a missing staff-column grant cannot half-apply it.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  if (!can(scope, 'events', 'update')) {
    await requireEventArea(event, scope, id, 'details', {
      collection: 'events',
      action: 'update',
    })
  }

  const parsed = scopeSchema.safeParse(await readBody(event).catch(() => ({})))
  if (!parsed.success) throwValidation(parsed.error)

  try {
    await findScopedItem(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const updated = await directusFetch<{ data: { id: string; kiosk_session_scope: string } }>(
      event,
      `/items/events/${id}`,
      {
        method: 'PATCH',
        accessToken: await directusAdminToken(event),
        body: { kiosk_session_scope: parsed.data.kiosk_session_scope },
      },
    )
    return {
      data: {
        id: String(updated.data.id),
        kiosk_session_scope: updated.data.kiosk_session_scope,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
