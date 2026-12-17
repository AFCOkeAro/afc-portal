import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import type { PortalScope } from './portal'

export interface PurseEntity {
  id: string
  name: string
  zone?: string | null
  area?: string | null
}
export interface PurseEntities {
  areas: PurseEntity[]
  zones: PurseEntity[]
  branches: PurseEntity[]
}

export async function loadPurseEntities(
  event: H3Event,
  scope: PortalScope,
  token: string,
): Promise<{
  entities: PurseEntities
  allowedBranchIds: Set<string>
  allowedZoneIds: Set<string>
  allowedAreaIds: Set<string>
}> {
  const [branchesRes, zonesRes, areasRes] = await Promise.all([
    directusFetch<{
      data: Array<{
        id: string
        name: string
        zone?: string | null
        area?: string | null
      }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: { fields: 'id,name,zone,area', limit: -1 },
    }).catch(() => ({ data: [] })),
    directusFetch<{
      data: Array<{ id: string; name: string; area?: string | null }>
    }>(event, '/items/zones', {
      accessToken: token,
      query: { fields: 'id,name,area', limit: -1 },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string; name: string }> }>(event, '/items/areas', {
      accessToken: token,
      query: { fields: 'id,name', limit: -1 },
    }).catch(() => ({ data: [] })),
  ])
  const allBranches = branchesRes.data ?? []
  const allowedBranchIds = new Set(
    allBranches
      .filter((branch) => {
        if (scope.isArea) return !scope.areaId || branch.area === scope.areaId
        return scope.branchIds.includes(String(branch.id))
      })
      .map((branch) => String(branch.id)),
  )
  const allowedZoneIds = new Set<string>()
  for (const branch of allBranches) {
    if (allowedBranchIds.has(String(branch.id)) && branch.zone) {
      allowedZoneIds.add(String(branch.zone))
    }
  }
  for (const zone of scope.zoneIds) allowedZoneIds.add(zone)
  if (scope.isArea) {
    for (const zone of zonesRes.data ?? []) {
      if (!scope.areaId || zone.area === scope.areaId) allowedZoneIds.add(String(zone.id))
    }
  }
  const allowedAreaIds = new Set<string>(
    scope.isArea
      ? (areasRes.data ?? [])
          .filter((area) => !scope.areaId || area.id === scope.areaId)
          .map((area) => String(area.id))
      : [],
  )
  const entities: PurseEntities = {
    branches: allBranches
      .filter((b) => allowedBranchIds.has(String(b.id)))
      .map((b) => ({
        id: String(b.id),
        name: String(b.name ?? ''),
        zone: b.zone ?? null,
        area: b.area ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    zones: (zonesRes.data ?? [])
      .filter((z) => allowedZoneIds.has(String(z.id)))
      .map((z) => ({
        id: String(z.id),
        name: String(z.name ?? ''),
        area: z.area ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    areas: (areasRes.data ?? [])
      .filter((a) => allowedAreaIds.has(String(a.id)))
      .map((a) => ({ id: String(a.id), name: String(a.name ?? '') }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
  return { entities, allowedBranchIds, allowedZoneIds, allowedAreaIds }
}

export function purseAccountInScope(
  row: {
    scope_level?: string | null
    area?: string | null
    zone?: string | null
    branch?: string | null
  },
  sets: {
    allowedBranchIds: Set<string>
    allowedZoneIds: Set<string>
    allowedAreaIds: Set<string>
  },
): boolean {
  if (row.scope_level === 'branch')
    return sets.allowedBranchIds.has(String(row.branch ?? ''))
  if (row.scope_level === 'zone') return sets.allowedZoneIds.has(String(row.zone ?? ''))
  if (row.scope_level === 'area') return sets.allowedAreaIds.has(String(row.area ?? ''))
  return false
}

/** Youth Purse approval workflow defaults (board Dec 2026). */
export const PURSE_APPROVER_NAME = 'Benjamin Ahmed'
export const PURSE_DISBURSER_NAME = 'Hannah Akoki'
export const PURSE_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'disbursed',
  'rejected',
] as const
