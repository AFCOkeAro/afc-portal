import type { H3Event } from 'h3'
import { AFCF_PORTAL_URL, computeYearOnCampus } from '@afc/shared'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import {
  branchNames,
  listItems,
  mergeFilters,
  scopeFilter,
  stripHiddenMany,
  visibleFields,
  type PortalScope,
} from './portal'
import { CAMPUS_STUDENT_FIELDS, campusStudentScopeFilter } from './campus'
import { youthScopeFilter } from './youth-feed'

/**
 * Shared reads for the youth education trackers (0179): paginated scoped
 * reads plus name/contact enrichment for youth profiles and campus student
 * rows. All reads go through the caller's scoped portal helpers and strip
 * role-hidden fields before enrichment.
 */

export const YOUTH_TRACKER_FIELDS = [
  'id',
  'person',
  'education_level',
  'institution',
  'course',
  'study_level',
  'secondary_class',
  'secondary_department',
  'candidate_status',
  'checklist',
  'checklist_year',
  'employment_status',
  'professional_status',
  'is_entrepreneur',
  'youth_leadership_role',
  'branch',
  'zone',
  'status',
  'created_at',
  'updated_at',
]

export async function fetchAllScoped(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  filter: Record<string, unknown> | undefined,
  fields: string[],
  sort?: string,
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let page = 1
  for (;;) {
    const result = await listItems<Record<string, unknown>>(event, scope, collection, {
      filter,
      fields,
      sort,
      page,
      limit: 200,
    })
    rows.push(...result.data)
    if (result.data.length < 200 || rows.length >= result.meta.total) break
    page += 1
  }
  return rows
}

export interface PersonLite {
  name: string | null
  phone: string | null
}

export async function resolvePeopleMap(
  event: H3Event,
  scope: PortalScope,
  ids: string[],
): Promise<Map<string, PersonLite>> {
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && id.length > 0))]
  const out = new Map<string, PersonLite>()
  if (unique.length === 0) return out
  const fields = visibleFields(scope, 'people', [
    'id',
    'first_name',
    'last_name',
    'preferred_name',
    'phone',
  ])
  if (!fields.includes('id')) fields.unshift('id')
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  const lookupToken =
    serverToken || (await directusAdminToken(event).catch(() => '')) || scope.token
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100)
    try {
      const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/people',
        {
          accessToken: lookupToken,
          query: { filter: { id: { _in: chunk } }, fields: fields.join(','), limit: 100 },
        },
      )
      for (const row of res.data ?? []) {
        const first = typeof row.first_name === 'string' ? row.first_name.trim() : ''
        const preferred =
          typeof row.preferred_name === 'string' ? row.preferred_name.trim() : ''
        const last = typeof row.last_name === 'string' ? row.last_name.trim() : ''
        const name = [preferred || first, last].filter(Boolean).join(' ').trim()
        out.set(String(row.id), {
          name: name || null,
          phone: typeof row.phone === 'string' ? row.phone : null,
        })
      }
    } catch {
      // Names stay null; rows still render.
    }
  }
  return out
}

export async function resolveZonesMap(
  event: H3Event,
  scope: PortalScope,
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const res = await listItems<{ id: string; name: string }>(event, scope, 'zones', {
      fields: ['id', 'name'],
      limit: -1,
    })
    for (const row of res.data) map.set(String(row.id), row.name)
  } catch {
    // Zone names fall back to ids.
  }
  return map
}

export interface YouthTrackerRow extends Record<string, unknown> {
  person_name: string | null
  person_phone: string | null
  branch_name: string | null
  zone_name: string | null
}

export async function youthTrackerRows(
  event: H3Event,
  scope: PortalScope,
  filters: {
    branch?: string | null
    zone?: string | null
    secondary_class?: string | null
    secondary_department?: string | null
  } = {},
): Promise<YouthTrackerRow[]> {
  const filter = mergeFilters(
    await youthScopeFilter(event, scope, {
      branch: filters.branch ?? null,
      zone: filters.zone ?? null,
    }),
    filters.secondary_class
      ? { secondary_class: { _eq: filters.secondary_class } }
      : undefined,
    filters.secondary_department
      ? { secondary_department: { _eq: filters.secondary_department } }
      : undefined,
  )
  const rows = await fetchAllScoped(
    event,
    scope,
    'youth_profiles',
    filter,
    YOUTH_TRACKER_FIELDS,
    '-created_at',
  )
  const stripped = stripHiddenMany(scope, 'youth_profiles', rows)
  const people = await resolvePeopleMap(
    event,
    scope,
    stripped.map((row) => String(row.person ?? '')),
  )
  const branches = await branchNames(event, scope)
  const zones = await resolveZonesMap(event, scope)
  return stripped.map((row) => {
    const person = people.get(String(row.person ?? ''))
    return {
      ...row,
      person_name: person?.name ?? null,
      person_phone: person?.phone ?? null,
      branch_name: row.branch ? (branches.get(String(row.branch)) ?? null) : null,
      zone_name: row.zone ? (zones.get(String(row.zone)) ?? null) : null,
    }
  })
}

interface InstitutionLite {
  id: string
  name: string | null
  town: string | null
  state: string | null
  coordinator: string | null
}

export interface CampusTrackerRow extends Record<string, unknown> {
  person_name: string | null
  institution_name: string | null
  institution_town: string | null
  institution_state: string | null
  coordinator_name: string | null
  coordinator_phone: string | null
  branch_name: string | null
  zone_name: string | null
  afcf_portal_url: string
}

export async function campusTrackerRows(
  event: H3Event,
  scope: PortalScope,
): Promise<CampusTrackerRow[]> {
  const rows = await fetchAllScoped(
    event,
    scope,
    'campus_students',
    await campusStudentScopeFilter(event, scope, {}),
    CAMPUS_STUDENT_FIELDS,
    '-created_at',
  )
  const stripped = stripHiddenMany(scope, 'campus_students', rows)
  const institutions = new Map<string, InstitutionLite>()
  try {
    const res = await listItems<Record<string, unknown>>(
      event,
      scope,
      'campus_institutions',
      { fields: ['id', 'name', 'town', 'state', 'coordinator'], limit: 200 },
    )
    for (const row of res.data) {
      institutions.set(String(row.id), {
        id: String(row.id),
        name: typeof row.name === 'string' ? row.name : null,
        town: typeof row.town === 'string' ? row.town : null,
        state: typeof row.state === 'string' ? row.state : null,
        coordinator:
          row.coordinator != null && String(row.coordinator).length > 0
            ? String(row.coordinator)
            : null,
      })
    }
  } catch {
    // Institution names fall back to null.
  }
  const personIds = new Set<string>()
  for (const row of stripped) {
    if (row.person) personIds.add(String(row.person))
    if (row.coordinator) personIds.add(String(row.coordinator))
    const inst = row.institution ? institutions.get(String(row.institution)) : null
    if (inst?.coordinator) personIds.add(inst.coordinator)
  }
  const people = await resolvePeopleMap(event, scope, [...personIds])
  const branches = await branchNames(event, scope)
  const zones = await resolveZonesMap(event, scope)
  return stripped.map((row) => {
    const person = people.get(String(row.person ?? ''))
    const inst = row.institution
      ? (institutions.get(String(row.institution)) ?? null)
      : null
    const coordinatorId =
      row.coordinator != null && String(row.coordinator).length > 0
        ? String(row.coordinator)
        : (inst?.coordinator ?? null)
    const coordinator = coordinatorId ? people.get(coordinatorId) : undefined
    return {
      ...row,
      person_name: person?.name ?? null,
      institution_name: inst?.name ?? null,
      year_on_campus: computeYearOnCampus(
        row.admission_year == null ? null : Number(row.admission_year),
      ),
      institution_town: inst?.town ?? null,
      institution_state: inst?.state ?? null,
      coordinator_name: coordinator?.name ?? null,
      coordinator_phone: coordinator?.phone ?? null,
      branch_name: row.branch ? (branches.get(String(row.branch)) ?? null) : null,
      zone_name: row.zone ? (zones.get(String(row.zone)) ?? null) : null,
      afcf_portal_url: AFCF_PORTAL_URL,
    }
  })
}

/** Resolve a result row's person id (direct person or via campus_student). */
export async function resultPersonMap(
  event: H3Event,
  scope: PortalScope,
  rows: Array<Record<string, unknown>>,
): Promise<Map<string, string>> {
  const studentIds = [
    ...new Set(
      rows.map((row) => String(row.campus_student ?? '')).filter((id) => id.length > 0),
    ),
  ]
  const map = new Map<string, string>()
  for (let i = 0; i < studentIds.length; i += 100) {
    const chunk = studentIds.slice(i, i + 100)
    try {
      const res = await listItems<Record<string, unknown>>(
        event,
        scope,
        'campus_students',
        { filter: { id: { _in: chunk } }, fields: ['id', 'person'], limit: 100 },
      )
      for (const row of res.data) {
        if (row.person) map.set(String(row.id), String(row.person))
      }
    } catch {
      // Student link unresolved.
    }
  }
  return map
}

/**
 * People whose church profile carries an education level (undergraduate or
 * post_tertiary). The trackers merge these rows with campus_students so a
 * person marked as an undergraduate/graduate in the church database shows
 * up even before a separate campus-care record is created.
 */
export async function educationPeopleRows(
  event: H3Event,
  scope: PortalScope,
  educationLevel: 'undergraduate' | 'post_tertiary',
): Promise<Array<Record<string, unknown>>> {
  const fields = [
    'id',
    'first_name',
    'last_name',
    'preferred_name',
    'branch',
    'status',
    'education_level',
    'institution',
    'course_of_study',
    'undergraduate_level',
    'admission_year',
    'graduation_year',
    'post_tertiary_status',
  ]
  const rows = await fetchAllScoped(
    event,
    scope,
    'people',
    mergeFilters(scopeFilter(scope), { education_level: { _eq: educationLevel } }),
    fields,
  )
  return stripHiddenMany(scope, 'people', rows)
}

export function personNameFromRow(row: Record<string, unknown>): string | null {
  const preferred =
    typeof row.preferred_name === 'string' ? row.preferred_name.trim() : ''
  const first = typeof row.first_name === 'string' ? row.first_name.trim() : ''
  const last = typeof row.last_name === 'string' ? row.last_name.trim() : ''
  return [last, preferred || first].filter(Boolean).join(' ').trim() || null
}

/** Map people.undergraduate_level (100/200/...) to campus_students.level. */
export function undergradLevelFromProfile(value: unknown): string {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase()
  if (raw === '100' || raw === 'freshman') return 'freshman'
  if (raw === '200' || raw === 'sophomore') return 'sophomore'
  if (raw === '300' || raw === 'junior') return 'junior'
  if (raw === '400' || raw === 'senior') return 'senior'
  if (raw === '500' || raw === '600' || raw === 'final_year' || raw === 'final year')
    return 'final_year'
  return 'other'
}

/** Map people.post_tertiary_status to the campus_students.nysc_status stage. */
export function nyscFromPostTertiaryStatus(value: unknown): string {
  switch (String(value ?? '').trim()) {
    case 'nysc_awaiting':
      return 'waiting_callup'
    case 'nysc_serving':
      return 'serving'
    case 'postgraduate':
      return 'postgraduate'
    case 'graduated':
    default:
      return 'not_deployed'
  }
}
