import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import {
  initiativeRowVisible,
  initiativeToken,
  loadInitiativeLookups,
  loadPersonNames,
} from '../../utils/youth-initiatives'

/** GET /api/youth/digital-skills — school-leaver digital skills enrolments. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const token = await initiativeToken(event)
  try {
    const lookups = await loadInitiativeLookups(event, token)
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_digital_skills_enrollments',
      {
        accessToken: token,
        query: { fields: '*', sort: '-updated_at', limit: -1 },
      },
    )
    const visible = (res.data ?? []).filter((row) =>
      initiativeRowVisible(scope, row, lookups),
    )
    const names = await loadPersonNames(
      event,
      token,
      visible.map((row) => String(row.person ?? '')),
    )
    const data = visible.map((row) => {
      const branchId = row.branch ? String(row.branch) : null
      const zoneId = row.zone
        ? String(row.zone)
        : branchId
          ? (lookups.branches.get(branchId)?.zone ?? null)
          : null
      return {
        ...row,
        id: String(row.id),
        person_name: names.get(String(row.person ?? '')) ?? null,
        branch: branchId,
        branch_name: branchId ? (lookups.branches.get(branchId)?.name ?? null) : null,
        zone: zoneId,
        zone_name: zoneId ? (lookups.zones.get(zoneId) ?? null) : null,
      }
    })
    return { data, meta: { total: data.length } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_digital_skills', '0196')
  }
})
