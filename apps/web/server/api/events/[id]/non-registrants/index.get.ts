import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
} from '../../../../utils/portal'

const PEOPLE_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'email',
  'phone',
] as const

const PREVIEW_LIMIT = 200

export interface NonRegistrantRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
}

/**
 * GET /api/events/:id/non-registrants — members missing from this event.
 *
 * The campaign audience for "members that have not registered for an event":
 * scoped active people with no event_registration for this event. Counts say
 * who is reachable per channel; the preview is capped so a large branch does
 * not ship a roster to the browser. The send route re-scopes every id, so the
 * preview can never widen the caller's branch.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')
  requireCan(scope, 'people', 'read')
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const found = await findScopedItem<{ id: string }>(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  }).catch(() => null)
  if (!found) throw createError({ statusCode: 404, statusMessage: 'Event not found' })

  const registrations = await listItems<{ person: string | null }>(
    event,
    scope,
    'event_registrations',
    {
      filter: { event: { _eq: found.id } },
      fields: ['person'],
      limit: -1,
    },
  )
  const registered = new Set(
    (registrations.data ?? [])
      .map((row: { person: string | null }) => (row.person ? String(row.person) : ''))
      .filter((value: string) => value !== ''),
  )

  const people = await listItems<NonRegistrantRow>(event, scope, 'people', {
    filter: mergeFilters(
      { status: { _eq: 'active' } },
      scopeFilter(scope),
      registered.size > 0 ? { id: { _nin: [...registered] } } : {},
    ),
    fields: [...PEOPLE_FIELDS],
    limit: PREVIEW_LIMIT,
  })
  const rows = (people.data ?? []).filter(
    (row: NonRegistrantRow) => !registered.has(String(row.id)),
  )

  return {
    data: {
      total: rows.length,
      with_email: rows.filter((row) => String(row.email ?? '').trim() !== '').length,
      with_phone: rows.filter((row) => String(row.phone ?? '').trim() !== '').length,
      truncated: (people.data ?? []).length >= PREVIEW_LIMIT,
      people: rows.map((row) => ({
        id: String(row.id),
        name:
          `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim() || 'Unnamed member',
        email: row.email ?? null,
        phone: row.phone ?? null,
      })),
    },
  }
})
