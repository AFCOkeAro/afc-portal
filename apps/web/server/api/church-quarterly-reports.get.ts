import { directusFetch } from '../utils/directus'
import {
  canSubmitChurchReports,
  currentChurchQuarter,
} from '../utils/church-quarterly-reports'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../utils/portal'
import {
  initiativeRowVisible,
  initiativeToken,
  loadInitiativeLookups,
  sessionPersonProfile,
} from '../utils/youth-initiatives'

/** GET /api/church-quarterly-reports — scoped branch church quarterly reports. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'read')
  const token = await initiativeToken(event)
  try {
    const lookups = await loadInitiativeLookups(event, token)
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/church_quarterly_reports',
      {
        accessToken: token,
        query: { fields: '*', sort: '-quarter,-updated_at', limit: -1 },
      },
    )
    const data = (res.data ?? [])
      .filter((row) => initiativeRowVisible(scope, row, lookups))
      .map((row) => {
        const branchId = row.branch ? String(row.branch) : null
        const branch = branchId ? lookups.branches.get(branchId) : undefined
        const zoneId = row.zone ? String(row.zone) : branch?.zone ? branch.zone : null
        return {
          ...row,
          id: String(row.id),
          branch: branchId,
          branch_name: branch?.name ?? null,
          zone: zoneId,
          zone_name: zoneId ? (lookups.zones.get(zoneId) ?? null) : null,
          area_name: branch?.area ? (lookups.areas.get(branch.area) ?? null) : null,
        }
      })
    const branches = [...lookups.branches.entries()]
      .filter(([id, branch]) => {
        if (scope.isArea) return !scope.areaId || branch.area === scope.areaId
        return scope.branchIds.includes(id)
      })
      .map(([id, branch]) => ({
        id,
        name: branch.name,
        zone: branch.zone,
        zone_name: branch.zone ? (lookups.zones.get(branch.zone) ?? null) : null,
        area_name: branch.area ? (lookups.areas.get(branch.area) ?? null) : null,
      }))
      .sort(
        (a, b) =>
          String(a.zone_name ?? '').localeCompare(String(b.zone_name ?? '')) ||
          a.name.localeCompare(b.name),
      )
    const reporter = await sessionPersonProfile(event, scope, token)
    return {
      data,
      meta: {
        total: data.length,
        branches,
        current_quarter: currentChurchQuarter(),
        can_submit: canSubmitChurchReports(scope),
        reporter,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'church_quarterly_reports', '0203')
  }
})
