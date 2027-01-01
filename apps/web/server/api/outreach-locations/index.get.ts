import {
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../utils/portal'

const FIELDS = [
  'id',
  'branch',
  'zone',
  'name',
  'category',
  'address',
  'geo_lat',
  'geo_lng',
  'ownership',
  'contact_name',
  'contact_phone',
  'visiting_days',
  'status',
  'notes',
  'created_by',
  'created_at',
]

/**
 * GET /api/outreach-locations — AVS mission fields (AFC-841), scoped to
 * the caller's branch/zone. Branch + category filters feed the AVS page.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'outreach_locations', 'read')

  const query = getQuery(event)
  const branch = typeof query.branch === 'string' ? query.branch : undefined
  const category = typeof query.category === 'string' ? query.category : undefined
  const status =
    query.status === 'active' || query.status === 'inactive' ? query.status : undefined
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  try {
    const result = await listItems<Record<string, unknown>>(
      event,
      scope,
      'outreach_locations',
      {
        filter: mergeFilters(
          branch ? { branch: { _eq: branch } } : undefined,
          category ? { category: { _eq: category } } : undefined,
          status ? { status: { _eq: status } } : undefined,
          scopeFilter(scope),
        ),
        fields: FIELDS,
        sort: 'name',
        page: 1,
        limit: 500,
        search: search || undefined,
      },
    )
    const names = await branchNames(event, scope).catch(() => new Map<string, string>())
    const locationIds = result.data.map((row) => String(row.id))
    const links = locationIds.length
      ? await listItems<{ id: string; location: string | null; person: string | null }>(
          event,
          scope,
          'outreach_location_secretaries',
          {
            filter: { location: { _in: locationIds } },
            fields: ['id', 'location', 'person'],
            limit: -1,
          },
        ).catch(() => ({
          data: [] as Array<{
            id: string
            location: string | null
            person: string | null
          }>,
        }))
      : {
          data: [] as Array<{
            id: string
            location: string | null
            person: string | null
          }>,
        }
    const personIds = [
      ...new Set(
        links.data
          .map((row) => row.person)
          .filter(
            (value): value is string => typeof value === 'string' && value.length > 0,
          ),
      ),
    ]
    let personNames = new Map<string, string>()
    if (personIds.length > 0) {
      const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
        filter: { id: { _in: personIds } },
        fields: ['id', 'first_name', 'last_name', 'preferred_name'],
        limit: -1,
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
      personNames = new Map(
        people.data.map((row) => {
          const full =
            `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim()
          return [
            String(row.id),
            String(row.preferred_name ?? '').trim() || full || 'Unnamed member',
          ]
        }),
      )
    }
    const secretariesByLocation = new Map<
      string,
      Array<{ id: string; person: string | null; name: string | null }>
    >()
    for (const link of links.data) {
      if (!link.location) continue
      const locationId = String(link.location)
      const list = secretariesByLocation.get(locationId) ?? []
      list.push({
        id: String(link.id),
        person: link.person ? String(link.person) : null,
        name: link.person ? (personNames.get(String(link.person)) ?? 'Unknown') : null,
      })
      secretariesByLocation.set(locationId, list)
    }
    return {
      data: result.data.map((row) => ({
        ...row,
        branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
        secretaries: secretariesByLocation.get(String(row.id)) ?? [],
      })),
      meta: result.meta,
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_store', '0051')
  }
})
