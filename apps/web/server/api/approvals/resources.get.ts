import { canAccessPrivateEvent } from '../../utils/event-access'
import {
  eventScopeFilter,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../utils/portal'

const EVENT_FIELDS = [
  'id',
  'title',
  'start_at',
  'is_private',
  'private_roles',
  'visibility',
]
const RESOURCE_FIELDS = [
  'id',
  'event',
  'speaker_name_override',
  'title',
  'source_type',
  'kind',
  'session_id',
  'status',
  'visibility',
  'decided_by',
  'decided_at',
  'created_by',
  'created_at',
]

/**
 * GET /api/approvals/resources?status=all|pending|approved|rejected —
 * event participant resource queue for the central Approval Flow inbox.
 *
 * Reuses the event_resources update grant (the same gate as the event
 * resource approval route), limits events to the caller's scoped/visible
 * set and never returns another event's pending titles.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_resources', 'update')

  const query = getQuery(event)
  const status =
    typeof query.status === 'string' &&
    ['all', 'pending', 'approved', 'rejected'].includes(query.status)
      ? query.status
      : 'all'

  try {
    const eventRows = await listItems<Record<string, unknown>>(event, scope, 'events', {
      filter: eventScopeFilter(scope),
      fields: EVENT_FIELDS,
      limit: -1,
    })
    const events = new Map(
      eventRows.data
        .filter((row) => canAccessPrivateEvent(scope.role, row))
        .map((row) => [
          String(row.id),
          {
            title: String(row.title ?? '').trim() || 'Untitled event',
            start_at: row.start_at ? String(row.start_at) : null,
          },
        ]),
    )
    if (events.size === 0) return { data: [] }

    const result = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_resources',
      {
        filter: mergeFilters(
          { event: { _in: [...events.keys()] } },
          status === 'all' ? undefined : { status: { _eq: status } },
          scopeFilter(scope),
        ),
        fields: RESOURCE_FIELDS,
        sort: '-created_at',
        limit: 200,
      },
    )
    return {
      data: result.data.map((row) => {
        const eventId = String(row.event ?? '')
        return {
          ...row,
          id: String(row.id),
          event_title: events.get(eventId)?.title ?? 'Event',
          event_start_at: events.get(eventId)?.start_at ?? null,
        }
      }),
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'resource_store', '0054')
  }
})
