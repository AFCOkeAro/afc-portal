import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { directusFetch } from './directus'

export interface BranchLookupRow {
  id: string
  zone: string | null
  area: string | null
}

export interface ZoneLookupRow {
  id: string
  area: string | null
}

export interface AccessCoverage {
  all: boolean
  role: string
  areaId: string | null
  branchIds: Set<string>
  zoneIds: Set<string>
  branches: BranchLookupRow[]
  zones: ZoneLookupRow[]
}

export async function loadAccessCoverage(
  event: H3Event,
  scope: PortalScope,
  adminToken: string,
): Promise<AccessCoverage> {
  const [branchesRes, zonesRes] = await Promise.all([
    directusFetch<{ data: Array<Record<string, unknown>> }>(event, '/items/branches', {
      accessToken: adminToken,
      query: { fields: 'id,zone,area', limit: -1 },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<Record<string, unknown>> }>(event, '/items/zones', {
      accessToken: adminToken,
      query: { fields: 'id,area', limit: -1 },
    }).catch(() => ({ data: [] })),
  ])
  const branches: BranchLookupRow[] = (branchesRes.data ?? []).map((row) => ({
    id: String(row.id),
    zone: row.zone ? String(row.zone) : null,
    area: row.area ? String(row.area) : null,
  }))
  const zones: ZoneLookupRow[] = (zonesRes.data ?? []).map((row) => ({
    id: String(row.id),
    area: row.area ? String(row.area) : null,
  }))
  const effectiveRole = scope.roles.includes('super_admin')
    ? 'super_admin'
    : scope.roles.includes('area_admin')
      ? 'area_admin'
      : scope.role
  if (effectiveRole === 'super_admin') {
    return {
      all: true,
      role: effectiveRole,
      areaId: null,
      branchIds: new Set(branches.map((row) => row.id)),
      zoneIds: new Set(zones.map((row) => row.id)),
      branches,
      zones,
    }
  }
  if (effectiveRole === 'area_admin') {
    const areaId = scope.areaId
    const branchIds = new Set(
      branches
        .filter(
          (row) => (areaId && row.area === areaId) || scope.branchIds.includes(row.id),
        )
        .map((row) => row.id),
    )
    const zoneIds = new Set(
      zones
        .filter(
          (row) =>
            (areaId && row.area === areaId) ||
            scope.zoneIds.includes(row.id) ||
            branches.some((branch) => branchIds.has(branch.id) && branch.zone === row.id),
        )
        .map((row) => row.id),
    )
    return {
      all: false,
      role: effectiveRole,
      areaId,
      branchIds,
      zoneIds,
      branches,
      zones,
    }
  }
  // zone_admin (and any narrower scoped access viewer)
  const explicitZoneIds =
    scope.zoneIds.length > 0
      ? scope.zoneIds
      : branches
          .filter((row) => scope.branchIds.includes(row.id) && row.zone)
          .map((row) => String(row.zone))
  const zoneIds = new Set(explicitZoneIds)
  const branchIds = new Set(
    branches
      .filter(
        (row) => scope.branchIds.includes(row.id) || (row.zone && zoneIds.has(row.zone)),
      )
      .map((row) => row.id),
  )
  pendingZoneAdd(zoneIds, zones, branchIds, branches)
  return {
    all: false,
    role: effectiveRole,
    areaId: scope.areaId,
    branchIds,
    zoneIds,
    branches,
    zones,
  }
}

function pendingZoneAdd(
  zoneIds: Set<string>,
  zones: ZoneLookupRow[],
  branchIds: Set<string>,
  branches: BranchLookupRow[],
): void {
  for (const zone of zones) {
    if (
      zoneIds.has(zone.id) ||
      branches.some((branch) => branchIds.has(branch.id) && branch.zone === zone.id)
    ) {
      zoneIds.add(zone.id)
    }
  }
}

export function coverageAllowsUser(
  coverage: AccessCoverage,
  user: { branch?: string | null; zone?: string | null; area?: string | null },
): boolean {
  if (coverage.all) return true
  if (user.branch && coverage.branchIds.has(user.branch)) {
    if (!user.area || allowedAreaIds(coverage).has(user.area)) return true
  }
  if (user.zone && coverage.zoneIds.has(user.zone)) {
    if (!user.area || allowedAreaIds(coverage).has(user.area)) return true
  }
  // Area fallback is only for an area admin's own coverage. A zone admin's
  // coverage is the zone/branch set; matching on area alone let them see or
  // edit users in other zones of the same area.
  if (user.area) {
    return coverage.role === 'area_admin' && allowedAreaIds(coverage).has(user.area)
  }
  return false
}

function allowedAreaIds(coverage: AccessCoverage): Set<string> {
  const ids = new Set<string>()
  if (coverage.areaId) ids.add(coverage.areaId)
  for (const branch of coverage.branches) {
    if (coverage.branchIds.has(branch.id) && branch.area) ids.add(branch.area)
  }
  for (const zone of coverage.zones) {
    if (coverage.zoneIds.has(zone.id) && zone.area) ids.add(zone.area)
  }
  return ids
}

export function coverageAllowsAssignment(
  coverage: AccessCoverage,
  target: { branch?: string | null; zone?: string | null; area?: string | null },
): boolean {
  if (coverage.all) return true
  if (target.branch && !coverage.branchIds.has(target.branch)) return false
  if (target.zone && !coverage.zoneIds.has(target.zone)) return false
  if (target.area) {
    const areas = allowedAreaIds(coverage)
    if (areas.size > 0 && !areas.has(target.area)) return false
  }
  if (target.branch || target.zone) return true
  return Boolean(target.area && allowedAreaIds(coverage).has(target.area))
}
