import { getPortalScope } from '../../../utils/portal'
import { loadAccommodation } from '../../../utils/accommodation'

/**
 * GET /api/events/:id/accommodation
 *
 * Rooms, occupancy and the unallocated list for a residential event. The
 * route reads with the server token but only after the same event-area gate
 * the registrations tab uses, so a branch/zone/completed area cannot read
 * another event's room roster.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  return { data: await loadAccommodation(event, scope, id) }
})
