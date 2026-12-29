import {
  branchNames,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../utils/portal'
import { buildBscEngagement, type CentreEngagement } from '../../utils/centre-engagement'

export interface BscDetail {
  id: string
  name: string
  code: string
  parent_branch: string
  parent_branch_name: string | null
  zone: string | null
  zone_name: string | null
  location: string | null
  address: string | null
  property_type: string | null
  year_founded: number | null
  history: string | null
  status: string
  leader: string | null
  leader_name: string | null
  geo_lat: number | null
  geo_lng: number | null
  engagement: CentreEngagement
}

/**
 * GET /api/bscs/:id — single Bible Study Centre profile (AFC-672 follow-up).
 *
 * Same scope contract as the list: area sees all; zone staff see their
 * zones' centres; branch staff see their own branches' centres. A missing
 * or out-of-scope id is a 404 (fail-closed, never foreign). Name enrichment
 * (branch / zone / leader) is best-effort: an unreadable register degrades
 * to null labels, never a 500.
 */
export default defineEventHandler(async (event): Promise<BscDetail> => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'bible_study_centres', 'read')
  const id = String(getRouterParam(event, 'id'))

  const predicate = scope.isArea
    ? undefined
    : scope.zoneIds.length > 0
      ? { zone: { _in: scope.zoneIds } }
      : { parent_branch: { _in: scope.branchIds } }
  let row: Record<string, unknown> | null = null
  try {
    row = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'bible_study_centres',
      id,
      { scope: mergeFilters(scopeFilter(scope), predicate) },
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'bsc_store', '0002')
  }
  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Bible Study Centre not found',
      data: { code: 'bsc_not_found' },
    })
  }

  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  const branchId = String(row.parent_branch ?? '')
  let zoneName: string | null = null
  const zoneId = row.zone != null ? String(row.zone) : null
  if (zoneId) {
    try {
      const zones = await listItems<{ id: string | number; name: string }>(
        event,
        scope,
        'zones',
        { filter: { id: { _eq: zoneId } }, fields: ['id', 'name'], limit: 1 },
      )
      zoneName = zones.data[0] ? String(zones.data[0].name) : null
    } catch {
      zoneName = null
    }
  }
  let leaderName: string | null = null
  if (row.leader != null && String(row.leader) !== '') {
    try {
      const people = await listItems<{ first_name: string; last_name: string }>(
        event,
        scope,
        'people',
        {
          filter: { id: { _eq: String(row.leader) } },
          fields: ['first_name', 'last_name'],
          limit: 1,
        },
      )
      const first = people.data[0]
      leaderName = first
        ? `${String(first.first_name ?? '')} ${String(first.last_name ?? '')}`.trim() ||
          null
        : null
    } catch {
      leaderName = null
    }
  }

  const engagement = await buildBscEngagement(event, scope, {
    bscId: id,
    parentBranchId: branchId || null,
  }).catch(() => ({
    avgAttendance: null,
    attendanceTotal: 0,
    frequency: 0,
    blessingsTotal: 0,
    newcomersTotal: 0,
    hasRecordedAttendance: false,
    trend: [],
  }))

  return {
    id: String(row.id),
    name: String(row.name),
    code: String(row.code),
    parent_branch: branchId,
    parent_branch_name: names.get(branchId) ?? null,
    zone: zoneId,
    zone_name: zoneName,
    location: (row.location as string | null) ?? null,
    address: (row.address as string | null) ?? null,
    property_type: (row.property_type as string | null) ?? null,
    year_founded: typeof row.year_founded === 'number' ? row.year_founded : null,
    history: (row.history as string | null) ?? null,
    status: String(row.status ?? 'active'),
    leader: row.leader != null ? String(row.leader) : null,
    leader_name: leaderName,
    geo_lat: typeof row.geo_lat === 'number' ? row.geo_lat : null,
    geo_lng: typeof row.geo_lng === 'number' ? row.geo_lng : null,
    engagement,
  }
})
