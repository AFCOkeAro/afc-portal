import { directusFetch } from '../utils/directus'
import { readSession } from '../utils/session'
import { userStaffRoles } from '@afc/shared'
import { canAccessPrivateEvent } from '../utils/event-access'

/**
 * Private events (0183) — guard every staff /api/events/:id route.
 *
 * The event list and detail route also enforce this; this middleware closes
 * the long tail of per-event endpoints (registrations, expenses, schedules,
 * reports, etc.) so an unselected role cannot read or mutate a private event
 * by calling a sub-route directly. Fail-closed only for resolved private
 * events; missing rows stay with the route's own 404 handling.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default defineEventHandler(async (event) => {
  const path = String(event.path ?? '').split('?')[0] ?? ''
  const match = /^\/api\/events\/([^/]+)(?:\/|$)/.exec(path)
  if (!match) return
  const eventId = decodeURIComponent(match[1] ?? '')
  if (!UUID_PATTERN.test(eventId)) return
  const session = await readSession(event)
  if (!session) return
  const roles = userStaffRoles(session.session.user).map(String)
  if (roles.includes('super_admin')) return
  try {
    const res = await directusFetch<{
      data: { id?: string; is_private?: unknown; private_roles?: unknown }
    }>(event, `/items/events/${eventId}`, {
      query: { fields: 'id,is_private,private_roles' },
    })
    const row = res.data
    const eligible =
      row && roles.some((candidate) => canAccessPrivateEvent(candidate as never, row))
    if (row && !eligible) {
      throw createError({
        statusCode: 403,
        statusMessage: 'This private event is restricted to selected roles',
        data: { code: 'event_private_forbidden' },
      })
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 403) throw error
    // Missing events/upstream failures stay with the route's own response.
  }
})
