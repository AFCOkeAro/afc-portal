import {
  branchNames,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  zoneScopeFilter,
} from '../../utils/portal'
import {
  buildConferenceCentreEngagement,
  type CentreEngagement,
} from '../../utils/centre-engagement'

export interface ConferenceCentreDetail {
  id: string
  name: string
  code: string
  zone: string | null
  zone_name: string | null
  branch: string | null
  branch_name: string | null
  location: string | null
  address: string | null
  year_started: number | null
  status: string
  leader: string | null
  leader_name: string | null
  avs_coordinator: string | null
  avs_coordinator_name: string | null
  elementary_superintendent: string | null
  elementary_superintendent_name: string | null
  geo_lat: number | null
  geo_lng: number | null
  engagement: CentreEngagement
}

/**
 * GET /api/conference-centres/:id — single Conference Centre profile.
 *
 * Same scope contract as the list (mirrors bscs/[id]): area sees all; zone
 * staff see their zone's centres; branch staff see their own branches'
 * centres. Missing or out-of-scope id is a 404 (fail-closed). Name
 * enrichment is best-effort, never a 500. Coordinator columns (0142) are
 * read when present and ignored when the migration has not landed yet.
 */
async function personName(
  event: Parameters<typeof listItems>[0],
  scope: Parameters<typeof listItems>[1],
  personId: string,
): Promise<string | null> {
  try {
    const people = await listItems<{ first_name: string; last_name: string }>(
      event,
      scope,
      'people',
      {
        filter: { id: { _eq: personId } },
        fields: ['first_name', 'last_name'],
        limit: 1,
      },
    )
    const first = people.data[0]
    if (!first) return null
    const full =
      `${String(first.first_name ?? '')} ${String(first.last_name ?? '')}`.trim()
    return full === '' ? null : full
  } catch {
    return null
  }
}

export default defineEventHandler(async (event): Promise<ConferenceCentreDetail> => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'conference_centres', 'read')
  const id = String(getRouterParam(event, 'id'))

  const predicate = scope.isArea
    ? undefined
    : scope.zoneIds.length > 0
      ? zoneScopeFilter(scope)
      : { branch: { _in: scope.branchIds } }
  let row: Record<string, unknown> | null = null
  try {
    row = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'conference_centres',
      id,
      {
        fields: [
          'id',
          'name',
          'code',
          'zone',
          'branch',
          'location',
          'address',
          'year_started',
          'status',
          'leader',
          'avs_coordinator',
          'elementary_superintendent',
          'geo_lat',
          'geo_lng',
        ],
        scope: mergeFilters(scopeFilter(scope), predicate),
      },
    )
  } catch (error) {
    // A pre-0142 database has no coordinator columns: the field list above
    // is rejected, so retry with the original shape instead of 500ing.
    const withBaseFields = async (): Promise<Record<string, unknown> | null> =>
      findScopedItem<Record<string, unknown>>(event, scope, 'conference_centres', id, {
        fields: [
          'id',
          'name',
          'code',
          'zone',
          'branch',
          'location',
          'address',
          'year_started',
          'status',
          'leader',
          'geo_lat',
          'geo_lng',
        ],
        scope: mergeFilters(scopeFilter(scope), predicate),
      })
    try {
      row = await withBaseFields()
    } catch (retryError) {
      if ((retryError as { statusCode?: number })?.statusCode) throw retryError
      if ((error as { statusCode?: number })?.statusCode) throw error
      throwStoreUnavailable(error, 'conference_store', '0002')
    }
  }
  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Conference Centre not found',
      data: { code: 'conference_centre_not_found' },
    })
  }

  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  const branchId = row.branch != null ? String(row.branch) : null
  const zoneId = row.zone != null ? String(row.zone) : null
  let zoneName: string | null = null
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
  let branchAddress: string | null = null
  if (branchId) {
    try {
      const branchRows = await listItems<{ address: string | null }>(
        event,
        scope,
        'branches',
        {
          filter: { id: { _eq: branchId } },
          fields: ['address'],
          limit: 1,
        },
      )
      branchAddress = branchRows.data[0]?.address?.trim() || null
    } catch {
      branchAddress = null
    }
  }
  const storedAddress = (row.address as string | null)?.trim() || null
  const leaderId =
    row.leader != null && String(row.leader) !== '' ? String(row.leader) : null
  const avsId =
    row.avs_coordinator != null && String(row.avs_coordinator) !== ''
      ? String(row.avs_coordinator)
      : null
  const elemId =
    row.elementary_superintendent != null && String(row.elementary_superintendent) !== ''
      ? String(row.elementary_superintendent)
      : null

  let centreBranchIds: string[] = branchId ? [branchId] : []
  try {
    const sameCentre = await listItems<{ branch: string | null }>(
      event,
      scope,
      'conference_centres',
      {
        filter: mergeFilters(scopeFilter(scope), {
          name: { _eq: String(row.name) },
          status: { _eq: 'active' },
        }),
        fields: ['branch'],
        limit: -1,
      },
    )
    centreBranchIds = [
      ...new Set([
        ...centreBranchIds,
        ...sameCentre.data
          .map((entry) => (entry.branch ? String(entry.branch) : ''))
          .filter(Boolean),
      ]),
    ]
  } catch {
    // Keep the single-row branch fallback.
  }
  const engagement = await buildConferenceCentreEngagement(event, scope, {
    branchIds: centreBranchIds,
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
    zone: zoneId,
    zone_name: zoneName,
    branch: branchId,
    branch_name: branchId ? (names.get(branchId) ?? null) : null,
    location: (row.location as string | null) ?? null,
    address: storedAddress ?? branchAddress,
    year_started: typeof row.year_started === 'number' ? row.year_started : null,
    status: String(row.status ?? 'active'),
    leader: leaderId,
    leader_name: leaderId ? await personName(event, scope, leaderId) : null,
    avs_coordinator: avsId,
    avs_coordinator_name: avsId ? await personName(event, scope, avsId) : null,
    elementary_superintendent: elemId,
    elementary_superintendent_name: elemId
      ? await personName(event, scope, elemId)
      : null,
    geo_lat: typeof row.geo_lat === 'number' ? row.geo_lat : null,
    geo_lng: typeof row.geo_lng === 'number' ? row.geo_lng : null,
    engagement,
  }
})
