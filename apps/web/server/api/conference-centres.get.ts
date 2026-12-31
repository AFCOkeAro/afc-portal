import {
  branchNames,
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
  branches?: Array<{ id: string; name: string }>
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
          'leader',
          'avs_coordinator',
          'elementary_superintendent',
        ],
        sort: 'name',
        limit: -1,
      },
    )
    const branchNameMap = await branchNames(event, scope).catch(
      () => new Map<string, string>(),
    )
    const normName = (value: unknown) =>
      String(value ?? '')
        .trim()
        .toLowerCase()
    // Conference centre rows repeat per connected branch (30 rows / 11
    // centres). Return one canonical row per centre, preferring the row
    // anchored at the branch carrying the centre name (Oke Aro rather than
    // Olambe, Oke Oko rather than Orudu Agira). Connected branches ride along.
    const grouped = new Map<
      string,
      { row: ConferenceCentreSummary; branches: Array<{ id: string; name: string }> }
    >()
    for (const row of result.data) {
      const key = String(row.name ?? '')
        .trim()
        .toLowerCase()
      if (!key) continue
      const branchId = row.branch ? String(row.branch) : null
      const branchName = branchId ? (branchNameMap.get(branchId) ?? branchId) : ''
      const isAnchor = branchName !== '' && normName(branchName) === normName(row.name)
      const existing = grouped.get(key)
      if (!existing) {
        grouped.set(key, {
          row,
          branches: branchId ? [{ id: branchId, name: branchName }] : [],
        })
        continue
      }
      if (branchId && !existing.branches.some((entry) => entry.id === branchId)) {
        existing.branches.push({ id: branchId, name: branchName })
      }
      const existingName = existing.row.branch
        ? (branchNameMap.get(String(existing.row.branch)) ?? '')
        : ''
      if (
        isAnchor &&
        !(existingName !== '' && normName(existingName) === normName(existing.row.name))
      ) {
        existing.row = row
      }
    }
    const peopleMap = await resolvePeopleMap(
      event,
      scope,
      [...grouped.values()]
        .map((entry) => (entry.row.leader ? String(entry.row.leader) : ''))
        .filter(Boolean),
    )
    return (
      [...grouped.values()]
        // A conference centre only belongs to the branch that actually serves
        // as that centre (anchor branch name matches the centre name). Connected
        // branches remain listed under `branches` but never masquerade as the
        // centre itself.
        .filter(({ row, branches }) => {
          const rowBranchName = row.branch
            ? (branchNameMap.get(String(row.branch)) ?? '')
            : ''
          const hasAnchor = branches.some(
            (entry) => normName(entry.name) === normName(row.name),
          )
          return (
            hasAnchor ||
            (rowBranchName !== '' && normName(rowBranchName) === normName(row.name))
          )
        })
        .map(({ row, branches }) => {
          const anchorId = branches.find(
            (entry) => normName(entry.name) === normName(row.name),
          )?.id
          const ordered = [...branches].sort((a, b) => {
            if (a.id === anchorId) return -1
            if (b.id === anchorId) return 1
            return a.name.localeCompare(b.name)
          })
          return {
            ...row,
            id: String(row.id),
            leader_name: row.leader
              ? (peopleMap.get(String(row.leader))?.name ?? null)
              : null,
            branches: ordered,
          }
        })
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'conference_centre_store', '0002')
  }
})
