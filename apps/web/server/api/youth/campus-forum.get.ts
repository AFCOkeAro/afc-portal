import { directusFetch } from '../../utils/directus'
import { computeYearOnCampus } from '@afc/shared'
import {
  campusTrackerRows,
  educationPeopleRows,
  personNameFromRow,
  undergradLevelFromProfile,
} from '../../utils/youth-trackers'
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
    // Use the same campus_students source as the undergraduate tracker so the
    // campus forum audience count matches the higher-education list. Fall back
    // to undergraduate youth profiles only if the campus register is not
    // readable for this role.
    let students: Array<Record<string, unknown>> = []
    try {
      // Mirror the undergraduate tracker exactly: campus_students rows plus
      // any undergraduate people not yet enrolled as campus students.
      const campusRows = await campusTrackerRows(event, scope)
      const campusPersonIds = new Set(
        campusRows.map((row) => (row.person ? String(row.person) : '')).filter(Boolean),
      )
      const peopleRows = await educationPeopleRows(event, scope, 'undergraduate').catch(
        () => [],
      )
      const combined: Array<Record<string, unknown>> = campusRows.map((row) => ({
        id: String(row.id),
        person: String(row.person ?? ''),
        person_name: row.person_name ?? null,
        institution: row.institution_name ?? null,
        campus: row.campus ?? null,
        course: row.course ?? null,
        study_level: row.level ?? null,
        admission_year: row.admission_year ?? null,
        year_on_campus: row.year_on_campus ?? null,
        branch: row.branch ?? null,
        branch_name: row.branch_name ?? null,
        zone_name: row.zone_name ?? null,
        status: row.status ?? null,
      }))
      for (const person of peopleRows) {
        const pid = String(person.id ?? '')
        if (!pid || campusPersonIds.has(pid)) continue
        const personStatus = String(person.status ?? 'active')
        if (['archived', 'deceased', 'left'].includes(personStatus)) continue
        const branchId = person.branch ? String(person.branch) : null
        const branch = branchId ? lookups.branches.get(branchId) : undefined
        const zoneId = branch?.zone ?? null
        const admissionYear =
          person.admission_year == null ? null : Number(person.admission_year)
        combined.push({
          id: `person:${pid}`,
          person: pid,
          person_name: personNameFromRow(person),
          institution:
            typeof person.institution === 'string' && person.institution.trim()
              ? person.institution.trim()
              : null,
          campus: null,
          course:
            typeof person.course_of_study === 'string' && person.course_of_study.trim()
              ? person.course_of_study.trim()
              : null,
          study_level: undergradLevelFromProfile(person.undergraduate_level),
          admission_year: admissionYear,
          year_on_campus: computeYearOnCampus(admissionYear),
          branch: branchId,
          branch_name: branch?.name ?? null,
          zone_name: zoneId ? (lookups.zones.get(zoneId) ?? null) : null,
          status: personStatus,
        })
      }
      students = combined.filter(
        (row) => row.study_level !== 'graduated' && row.status !== 'graduated',
      )
    } catch {
      const profileRows = (profilesRes.data ?? []).filter((row) =>
        initiativeRowVisible(scope, row, lookups),
      )
      const names = await loadPersonNames(
        event,
        token,
        profileRows.map((row) => String(row.person ?? '')),
      )
      students = profileRows.map((row) => {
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
    }
    return {
      data: sessions,
      meta: { total: sessions.length, students },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_campus_forum', '0196')
  }
})
