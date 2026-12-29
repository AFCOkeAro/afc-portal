import { getPortalScope, listItems, requireCan } from '../../utils/portal'

/** GET /api/finance/scope-options — branches, zones and areas inside the caller's Finance scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const [branchesRes, zonesRes, areasRes] = await Promise.all([
    listItems<{ id: string; name: string; zone?: string | null; area?: string | null }>(
      event,
      scope,
      'branches',
      { fields: ['id', 'name', 'zone', 'area'], sort: 'name', limit: -1 },
    ).catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
    listItems<{ id: string; name: string }>(event, scope, 'zones', {
      fields: ['id', 'name'],
      sort: 'name',
      limit: -1,
    }).catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
    listItems<{ id: string; name: string }>(event, scope, 'areas', {
      fields: ['id', 'name'],
      sort: 'name',
      limit: -1,
    }).catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
  ])
  const branchIds = new Set(scope.branchIds)
  const zoneIds = new Set(scope.zoneIds)
  const branches = branchesRes.data.filter((row) =>
    scope.isArea
      ? branchIds.size === 0 || branchIds.has(String(row.id))
      : branchIds.has(String(row.id)),
  )
  const zones = zonesRes.data.filter((row) =>
    scope.isArea
      ? zoneIds.size === 0 || zoneIds.has(String(row.id))
      : zoneIds.has(String(row.id)),
  )
  const areas = scope.isArea
    ? areasRes.data.filter(
        (row) =>
          scope.roles.includes('super_admin') ||
          !scope.areaId ||
          String(row.id) === scope.areaId,
      )
    : []
  return {
    data: {
      branches: branches.map((row) => ({ label: row.name, value: String(row.id) })),
      zones: zones.map((row) => ({ label: row.name, value: String(row.id) })),
      areas: areas.map((row) => ({ label: row.name, value: String(row.id) })),
      scope: {
        is_area: scope.isArea,
        branch_ids: scope.branchIds,
        zone_ids: scope.zoneIds,
        area_id: scope.areaId,
      },
    },
  }
})
