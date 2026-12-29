import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { scopeZoneIds, throwStoreUnavailable, type PortalScope } from './portal'
import { officerToken } from './youth-officers'

interface BranchRow {
  id: string
  name: string
  code?: string | null
  zone?: string | null
  area?: string | null
}
interface ZoneRow {
  id: string
  name: string
  area?: string | null
}
interface AreaRow {
  id: string
  name: string
  code?: string | null
}
interface OfficerRow {
  id: string
  person?: string | null
  role?: string | null
  scope_level: string
  area?: string | null
  zone?: string | null
  branch?: string | null
  is_zone_officer?: boolean
  status?: string | null
}
interface ExemptionRow {
  id: string
  scope_level: string
  area?: string | null
  zone?: string | null
  branch?: string | null
  reason: string
  created_at?: string | null
}

const BRANCH_ROLES = ['youth_leader', 'secretary', 'care_empowerment']
const AREA_ROLES = [
  'youth_head',
  'youth_leader',
  'secretary',
  'care_empowerment',
  'outreach',
]

function addRole(map: Map<string, Set<string>>, key: string, role: string) {
  if (!key || !role) return
  const set = map.get(key) ?? new Set<string>()
  set.add(role)
  map.set(key, set)
}

/** GET /api/youth/officers/coverage — branch/zone/area officer coverage, role ratios and exemptions. */

/** Shared branch/zone/area youth-officer coverage payload (portal + mini app). */
export async function buildYouthOfficerCoverage(
  event: H3Event,
  scope: PortalScope,
): Promise<Record<string, unknown>> {
  const token = await officerToken(event)
  try {
    const [branchesRes, zonesRes, areasRes, officersRes, exemptionsRes] =
      await Promise.all([
        directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
          accessToken: token,
          query: { fields: 'id,name,code,zone,area', limit: -1, sort: 'name' },
        }),
        directusFetch<{ data: ZoneRow[] }>(event, '/items/zones', {
          accessToken: token,
          query: { fields: 'id,name,area', limit: -1, sort: 'name' },
        }),
        directusFetch<{ data: AreaRow[] }>(event, '/items/areas', {
          accessToken: token,
          query: { fields: 'id,name,code', limit: -1, sort: 'name' },
        }),
        directusFetch<{ data: OfficerRow[] }>(event, '/items/youth_officers', {
          accessToken: token,
          query: {
            filter: { status: { _neq: 'inactive' } },
            fields: 'id,person,role,scope_level,area,zone,branch,is_zone_officer,status',
            limit: -1,
          },
        }),
        directusFetch<{ data: ExemptionRow[] }>(
          event,
          '/items/youth_officer_exemptions',
          {
            accessToken: token,
            query: {
              fields: 'id,scope_level,area,zone,branch,reason,created_at',
              limit: -1,
            },
          },
        ),
      ])

    const allBranches = branchesRes.data ?? []
    const allZones = zonesRes.data ?? []
    const allAreas = areasRes.data ?? []
    const officers = officersRes.data ?? []
    const exemptions = exemptionsRes.data ?? []

    const allowedBranchIds = new Set(scope.branchIds)
    const scopedZones = await scopeZoneIds(event, scope).catch(() => scope.zoneIds)
    const allowedZoneIds = new Set([...scope.zoneIds, ...scopedZones])
    const scopedBranchRows = allBranches.filter((branch) => {
      if (scope.isArea) {
        if (scope.areaId) return branch.area === scope.areaId
        return true
      }
      return allowedBranchIds.has(String(branch.id))
    })
    for (const branch of scopedBranchRows) {
      if (branch.zone) allowedZoneIds.add(String(branch.zone))
    }
    const scopedZoneRows = allZones.filter((zone) => {
      if (scope.isArea) {
        if (scope.areaId) return zone.area === scope.areaId
        return true
      }
      return allowedZoneIds.has(String(zone.id))
    })
    const scopedAreaRows = scope.isArea
      ? allAreas.filter((area) => !scope.areaId || area.id === scope.areaId)
      : []

    const zoneById = new Map(scopedZoneRows.map((z) => [String(z.id), z]))
    const areaById = new Map(scopedAreaRows.map((a) => [String(a.id), a]))

    const branchOfficerCount = new Map<string, number>()
    const zoneOfficerCount = new Map<string, number>()
    const areaOfficerCount = new Map<string, number>()
    const branchRoles = new Map<string, Set<string>>()
    const zoneRoles = new Map<string, Set<string>>()
    const areaRoles = new Map<string, Set<string>>()
    for (const officer of officers) {
      const role = String(officer.role ?? '')
      if (officer.scope_level === 'branch' && officer.branch) {
        const id = String(officer.branch)
        branchOfficerCount.set(id, (branchOfficerCount.get(id) ?? 0) + 1)
        addRole(branchRoles, id, role)
        if (officer.is_zone_officer && officer.zone) {
          const zid = String(officer.zone)
          zoneOfficerCount.set(zid, (zoneOfficerCount.get(zid) ?? 0) + 1)
          addRole(zoneRoles, zid, role)
        }
      }
      if (officer.scope_level === 'zone' && officer.zone) {
        const zid = String(officer.zone)
        zoneOfficerCount.set(zid, (zoneOfficerCount.get(zid) ?? 0) + 1)
        addRole(zoneRoles, zid, role)
      }
      if (officer.scope_level === 'area' && officer.area) {
        const aid = String(officer.area)
        areaOfficerCount.set(aid, (areaOfficerCount.get(aid) ?? 0) + 1)
        addRole(areaRoles, aid, role)
      }
    }

    const exemptionKey = (level: string, id: string) => `${level}:${id}`
    const exemptionById = new Map<string, ExemptionRow>()
    for (const exemption of exemptions) {
      const id =
        exemption.scope_level === 'branch'
          ? exemption.branch
          : exemption.scope_level === 'zone'
            ? exemption.zone
            : exemption.area
      if (!id) continue
      exemptionById.set(exemptionKey(exemption.scope_level, String(id)), exemption)
    }

    const roleDetails = (expected: string[], roles: Set<string> | undefined) => {
      const present = expected.filter((role) => roles?.has(role))
      const missing = expected.filter((role) => !roles?.has(role))
      return {
        roles_covered: present.length,
        roles_total: expected.length,
        role_ratio: `${present.length}/${expected.length}`,
        roles_present: present,
        roles_missing: missing,
      }
    }

    const branchItems = scopedBranchRows.map((branch) => {
      const id = String(branch.id)
      const count = branchOfficerCount.get(id) ?? 0
      const exemption = exemptionById.get(exemptionKey('branch', id)) ?? null
      const status = count > 0 ? 'covered' : exemption ? 'exempted' : 'missing'
      return {
        id,
        name: branch.name,
        code: branch.code ?? null,
        zone: branch.zone ?? null,
        zone_name: branch.zone ? (zoneById.get(String(branch.zone))?.name ?? null) : null,
        area: branch.area ?? null,
        area_name: branch.area ? (areaById.get(String(branch.area))?.name ?? null) : null,
        officer_count: count,
        ...roleDetails(BRANCH_ROLES, branchRoles.get(id)),
        status,
        exemption: exemption ? { id: exemption.id, reason: exemption.reason } : null,
      }
    })
    const zoneItems = scopedZoneRows.map((zone) => {
      const id = String(zone.id)
      const count = zoneOfficerCount.get(id) ?? 0
      const exemption = exemptionById.get(exemptionKey('zone', id)) ?? null
      const status = count > 0 ? 'covered' : exemption ? 'exempted' : 'missing'
      return {
        id,
        name: zone.name,
        area: zone.area ?? null,
        area_name: zone.area ? (areaById.get(String(zone.area))?.name ?? null) : null,
        branch_count: scopedBranchRows.filter((b) => String(b.zone) === id).length,
        officer_count: count,
        ...roleDetails(BRANCH_ROLES, zoneRoles.get(id)),
        status,
        exemption: exemption ? { id: exemption.id, reason: exemption.reason } : null,
      }
    })
    const areaItems = scopedAreaRows.map((area) => {
      const id = String(area.id)
      const count = areaOfficerCount.get(id) ?? 0
      const exemption = exemptionById.get(exemptionKey('area', id)) ?? null
      const status = count > 0 ? 'covered' : exemption ? 'exempted' : 'missing'
      return {
        id,
        name: area.name,
        code: area.code ?? null,
        officer_count: count,
        ...roleDetails(AREA_ROLES, areaRoles.get(id)),
        status,
        exemption: exemption ? { id: exemption.id, reason: exemption.reason } : null,
      }
    })

    const summaryFor = (
      items: Array<{ status: string; roles_covered?: number; roles_total?: number }>,
    ) => ({
      total: items.length,
      covered: items.filter((i) => i.status === 'covered').length,
      exempted: items.filter((i) => i.status === 'exempted').length,
      missing: items.filter((i) => i.status === 'missing').length,
      full: items.filter(
        (i) => i.status === 'covered' && i.roles_covered === i.roles_total,
      ).length,
      partial: items.filter(
        (i) => i.status === 'covered' && (i.roles_covered ?? 0) < (i.roles_total ?? 0),
      ).length,
    })
    const exemptionRows = [
      ...branchItems
        .filter((i) => i.exemption)
        .map((i) => ({
          ...i.exemption!,
          scope_level: 'branch',
          scope_id: i.id,
          scope_name: i.name,
        })),
      ...zoneItems
        .filter((i) => i.exemption)
        .map((i) => ({
          ...i.exemption!,
          scope_level: 'zone',
          scope_id: i.id,
          scope_name: i.name,
        })),
      ...areaItems
        .filter((i) => i.exemption)
        .map((i) => ({
          ...i.exemption!,
          scope_level: 'area',
          scope_id: i.id,
          scope_name: i.name,
        })),
    ]

    return {
      data: {
        branches: branchItems,
        zones: zoneItems,
        areas: areaItems,
        exemptions: exemptionRows,
        missing: {
          branches: branchItems.filter((i) => i.status === 'missing'),
          zones: zoneItems.filter((i) => i.status === 'missing'),
          areas: areaItems.filter((i) => i.status === 'missing'),
        },
        summary: {
          branches: summaryFor(branchItems),
          zones: summaryFor(zoneItems),
          areas: summaryFor(areaItems),
        },
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_officer_coverage', '0195')
  }
}
