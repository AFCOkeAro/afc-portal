import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { initiativeToken, loadInitiativeLookups } from '../../utils/youth-initiatives'

/** GET /api/youth/special-programs — branch/zone/area special youth programmes. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const token = await initiativeToken(event)
  try {
    const lookups = await loadInitiativeLookups(event, token)
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_special_programs',
      {
        accessToken: token,
        query: { fields: '*', sort: '-start_date', limit: -1 },
      },
    )
    const allowedBranches = new Set(
      [...lookups.branches.entries()]
        .filter(([id, branch]) => {
          if (scope.isArea) return !scope.areaId || branch.area === scope.areaId
          return scope.branchIds.includes(id)
        })
        .map(([id]) => id),
    )
    const allowedZones = new Set(
      [...lookups.branches.entries()]
        .filter(([id]) => allowedBranches.has(id))
        .map(([, branch]) => branch.zone)
        .filter((zone): zone is string => Boolean(zone)),
    )
    for (const zone of scope.zoneIds) allowedZones.add(zone)
    if (scope.isArea) {
      for (const zoneId of lookups.zones.keys()) {
        if (!scope.areaId) allowedZones.add(zoneId)
        else {
          // Zones map lacks area; allowed branches already cover them, but
          // area admins may also pick a zone with no branches yet.
          const area = [...lookups.branches.values()].find((b) => b.zone === zoneId)?.area
          if (area === scope.areaId || !area) allowedZones.add(zoneId)
        }
      }
    }
    const allowedAreas = new Set(
      scope.isArea ? (scope.areaId ? [scope.areaId] : [...lookups.areas.keys()]) : [],
    )
    const visible = (res.data ?? []).filter((row) => {
      if (row.branch) return allowedBranches.has(String(row.branch))
      if (row.zone) return allowedZones.has(String(row.zone))
      if (row.area) return scope.isArea ? allowedAreas.has(String(row.area)) : true
      return true
    })
    const data = visible.map((row) => {
      const branchId = row.branch ? String(row.branch) : null
      const zoneId = row.zone ? String(row.zone) : null
      const areaId = row.area ? String(row.area) : null
      return {
        ...row,
        id: String(row.id),
        branch_name: branchId ? (lookups.branches.get(branchId)?.name ?? null) : null,
        zone_name: zoneId ? (lookups.zones.get(zoneId) ?? null) : null,
        area_name: areaId ? (lookups.areas.get(areaId) ?? null) : null,
      }
    })
    const entities = {
      branches: [...lookups.branches.entries()]
        .filter(([id]) => allowedBranches.has(id))
        .map(([id, b]) => ({
          id,
          name: b.name,
          zone: b.zone,
          zone_name: b.zone ? (lookups.zones.get(b.zone) ?? null) : null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      zones: [...lookups.zones.entries()]
        .filter(([id]) => allowedZones.has(id))
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      areas: [...lookups.areas.entries()]
        .filter(([id]) => allowedAreas.has(id))
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }
    return { data, meta: { total: data.length, entities } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_special_programs', '0197')
  }
})
