import type { EventRow } from '../../../types/portal'
import {
  branchNames,
  eventScopeFilter,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  throwStoreUnavailable,
} from '../../utils/portal'
import { canAccessPrivateEvent } from '../../utils/event-access'

const EVENT_FIELDS = [
  'id',
  'title',
  'slug',
  'summary',
  'event_type',
  'event_mode',
  'meeting_link',
  'is_residential',
  'single_location',
  'branch',
  'start_at',
  'end_at',
  'location',
  'address',
  'capacity',
  'waitlist_enabled',
  'registration_open',
  'registration_opens_at',
  'registration_closes_at',
  'fee_amount',
  'payments_enabled',
  'currency',
  'requires_guardian_consent',
  'collect_medical',
  'age_min',
  'age_max',
  'visibility',
  'invite_a_friend_enabled',
  'is_private',
  'private_roles',
  'status',
  'series_id',
  'is_series',
  'recurrence',
  'recurrence_until',
  'registration_mode',
  'feedback_enabled',
  'feedback_whatsapp_mode',
]

interface RegistrationCountRow {
  event: string
  registration_status: string
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  const branch = typeof query.branch === 'string' ? query.branch : undefined
  const eventType = typeof query.event_type === 'string' ? query.event_type : undefined
  const status = typeof query.status === 'string' ? query.status : undefined
  const seriesId = typeof query.series_id === 'string' ? query.series_id : undefined
  const when = query.when === 'past' ? 'past' : query.when === 'all' ? 'all' : 'upcoming'
  const now = new Date().toISOString()

  // AFC-566: both reads hit 0021 collections. A missing table and a
  // missing read grant both arrive as DirectusAuthError — map to the named
  // store error, never a bare 500. Deliberate 4xx pass through untouched.
  let result: { data: EventRow[]; meta: { total: number; page: number; limit: number } }
  const counts = new Map<
    string,
    { registered: number; confirmed: number; attended: number }
  >()
  try {
    const allResult = await listItems<EventRow>(event, scope, 'events', {
      filter: mergeFilters(
        when === 'upcoming' ? { start_at: { _gte: now } } : undefined,
        when === 'past' ? { start_at: { _lt: now } } : undefined,
        branch ? { branch: { _eq: branch } } : undefined,
        eventType ? { event_type: { _eq: eventType } } : undefined,
        status ? { status: { _eq: status } } : undefined,
        seriesId ? { series_id: { _eq: seriesId } } : undefined,
        eventScopeFilter(scope),
      ),
      fields: EVENT_FIELDS,
      sort: when === 'past' ? '-start_at' : 'start_at',
      limit: -1,
      search: search || undefined,
    })
    const visibleRows = allResult.data.filter((row) =>
      canAccessPrivateEvent(scope.role, row as unknown as Record<string, unknown>),
    )
    const start = (page - 1) * limit
    result = {
      data: visibleRows.slice(start, start + limit),
      meta: { total: visibleRows.length, page, limit },
    }

    const ids = result.data.map((row) => String(row.id))
    if (ids.length > 0) {
      const registrations = await listItems<RegistrationCountRow>(
        event,
        scope,
        'event_registrations',
        {
          filter: { event: { _in: ids } },
          fields: ['event', 'registration_status'],
          limit: -1,
        },
      )
      for (const registration of registrations.data) {
        const key = String(registration.event)
        const row = counts.get(key) ?? { registered: 0, confirmed: 0, attended: 0 }
        if (registration.registration_status !== 'cancelled') row.registered += 1
        if (registration.registration_status === 'confirmed') row.confirmed += 1
        if (registration.registration_status === 'attended') row.attended += 1
        counts.set(key, row)
      }
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }

  const names = await branchNames(event, scope)
  const rows = result.data.map((row) => {
    const count = counts.get(String(row.id)) ?? {
      registered: 0,
      confirmed: 0,
      attended: 0,
    }
    return {
      ...row,
      id: String(row.id),
      branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
      registered_count: count.registered,
      confirmed_count: count.confirmed,
      attended_count: count.attended,
    }
  })

  return { data: rows, meta: result.meta }
})
