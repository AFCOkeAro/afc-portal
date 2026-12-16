import { AFCF_JAMBITES_URL } from '@afc/shared'
import { branchNames, can, getPortalScope, requireCan } from '../../../utils/portal'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  campusTrackerRows,
  educationPeopleRows,
  personNameFromRow,
  undergradLevelFromProfile,
} from '../../../utils/youth-trackers'

/**
 * GET /api/youth/trackers/undergraduate?branch=&level=&afcf=&search=
 * Undergraduate tracker: institution, course, level, admission year,
 * expected graduation year, AFCF handshake, YDD check-in, home branch,
 * school branch church and campus coordinator/phone.
 *
 * Rows come from campus_students plus church people whose education_level
 * is "undergraduate" (source=people, campus_student_id=null), so someone
 * marked undergraduate on their person profile is visible before a separate
 * campus-care record exists.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const campusRows = await campusTrackerRows(event, scope)
  const names = await branchNames(event, scope)
  const peopleRows = can(scope, 'people', 'read')
    ? await educationPeopleRows(event, scope, 'undergraduate').catch(() => [])
    : []
  const campusPersonIds = new Set(
    campusRows
      .map((row) => (row.person ? String(row.person) : ''))
      .filter((id) => id.length > 0),
  )
  const combined: Array<Record<string, unknown>> = campusRows.map((row) => ({
    ...row,
    source: 'campus',
    campus_student_id: String(row.id),
  }))
  for (const person of peopleRows) {
    const pid = String(person.id ?? '')
    if (!pid || campusPersonIds.has(pid)) continue
    const personStatus = String(person.status ?? 'active')
    if (['archived', 'deceased', 'left'].includes(personStatus)) continue
    combined.push({
      id: `person:${pid}`,
      campus_student_id: null,
      source: 'people',
      person: pid,
      person_name: personNameFromRow(person),
      institution: null,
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
      branch: person.branch ? String(person.branch) : null,
      branch_name: person.branch ? (names.get(String(person.branch)) ?? null) : null,
      zone: null,
      zone_name: null,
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

  const level = text('level')
  const branch = text('branch')
  const afcf = text('afcf')
  const search = text('search')?.toLowerCase() ?? ''
  const filtered = combined.filter((row) => {
    if (row.level === 'graduated' || row.status === 'graduated') return false
    if (level && row.level !== level) return false
    if (branch && row.branch !== branch) return false
    if (afcf && row.afcf_handshake_status !== afcf) return false
    if (search) {
      const hay =
        `${row.person_name ?? ''} ${row.course ?? ''} ${row.institution_name ?? ''}`.toLowerCase()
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
    return {
      ...row,
      contact_count: summary?.count ?? 0,
      last_contact_date: summary?.last_date ?? null,
      last_contact_mode: summary?.last_mode ?? null,
    }
  })
  data.sort((a, b) =>
    String(a.person_name ?? '').localeCompare(String(b.person_name ?? '')),
  )
  return { data, meta: { total: data.length } }
})
