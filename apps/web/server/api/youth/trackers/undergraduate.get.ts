import {
  AFCF_JAMBITES_URL,
  YOUTH_OFFICER_ROLE_LABELS,
  computeYearOnCampus,
} from '@afc/shared'
import {
  branchCollectionScope,
  can,
  createItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../utils/portal'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  campusTrackerRows,
  educationPeopleRows,
  personNameFromRow,
  resolveZonesMap,
  undergradLevelFromProfile,
} from '../../../utils/youth-trackers'
import { enrichOfficers, fetchAllOfficers } from '../../../utils/youth-officers'

interface BranchLite {
  id: string
  name: string
  zone: string | null
  area: string | null
}

/**
 * GET /api/youth/trackers/undergraduate?branch=&zone=&level=&afcf=&search=
 * Undergraduate tracker: institution, course, level, admission year,
 * expected graduation year, AFCF handshake, YDD check-in, home branch,
 * school branch church, home youth officer and campus coordinator/phone.
 *
 * People marked education_level=undergraduate are automatically enrolled as
 * campus_students records on the first read when the caller can create
 * (source=people fallback rows remain read-only if creation failed). Rows
 * support zone filtering and carry the branch youth officer assignment.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }

  const [branchesRes, zoneNames] = await Promise.all([
    listItems<Record<string, unknown>>(event, scope, 'branches', {
      filter: branchCollectionScope(scope),
      fields: ['id', 'name', 'zone', 'area'],
      limit: -1,
    }).catch(() => ({ data: [], meta: { total: 0, page: 1, limit: -1 } })),
    resolveZonesMap(event, scope),
  ])
  const branchMap = new Map<string, BranchLite>()
  for (const row of branchesRes.data) {
    branchMap.set(String(row.id), {
      id: String(row.id),
      name: String(row.name ?? ''),
      zone: row.zone ? String(row.zone) : null,
      area: row.area ? String(row.area) : null,
    })
  }
  const names = new Map<string, string>(
    [...branchMap.values()].map((b) => [b.id, b.name]),
  )

  const peopleRows = can(scope, 'people', 'read')
    ? await educationPeopleRows(event, scope, 'undergraduate').catch(() => [])
    : []
  const peopleById = new Map(peopleRows.map((row) => [String(row.id), row] as const))
  let campusRows = await campusTrackerRows(event, scope)

  // Automatic campus-care record creation once a People record shows the
  // person is on campus (education_level=undergraduate).
  if (can(scope, 'campus_students', 'create') && peopleRows.length > 0) {
    const existing = new Set(
      campusRows.map((row) => (row.person ? String(row.person) : '')).filter(Boolean),
    )
    const missing = peopleRows.filter((person) => {
      const pid = String(person.id ?? '')
      if (!pid || existing.has(pid)) return false
      const status = String(person.status ?? 'active')
      return !['archived', 'deceased', 'left'].includes(status)
    })
    let createdAny = false
    for (const person of missing) {
      const pid = String(person.id)
      const branchId = person.branch ? String(person.branch) : null
      const branch = branchId ? branchMap.get(branchId) : undefined
      const now = new Date().toISOString()
      try {
        await createItem(event, scope, 'campus_students', {
          person: pid,
          institution: null,
          course:
            typeof person.course_of_study === 'string' &&
            person.course_of_study.trim().length > 0
              ? person.course_of_study.trim()
              : null,
          level: undergradLevelFromProfile(person.undergraduate_level),
          admission_year:
            person.admission_year == null ? null : Number(person.admission_year),
          graduation_year:
            person.graduation_year == null ? null : Number(person.graduation_year),
          coordinator: null,
          home_officer: null,
          afcf_handshake_status: 'not_contacted',
          afcf_handshake_date: null,
          afcmf_linked: false,
          nysc_status: 'not_deployed',
          nysc_deployment: null,
          next_checkup_date: null,
          school_branch: null,
          checkin_date: null,
          branch: branchId,
          zone: branch?.zone ?? null,
          status: String(person.status ?? 'active') === 'active' ? 'active' : 'inactive',
          notes: null,
          created_at: now,
          updated_at: now,
        })
        createdAny = true
      } catch {
        // Leave the read-only people fallback row for this person.
      }
    }
    if (createdAny) campusRows = await campusTrackerRows(event, scope)
  }

  const campusPersonIds = new Set(
    campusRows.map((row) => (row.person ? String(row.person) : '')).filter(Boolean),
  )
  const combined: Array<Record<string, unknown>> = campusRows.map((row) => {
    const person = row.person ? peopleById.get(String(row.person)) : undefined
    return {
      ...row,
      source: 'campus',
      campus_student_id: String(row.id),
      institution_name:
        row.institution_name ??
        (person && typeof person.institution === 'string' && person.institution.trim()
          ? person.institution.trim()
          : null),
      course:
        row.course ??
        (person && typeof person.course_of_study === 'string'
          ? person.course_of_study
          : null),
      branch_name:
        row.branch_name ?? (row.branch ? (names.get(String(row.branch)) ?? null) : null),
    }
  })
  for (const person of peopleRows) {
    const pid = String(person.id ?? '')
    if (!pid || campusPersonIds.has(pid)) continue
    const personStatus = String(person.status ?? 'active')
    if (['archived', 'deceased', 'left'].includes(personStatus)) continue
    const branchId = person.branch ? String(person.branch) : null
    const branch = branchId ? branchMap.get(branchId) : undefined
    const zone = branch?.zone ?? null
    combined.push({
      id: `person:${pid}`,
      campus_student_id: null,
      source: 'people',
      person: pid,
      person_name: personNameFromRow(person),
      institution: null,
      campus: null,
      campus_match_status: 'unmatched',
      campus_match_note: null,
      institution_name:
        typeof person.institution === 'string' && person.institution.trim().length > 0
          ? person.institution.trim()
          : null,
      institution_town: null,
      institution_state: null,
      course:
        typeof person.course_of_study === 'string' &&
        person.course_of_study.trim().length > 0
          ? person.course_of_study.trim()
          : null,
      level: undergradLevelFromProfile(person.undergraduate_level),
      undergraduate_level:
        person.undergraduate_level != null ? String(person.undergraduate_level) : null,
      admission_year:
        person.admission_year == null ? null : Number(person.admission_year),
      graduation_year:
        person.graduation_year == null ? null : Number(person.graduation_year),
      afcf_handshake_status: 'not_contacted',
      afcf_handshake_date: null,
      afcmf_linked: false,
      nysc_status: 'not_deployed',
      nysc_deployment: null,
      school_branch: null,
      checkin_date: null,
      next_checkup_date: null,
      home_officer: null,
      branch: branchId,
      branch_name: branch?.name ?? (branchId ? (names.get(branchId) ?? null) : null),
      zone,
      zone_name: zone ? (zoneNames.get(zone) ?? null) : null,
      coordinator_name: null,
      coordinator_phone: null,
      afcf_portal_url: AFCF_JAMBITES_URL,
      status: personStatus === 'active' ? 'active' : 'inactive',
      notes: null,
      contact_count: 0,
      last_contact_date: null,
      last_contact_mode: null,
    })
  }

  // Home branch youth officer enrichment.
  const officerMap = new Map<string, Record<string, unknown>>()
  if (can(scope, 'youth_officers', 'read')) {
    try {
      const officerRows = await enrichOfficers(
        event,
        await fetchAllOfficers(event, scope),
      )
      for (const officer of officerRows) officerMap.set(String(officer.id), officer)
    } catch {
      // Officer names stay null if the officer register read failed.
    }
  }
  for (const row of combined) {
    const officerId = row.home_officer ? String(row.home_officer) : ''
    const officer = officerId ? officerMap.get(officerId) : undefined
    row.home_officer_name = officer ? (officer.person_name ?? null) : null
    row.home_officer_phone = officer ? (officer.person_phone ?? null) : null
    row.home_officer_role = officer ? (officer.role ?? null) : null
    row.home_officer_role_label = officer
      ? (YOUTH_OFFICER_ROLE_LABELS[String(officer.role)] ?? officer.role ?? null)
      : null
  }

  const level = text('level')
  const branch = text('branch')
  const zoneFilter = text('zone')
  const afcf = text('afcf')
  const search = text('search')?.toLowerCase() ?? ''
  const filtered = combined.filter((row) => {
    if (row.level === 'graduated' || row.status === 'graduated') return false
    if (level && row.level !== level) return false
    if (branch && row.branch !== branch) return false
    if (zoneFilter && String(row.zone ?? '') !== zoneFilter) return false
    if (afcf && row.afcf_handshake_status !== afcf) return false
    if (search) {
      const hay =
        `${row.person_name ?? ''} ${row.course ?? ''} ${row.institution_name ?? ''} ${row.campus ?? ''} ${row.branch_name ?? ''} ${row.zone_name ?? ''}`.toLowerCase()
      if (!hay.includes(search)) return false
    }
    return true
  })
  const studentIds = filtered
    .filter((row) => row.source === 'campus')
    .map((row) => String(row.id))
  const contactSummary = new Map<
    string,
    { count: number; last_date: string | null; last_mode: string | null }
  >()
  if (studentIds.length > 0) {
    try {
      const serverToken =
        String(useRuntimeConfig(event).directusServerToken ?? '') ||
        (await directusAdminToken(event))
      const logs = await directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/undergraduate_contact_logs',
        {
          accessToken: serverToken,
          query: {
            filter: { campus_student: { _in: studentIds } },
            fields: 'campus_student,contact_date,contact_mode',
            sort: '-contact_date,-created_at',
            limit: 2000,
          },
        },
      ).catch(() => ({ data: [] }))
      for (const log of logs.data ?? []) {
        const key = String(log.campus_student ?? '')
        if (!key) continue
        const current = contactSummary.get(key) ?? {
          count: 0,
          last_date: null,
          last_mode: null,
        }
        current.count += 1
        if (!current.last_date) {
          current.last_date =
            typeof log.contact_date === 'string' ? log.contact_date : null
          current.last_mode =
            typeof log.contact_mode === 'string' ? log.contact_mode : null
        }
        contactSummary.set(key, current)
      }
    } catch {
      // Contact enrichment is best-effort; the tracker rows still render.
    }
  }
  const data: Array<Record<string, unknown>> = filtered.map((row) => {
    const summary =
      row.source === 'campus' ? contactSummary.get(String(row.id)) : undefined
    const admissionYear = row.admission_year == null ? null : Number(row.admission_year)
    return {
      ...row,
      year_on_campus: computeYearOnCampus(admissionYear),
      contact_count: summary?.count ?? 0,
      last_contact_date: summary?.last_date ?? null,
      last_contact_mode: summary?.last_mode ?? null,
    }
  })
  data.sort((a, b) =>
    String(a.person_name ?? '').localeCompare(String(b.person_name ?? '')),
  )
  const byAdmissionYear: Record<string, number> = {}
  const byLevel: Record<string, number> = {}
  const byYearOnCampus: Record<string, number> = {}
  const byCampusMatch: Record<string, number> = {
    unmatched: 0,
    matched: 0,
    needs_call: 0,
  }
  for (const row of data) {
    const admission = row.admission_year == null ? null : String(row.admission_year)
    if (admission) byAdmissionYear[admission] = (byAdmissionYear[admission] ?? 0) + 1
    const levelKey = String(row.level ?? 'other')
    byLevel[levelKey] = (byLevel[levelKey] ?? 0) + 1
    const yearOn = row.year_on_campus == null ? null : String(row.year_on_campus)
    if (yearOn) byYearOnCampus[yearOn] = (byYearOnCampus[yearOn] ?? 0) + 1
    const match = String(row.campus_match_status ?? 'unmatched')
    byCampusMatch[match] = (byCampusMatch[match] ?? 0) + 1
  }
  return {
    data,
    meta: {
      total: data.length,
      byAdmissionYear,
      byLevel,
      byYearOnCampus,
      byCampusMatch,
      checkedIn: data.filter(
        (row) =>
          typeof row.checkin_date === 'string' && String(row.checkin_date).length > 0,
      ).length,
    },
  }
})
