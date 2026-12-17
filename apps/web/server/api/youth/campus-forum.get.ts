import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import {
  initiativeRowVisible,
  initiativeToken,
  loadInitiativeLookups,
  loadPersonNames,
} from '../../utils/youth-initiatives'

/** GET /api/youth/campus-forum — campus sessions/activities and undergraduate students. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const token = await initiativeToken(event)
  try {
    const lookups = await loadInitiativeLookups(event, token)
    const [sessionsRes, profilesRes] = await Promise.all([
      directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/youth_campus_sessions',
        {
          accessToken: token,
          query: { fields: '*', sort: '-session_date', limit: -1 },
        },
      ),
      directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/youth_profiles',
        {
          accessToken: token,
          query: {
            filter: {
              education_level: { _eq: 'undergraduate' },
              status: { _eq: 'active' },
            },
            fields:
              'id,person,institution,course,study_level,branch,zone,employment_status,professional_status',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    ])
    const sessions = (sessionsRes.data ?? [])
      .filter((row) => initiativeRowVisible(scope, row, lookups))
      .map((row) => {
        const branchId = row.branch ? String(row.branch) : null
        const zoneId = row.zone
          ? String(row.zone)
          : branchId
            ? (lookups.branches.get(branchId)?.zone ?? null)
            : null
        return {
          ...row,
          id: String(row.id),
          branch: branchId,
          branch_name: branchId ? (lookups.branches.get(branchId)?.name ?? null) : null,
          zone: zoneId,
          zone_name: zoneId ? (lookups.zones.get(zoneId) ?? null) : null,
        }
      })
    const profileRows = (profilesRes.data ?? []).filter((row) =>
      initiativeRowVisible(scope, row, lookups),
    )
    const names = await loadPersonNames(
      event,
      token,
      profileRows.map((row) => String(row.person ?? '')),
    )
    const students = profileRows.map((row) => {
      const branchId = row.branch ? String(row.branch) : null
      return {
        id: String(row.id),
        person: String(row.person ?? ''),
        person_name: names.get(String(row.person ?? '')) ?? null,
        institution: (row.institution as string | null) ?? null,
        course: (row.course as string | null) ?? null,
        study_level: (row.study_level as string | null) ?? null,
        branch: branchId,
        branch_name: branchId ? (lookups.branches.get(branchId)?.name ?? null) : null,
        zone_name: row.zone ? (lookups.zones.get(String(row.zone)) ?? null) : null,
      }
    })
    return {
      data: sessions,
      meta: { total: sessions.length, students },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_campus_forum', '0196')
  }
})
