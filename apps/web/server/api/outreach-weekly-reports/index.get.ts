import {
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../utils/portal'

/** Shared enrichment for weekly outreach reports. */
export async function enrichOutreachWeeklyReports(
  event: Parameters<typeof listItems>[0],
  scope: Awaited<ReturnType<typeof getPortalScope>>,
  rows: Array<Record<string, unknown>>,
) {
  const locationIds = [
    ...new Set(
      rows.map((row) => String(row.location ?? '')).filter((value) => value.length > 0),
    ),
  ]
  const branchIds = [
    ...new Set(
      rows.map((row) => String(row.branch ?? '')).filter((value) => value.length > 0),
    ),
  ]
  const personIds = [
    ...new Set(
      rows
        .map((row) => String(row.secretary_person ?? ''))
        .filter((value) => value.length > 0),
    ),
  ]
  const [locations, branches, people] = await Promise.all([
    locationIds.length
      ? listItems<{ id: string; name: string; category: string; branch?: string | null }>(
          event,
          scope,
          'outreach_locations',
          {
            filter: { id: { _in: locationIds } },
            fields: ['id', 'name', 'category', 'branch'],
            limit: -1,
          },
        ).catch(() => ({
          data: [] as Array<{
            id: string
            name: string
            category: string
            branch?: string | null
          }>,
        }))
      : {
          data: [] as Array<{
            id: string
            name: string
            category: string
            branch?: string | null
          }>,
        },
    branchIds.length
      ? listItems<{ id: string; name: string }>(event, scope, 'branches', {
          filter: { id: { _in: branchIds } },
          fields: ['id', 'name'],
          limit: -1,
        }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
      : { data: [] as Array<{ id: string; name: string }> },
    personIds.length
      ? listItems<{
          id: string
          first_name?: string | null
          last_name?: string | null
          preferred_name?: string | null
        }>(event, scope, 'people', {
          filter: { id: { _in: personIds } },
          fields: ['id', 'first_name', 'last_name', 'preferred_name'],
          limit: -1,
        }).catch(() => ({
          data: [] as Array<{
            id: string
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
          }>,
        }))
      : {
          data: [] as Array<{
            id: string
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
          }>,
        },
  ])
  const locationMap = new Map(locations.data.map((row) => [String(row.id), row]))
  const branchMap = new Map(branches.data.map((row) => [String(row.id), row.name]))
  const personMap = new Map(
    people.data.map((row) => [
      String(row.id),
      String(row.preferred_name ?? '').trim() ||
        `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim() ||
        'Secretary',
    ]),
  )
  return rows.map((row) => {
    const location = row.location ? locationMap.get(String(row.location)) : null
    return {
      ...row,
      location_name: location?.name ?? 'Unknown school',
      location_category: location?.category ?? null,
      branch_name: row.branch ? (branchMap.get(String(row.branch)) ?? null) : null,
      secretary_name:
        (row.secretary_person
          ? (personMap.get(String(row.secretary_person)) ?? null)
          : null) ?? (row.secretary_name ? String(row.secretary_name) : null),
    }
  })
}

/** GET /api/outreach-weekly-reports — scoped secretary weekly reports. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'outreach_weekly_reports', 'read')
  const query = getQuery(event)
  const branch = typeof query.branch === 'string' && query.branch ? query.branch : null
  const zone = typeof query.zone === 'string' && query.zone ? query.zone : null
  const location =
    typeof query.location === 'string' && query.location ? query.location : null
  const weekStart =
    typeof query.week_start === 'string' && query.week_start ? query.week_start : null
  const dateFrom =
    typeof query.date_from === 'string' && query.date_from ? query.date_from : null
  const dateTo = typeof query.date_to === 'string' && query.date_to ? query.date_to : null
  const secretary =
    typeof query.secretary_person === 'string' && query.secretary_person
      ? query.secretary_person
      : null
  try {
    const res = await listItems<Record<string, unknown>>(
      event,
      scope,
      'outreach_weekly_reports',
      {
        filter: mergeFilters(
          branch ? { branch: { _eq: branch } } : undefined,
          zone ? { zone: { _eq: zone } } : undefined,
          location ? { location: { _eq: location } } : undefined,
          weekStart ? { week_start: { _eq: weekStart } } : undefined,
          dateFrom ? { week_start: { _gte: dateFrom } } : undefined,
          dateTo ? { week_start: { _lte: dateTo } } : undefined,
          secretary ? { secretary_person: { _eq: secretary } } : undefined,
          scopeFilter(scope),
        ),
        fields: [
          'id',
          'location',
          'branch',
          'zone',
          'secretary_person',
          'secretary_name',
          'week_start',
          'visited',
          'nothing_to_report',
          'challenges',
          'victories',
          'notes',
          'submitted_by',
          'created_at',
          'updated_at',
        ],
        sort: '-week_start,-updated_at',
        limit: Math.min(500, Math.max(1, Number(query.limit) || 200)),
      },
    )
    const data = await enrichOutreachWeeklyReports(event, scope, res.data)
    return { data, meta: { total: data.length } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_weekly_report_store', '0291')
  }
})
