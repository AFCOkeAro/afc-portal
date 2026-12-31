import {
  branchCollectionScope,
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  scopeZoneIds,
} from '../../utils/portal'

interface MapNode {
  id: string
  kind: 'area' | 'zone' | 'branch' | 'bsc' | 'conference_centre' | 'household' | 'person'
  name: string
  code: string | null
  lat: number | null
  lng: number | null
  parentId: string | null
  href: string
  breadcrumb: string[]
}

function coord(value: unknown): number | null {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/**
 * GET /api/map — one scoped hierarchy read for the Dashboard map.
 *
 * Returns zones, branches, BSCs, households and people as nodes with their
 * parent link and a breadcrumb (Area > Zone > Branch > BSC/household/person).
 * The client filters and draws; no coordinates are invented.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'read')

  // The map must repeat the portal scope on every collection, not rely on the
  // Directus policy alone: zones/areas are readable collection-wide for some
  // roles, and a zone admin with no home branch must still see all branches
  // under their zone(s) while never seeing another zone's rows.
  const visibleZoneIds = scope.isArea ? [] : await scopeZoneIds(event, scope)
  const zoneFilter = scope.isArea
    ? scope.areaId
      ? { area: { _eq: scope.areaId } }
      : undefined
    : { id: { _in: visibleZoneIds } }
  const branchScope = branchCollectionScope(scope)
  const childScope = scope.isArea
    ? undefined
    : {
        _or: [
          ...(scope.branchIds.length > 0
            ? [{ parent_branch: { _in: scope.branchIds } }]
            : []),
          ...(visibleZoneIds.length > 0 ? [{ zone: { _in: visibleZoneIds } }] : []),
        ],
      }
  const centreScope = scope.isArea
    ? undefined
    : {
        _or: [
          ...(scope.branchIds.length > 0 ? [{ branch: { _in: scope.branchIds } }] : []),
          ...(visibleZoneIds.length > 0 ? [{ zone: { _in: visibleZoneIds } }] : []),
        ],
      }

  const [areas, zones, branches, bscs, centres, households, people] = await Promise.all([
    listItems<{ id: string; name: string }>(event, scope, 'areas', {
      fields: ['id', 'name'],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'zones', {
      fields: ['id', 'name', 'code', 'area', 'geo_lat', 'geo_lng'],
      filter: zoneFilter,
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'branches', {
      fields: [
        'id',
        'name',
        'code',
        'zone',
        'area',
        'headquarters_type',
        'geo_lat',
        'geo_lng',
      ],
      filter: branchScope,
      limit: -1,
    }),
    can(scope, 'bible_study_centres', 'read')
      ? listItems<Record<string, unknown>>(event, scope, 'bible_study_centres', {
          fields: ['id', 'name', 'code', 'parent_branch', 'zone', 'geo_lat', 'geo_lng'],
          filter: childScope,
          limit: -1,
        })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    can(scope, 'conference_centres', 'read')
      ? listItems<Record<string, unknown>>(event, scope, 'conference_centres', {
          fields: ['id', 'name', 'code', 'zone', 'branch', 'geo_lat', 'geo_lng'],
          filter: centreScope,
          limit: -1,
        })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    can(scope, 'households', 'read')
      ? listItems<Record<string, unknown>>(event, scope, 'households', {
          fields: [
            'id',
            'name',
            'branch',
            'latitude',
            'longitude',
            'address_1',
            'address',
          ],
          filter: scopeFilter(scope),
          limit: -1,
        })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    can(scope, 'people', 'read')
      ? listItems<Record<string, unknown>>(event, scope, 'people', {
          fields: [
            'id',
            'first_name',
            'last_name',
            'branch',
            'household',
            'address_latitude',
            'address_longitude',
            'address_city',
          ],
          filter: mergeFilters({ status: { _eq: 'active' } }, scopeFilter(scope)),
          limit: -1,
        })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ])
  const visibleAreas = scope.isArea
    ? scope.areaId
      ? areas.data.filter((row) => String(row.id) === scope.areaId)
      : areas.data
    : areas.data.filter((row) => {
        const id = String(row.id)
        return (
          scope.areaId === id ||
          branches.data.some((branch) => String(branch.area ?? '') === id) ||
          zones.data.some((zone) => String(zone.area ?? '') === id)
        )
      })

  const areaName = new Map(visibleAreas.map((row) => [String(row.id), row.name]))
  const zoneRow = new Map(zones.data.map((row) => [String(row.id), row]))
  const branchRow = new Map(branches.data.map((row) => [String(row.id), row]))
  const householdRow = new Map(households.data.map((row) => [String(row.id), row]))
  const nodes: MapNode[] = []

  const breadcrumbForBranch = (branchId: string | null): string[] => {
    const branch = branchRow.get(String(branchId ?? ''))
    if (!branch) return []
    const zone = zoneRow.get(String(branch.zone ?? ''))
    const area = areaName.get(String(zone?.area ?? branch.area ?? '')) ?? ''
    return [area, String(zone?.name ?? ''), String(branch.name ?? '')].filter(Boolean)
  }

  for (const zone of zones.data) {
    const area = areaName.get(String(zone.area ?? '')) ?? ''
    nodes.push({
      id: String(zone.id),
      kind: 'zone',
      name: String(zone.name ?? 'Zone').endsWith(' Zone')
        ? String(zone.name ?? 'Zone')
        : `${String(zone.name ?? 'Zone')} Zone`,
      code: zone.code ? String(zone.code) : null,
      lat: coord(zone.geo_lat),
      lng: coord(zone.geo_lng),
      parentId: zone.area ? String(zone.area) : null,
      href: `/zones/${zone.id}`,
      breadcrumb: [area, String(zone.name ?? '')].filter(Boolean),
    })
  }
  for (const branch of branches.data) {
    const crumb = breadcrumbForBranch(String(branch.id))
    nodes.push({
      id: String(branch.id),
      kind: 'branch',
      name: String(branch.name ?? 'Branch'),
      code: branch.code ? String(branch.code) : null,
      lat: coord(branch.geo_lat),
      lng: coord(branch.geo_lng),
      parentId: branch.zone ? String(branch.zone) : null,
      href: `/branches/${branch.id}`,
      breadcrumb: crumb,
    })
  }
  for (const bsc of bscs.data) {
    const crumb = breadcrumbForBranch(String(bsc.parent_branch ?? ''))
    nodes.push({
      id: String(bsc.id),
      kind: 'bsc',
      name: String(bsc.name ?? 'BSC'),
      code: bsc.code ? String(bsc.code) : null,
      lat: coord(bsc.geo_lat),
      lng: coord(bsc.geo_lng),
      parentId: bsc.parent_branch ? String(bsc.parent_branch) : null,
      href: `/bscs/${bsc.id}`,
      breadcrumb: [...crumb, String(bsc.name ?? '')].filter(Boolean),
    })
  }
  // Areas pin at their HQ branch: real coordinates, never invented. An area
  // without an HQ that carries coordinates stays off the map.
  const hqByArea = new Map<string, Record<string, unknown>>()
  for (const branch of branches.data) {
    if (branch.headquarters_type !== 'area') continue
    const key = String(branch.area ?? '')
    if (!key || hqByArea.has(key)) continue
    if (coord(branch.geo_lat) === null || coord(branch.geo_lng) === null) continue
    hqByArea.set(key, branch)
  }
  for (const area of visibleAreas) {
    const hq = hqByArea.get(String(area.id))
    if (!hq) continue
    nodes.push({
      id: String(area.id),
      kind: 'area',
      name: String(area.name ?? 'Area').endsWith(' Area')
        ? String(area.name ?? 'Area')
        : `${String(area.name ?? 'Area')} Area`,
      code: null,
      lat: coord(hq.geo_lat),
      lng: coord(hq.geo_lng),
      parentId: null,
      href: `/areas/${area.id}`,
      breadcrumb: [String(area.name ?? 'Area')],
    })
  }
  for (const centre of centres.data) {
    const branchId = centre.branch ? String(centre.branch) : null
    const branchName = String(branchRow.get(String(branchId ?? ''))?.name ?? '')
    if (
      !branchName ||
      branchName.trim().toLowerCase() !==
        String(centre.name ?? '')
          .trim()
          .toLowerCase()
    ) {
      continue
    }
    const crumb = breadcrumbForBranch(branchId)
    const zoneId = centre.zone ? String(centre.zone) : null
    nodes.push({
      id: String(centre.id),
      kind: 'conference_centre',
      name: String(centre.name ?? 'Conference Centre'),
      code: centre.code ? String(centre.code) : null,
      lat: coord(centre.geo_lat),
      lng: coord(centre.geo_lng),
      parentId: branchId ?? zoneId,
      href: branchId
        ? `/branches/${branchId}`
        : zoneId
          ? `/zones/${zoneId}`
          : '/churches',
      breadcrumb: [...crumb, String(centre.name ?? 'Conference Centre')].filter(Boolean),
    })
  }
  for (const household of households.data) {
    const crumb = breadcrumbForBranch(String(household.branch ?? ''))
    nodes.push({
      id: String(household.id),
      kind: 'household',
      name: String(household.name ?? 'Household'),
      code: null,
      lat: coord(household.latitude),
      lng: coord(household.longitude),
      parentId: household.branch ? String(household.branch) : null,
      href: `/households/${household.id}`,
      breadcrumb: [...crumb, String(household.name ?? '')].filter(Boolean),
    })
  }
  for (const person of people.data) {
    const household = householdRow.get(String(person.household ?? ''))
    const crumb = breadcrumbForBranch(String(person.branch ?? ''))
    const name = `${person.first_name ?? ''} ${person.last_name ?? ''}`.trim() || 'Person'
    nodes.push({
      id: String(person.id),
      kind: 'person',
      name,
      code: null,
      lat: coord(person.address_latitude),
      lng: coord(person.address_longitude),
      parentId: person.household
        ? String(person.household)
        : person.branch
          ? String(person.branch)
          : null,
      href: `/people/${person.id}`,
      breadcrumb: [...crumb, household ? String(household.name ?? '') : '', name].filter(
        Boolean,
      ),
    })
  }

  // Board Dec 2026: stray geocodes (someone appearing in another country)
  // must not plot on the dashboard map. Keep only Nigerian-plausible pins;
  // the record still appears in the list/filters with no map pin.
  const plausibleNigeria = (lat: number | null, lng: number | null): boolean =>
    lat !== null && lng !== null && lat >= 4 && lat <= 14 && lng >= 2.5 && lng <= 15.5
  for (const node of nodes) {
    if (!plausibleNigeria(node.lat, node.lng)) {
      node.lat = null
      node.lng = null
    }
  }
  return {
    data: {
      areas: visibleAreas.map((row) => ({ id: String(row.id), name: row.name })),
      nodes,
    },
  }
})
