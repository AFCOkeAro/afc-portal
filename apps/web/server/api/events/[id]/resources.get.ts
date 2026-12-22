import {
  can,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../../utils/portal'
import { resourceVisibleTo } from '../../../utils/resource-access'

const FIELDS = [
  'id',
  'event',
  'speaker',
  'speaker_name_override',
  'branch',
  'zone',
  'title',
  'source_type',
  'kind',
  'url',
  'file_id',
  'session_id',
  'status',
  'decided_by',
  'decided_at',
  'created_by',
  'created_at',
  'visibility',
  'allowed_roles',
]

/**
 * GET /api/events/:id/resources — the event library (AFC-844).
 *
 * Fail-closed display rule: without an explicit status the route answers
 * approved rows only (the Resources page). The pending queue needs
 * `?status=pending` AND the update grant — unapproved titles stay out of
 * the default response.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_resources', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const query = getQuery(event)
  const status = typeof query.status === 'string' ? query.status : ''
  const session = typeof query.session === 'string' ? query.session : ''
  try {
    await findScopedItem(event, scope, 'events', id, { fields: ['id'] })
    if (status !== '' && status !== 'approved') {
      requireCan(scope, 'event_resources', 'update')
    }
    const result = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_resources',
      {
        filter: mergeFilters(
          { event: { _eq: id } },
          status === '' ? { status: { _eq: 'approved' } } : { status: { _eq: status } },
          session === ''
            ? undefined
            : session === 'none'
              ? { session_id: { _is_null: true } }
              : { session_id: { _eq: session } },
          scopeFilter(scope),
        ),
        fields: FIELDS,
        sort: 'created_at',
        limit: 100,
      },
    )
    const canManage = can(scope, 'event_resources', 'update')
    const visibleRows = canManage
      ? result.data
      : result.data.filter((row) => resourceVisibleTo(row, scope.role, false))
    const sessionIds = [
      ...new Set(visibleRows.map((row) => row.session_id).filter(Boolean)),
    ]
    let sessionNames = new Map<string, string>()
    if (sessionIds.length > 0) {
      const sessions = await listItems<Record<string, unknown>>(
        event,
        scope,
        'attendance_sessions',
        {
          filter: { id: { _in: sessionIds } },
          fields: ['id', 'session_name', 'session_date'],
          limit: 100,
        },
      ).catch(() => ({ data: [] as Record<string, unknown>[] }))
      sessionNames = new Map(
        sessions.data.map((row: Record<string, unknown>) => [
          String(row.id),
          String(row.session_name ?? '') || String(row.session_date ?? 'Session'),
        ]),
      )
    }
    const speakerIds = [...new Set(visibleRows.map((row) => row.speaker).filter(Boolean))]
    let names = new Map<string, string>()
    if (speakerIds.length > 0) {
      const speakers = await listItems<Record<string, unknown>>(
        event,
        scope,
        'event_speakers',
        {
          filter: { id: { _in: speakerIds } },
          fields: ['id', 'person', 'external_name'],
          limit: 100,
        },
      ).catch(() => ({ data: [] as Record<string, unknown>[] }))
      const personIds = [
        ...new Set(speakers.data.map((row) => row.person).filter(Boolean)),
      ]
      let personNames = new Map<string, string>()
      if (personIds.length > 0) {
        const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
          filter: { id: { _in: personIds } },
          fields: ['id', 'first_name', 'last_name', 'preferred_name'],
          limit: 100,
        }).catch(() => ({ data: [] as Record<string, unknown>[] }))
        personNames = new Map(
          people.data.map((row: Record<string, unknown>) => {
            const full =
              `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim()
            return [
              String(row.id),
              String(row.preferred_name ?? '').trim() || full || 'Unnamed member',
            ]
          }),
        )
      }
      names = new Map(
        speakers.data.map((row: Record<string, unknown>) => [
          String(row.id),
          row.person
            ? (personNames.get(String(row.person)) ?? 'Unknown')
            : String(row.external_name ?? '') || 'Guest',
        ]),
      )
    }
    return {
      data: visibleRows.map((row) => {
        const override =
          typeof row.speaker_name_override === 'string'
            ? row.speaker_name_override.trim()
            : ''
        return {
          ...row,
          speaker_name:
            override ||
            (row.speaker ? (names.get(String(row.speaker)) ?? 'Unknown') : null),
          session_name: row.session_id
            ? (sessionNames.get(String(row.session_id)) ?? 'Session')
            : null,
        }
      }),
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'resource_store', '0054')
  }
})
