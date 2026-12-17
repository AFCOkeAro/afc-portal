import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  branchNames,
  getPortalScope,
  listItems,
  requireCan,
  scopeFilter,
} from '../../../utils/portal'
import { resolveZonesMap, youthTrackerRows } from '../../../utils/youth-trackers'
import { syncYouthProfilesFromPeople } from '../../../utils/youth-profile-sync'

interface PersonRow {
  id: string | number
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
}

/** GET /api/youth/careers — scoped youth career & entrepreneur profiles. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const [peopleRes, branches, names, zones] = await Promise.all([
    listItems<PersonRow>(event, scope, 'people', {
      filter: scopeFilter(scope),
      fields: ['id', 'first_name', 'last_name', 'preferred_name', 'branch'],
      limit: -1,
    }).catch(() => ({ data: [] as PersonRow[] })),
    listItems<{ id: string | number; zone?: string | null }>(event, scope, 'branches', {
      fields: ['id', 'zone'],
      limit: -1,
    }).catch(() => ({
      data: [] as Array<{ id: string | number; zone?: string | null }>,
    })),
    branchNames(event, scope).catch(() => new Map<string, string>()),
    resolveZonesMap(event, scope).catch(() => new Map<string, string>()),
  ])
  const peopleById = new Map<string, PersonRow>()
  for (const person of peopleRes.data) peopleById.set(String(person.id), person)
  const zoneByBranch = new Map(
    branches.data.map((row: { id: string | number; zone?: string | null }) => [
      String(row.id),
      row.zone ? String(row.zone) : null,
    ]),
  )
  const accessToken = await directusAdminToken(event)
  const rows = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/youth_career_profiles',
    {
      accessToken,
      query: { fields: '*', sort: '-updated_at', limit: -1 },
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  const visibleIds = new Set(peopleById.keys())
  const careerData = rows.data
    .filter((row) => row.person && visibleIds.has(String(row.person)))
    .map((row) => {
      const person = peopleById.get(String(row.person))
      const branchId = person?.branch ? String(person.branch) : null
      const zoneId = branchId ? (zoneByBranch.get(branchId) ?? null) : null
      const preferred = String(person?.preferred_name ?? '').trim()
      const name =
        [person?.last_name, preferred || person?.first_name]
          .filter(Boolean)
          .join(' ')
          .trim() || 'Unnamed youth'
      return {
        ...row,
        id: String(row.id),
        person: String(row.person ?? ''),
        person_name: name,
        branch: branchId,
        branch_name: branchId ? (names.get(branchId) ?? null) : null,
        zone: zoneId,
        zone_name: zoneId ? (zones.get(zoneId) ?? null) : null,
        source: 'career_profile',
      }
    })
  const withCareer = new Set(careerData.map((row) => String(row.person)))
  try {
    await syncYouthProfilesFromPeople(event, scope)
  } catch {
    // Existing youth profiles still populate the table if sync fails.
  }
  const youthRows = await youthTrackerRows(event, scope).catch(
    () => [] as Array<Record<string, unknown>>,
  )
  const existingData = youthRows
    .filter((profile) => !withCareer.has(String(profile.person ?? '')))
    .map((profile) => {
      const isEntrepreneur = profile.is_entrepreneur === true
      const track =
        isEntrepreneur &&
        profile.employment_status &&
        profile.employment_status !== 'entrepreneur'
          ? 'both'
          : isEntrepreneur
            ? 'entrepreneur'
            : 'career'
      return {
        id: `profile:${String(profile.id)}`,
        person: String(profile.person ?? ''),
        person_name: (profile.person_name as string | null) ?? null,
        track,
        career_interest: null,
        industry: null,
        employer: null,
        job_title: (profile.professional_status as string | null) ?? null,
        skills: null,
        mentorship_needed: false,
        cv_ready: false,
        business_name: null,
        business_sector: null,
        business_stage: null,
        business_registered: false,
        funding_needs: null,
        mentor_name: null,
        notes: null,
        pbj_category: null,
        pbj_registered: false,
        open_to_mentor: false,
        pbj_notes: null,
        status: profile.status === 'inactive' ? 'inactive' : 'active',
        branch: (profile.branch as string | null) ?? null,
        branch_name: (profile.branch_name as string | null) ?? null,
        zone: (profile.zone as string | null) ?? null,
        zone_name: (profile.zone_name as string | null) ?? null,
        employment_status: (profile.employment_status as string | null) ?? null,
        professional_status: (profile.professional_status as string | null) ?? null,
        is_entrepreneur: isEntrepreneur,
        source: 'youth_profile',
      }
    })
  const data = [...careerData, ...existingData].sort((a, b) =>
    String(a.person_name ?? '').localeCompare(String(b.person_name ?? '')),
  )
  return { data, meta: { total: data.length } }
})
