import {
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  requireZoneInScope,
  resolveBranch,
  scopeZoneIds,
  throwStoreUnavailable,
  zoneScopeFilter,
} from '../utils/portal'
import { resolvePeopleMap } from '../utils/youth-trackers'

export interface ConferenceCentreSummary {
  id: string
  name: string
  code: string
  zone: string | null
  branch: string | null
  status: string
  geo_lat: number | null
  geo_lng: number | null
  address: string | null
  location: string | null
  leader?: string | null
  leader_name?: string | null
}

/**
 * GET /api/conference-centres?zone=&branch=
 *
 * Hierarchy-scoped conference centre list (same contract as the BSC list,
 * which it mirrors field for field): area staff see all; zone staff see
 * their zone's centres; branch staff see their own branches' centres.
 * Requested values are intersected with the scope predicate (empty, never
 * foreign); an explicitly out-of-scope `zone` or `branch` is a 403
 * (fail-closed). Feeds the dashboard scope filter.
 */
export default defineEventHandler(async (event): Promise<ConferenceCentreSummary[]> => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'conference_centres', 'read')

  const query = getQuery(event)
  const zone =
    typeof query.zone === 'string' && query.zone.length > 0 ? query.zone : undefined
  const branch =
    typeof query.branch === 'string' && query.branch.length > 0 ? query.branch : undefined

  const visibleZones = scope.isArea ? [] : await scopeZoneIds(event, scope)
  requireZoneInScope(scope, zone, visibleZones)
  const resolvedBranch = branch ? resolveBranch(scope, branch) : undefined

  try {
    const result = await listItems<ConferenceCentreSummary>(
      event,
      scope,
      'conference_centres',
      {
        filter: mergeFilters(
          { status: { _eq: 'active' } },
          zone ? { zone: { _eq: zone } } : undefined,
          resolvedBranch ? { branch: { _eq: resolvedBranch } } : undefined,
          scope.isArea
            ? undefined
            : scope.zoneIds.length > 0
              ? zoneScopeFilter(scope)
              : { branch: { _in: scope.branchIds } },
        ),
        fields: [
          'id',
          'name',
          'code',
          'zone',
          'branch',
          'status',
          'geo_lat',
          'geo_lng',
          'address',
          'location',
        ],
        sort: 'name',
        limit: -1,
      },
    )
    const names = await resolvePeopleMap(
      event,
      scope,
      result.data.map((row) => (row.leader ? String(row.leader) : '')).filter(Boolean),
    )
    return result.data.map((row) => ({
      ...row,
      id: String(row.id),
      leader_name: row.leader ? (names.get(String(row.leader))?.name ?? null) : null,
    }))
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'conference_centre_store', '0002')
  }
})
