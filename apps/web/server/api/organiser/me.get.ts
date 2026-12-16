import { listOrganiserEvents } from '../../utils/organiser'

/**
 * GET /api/organiser/me — the signed-in account's organiser assignments.
 * Works for member accounts (no staff role) and staff accounts alike;
 * returns an empty list when the account is not on any event as an
 * organiser. Used by the login redirect, the member dashboard link and
 * the organiser workspace landing.
 */
export default defineEventHandler(async (event) => {
  const events = await listOrganiserEvents(event)
  return { data: { is_organiser: events.length > 0, events } }
})
