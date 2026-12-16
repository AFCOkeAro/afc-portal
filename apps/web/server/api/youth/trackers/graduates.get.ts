import { branchNames, can, getPortalScope, requireCan } from '../../../utils/portal'
import {
  campusTrackerRows,
  educationPeopleRows,
  nyscFromPostTertiaryStatus,
  personNameFromRow,
} from '../../../utils/youth-trackers'

/**
 * GET /api/youth/trackers/graduates?nysc=&afcmf=
 * Graduate tracker: awaiting NYSC callup, serving the nation, AFCMF
 * handshake and completed service (via nysc_status + afcmf_linked), merged
 * with church people whose education_level is "post_tertiary" so graduates
 * appear from the people database before a campus-care record exists.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const nysc = text('nysc')
  const afcmf = text('afcmf')
  const campusRows = await campusTrackerRows(event, scope)
  const names = await branchNames(event, scope)
  const peopleRows = can(scope, 'people', 'read')
    ? await educationPeopleRows(event, scope, 'post_tertiary').catch(() => [])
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
    post_tertiary_status: null,
  }))
  for (const person of peopleRows) {
    const pid = String(person.id ?? '')
    if (!pid || campusPersonIds.has(pid)) continue
    const personStatus = String(person.status ?? 'active')
    if (['archived', 'deceased', 'left'].includes(personStatus)) continue
    const postTertiary =
      typeof person.post_tertiary_status === 'string' ? person.post_tertiary_status : null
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
      level: 'graduated',
      graduation_year:
        person.graduation_year == null ? null : Number(person.graduation_year),
      nysc_status: nyscFromPostTertiaryStatus(postTertiary),
      nysc_deployment: null,
      post_tertiary_status: postTertiary,
      afcmf_linked: false,
      afcf_handshake_status: 'not_contacted',
      afcf_handshake_date: null,
      checkin_date: null,
      next_checkup_date: null,
      branch: person.branch ? String(person.branch) : null,
      branch_name: person.branch ? (names.get(String(person.branch)) ?? null) : null,
      zone: null,
      zone_name: null,
      coordinator_name: null,
      coordinator_phone: null,
      status: 'graduated',
      notes: null,
    })
  }
  const data = combined.filter((row) => {
    const isGraduated =
      row.source === 'people' ||
      row.status === 'graduated' ||
      row.level === 'graduated' ||
      ['waiting_callup', 'deployed', 'serving', 'completed', 'exempt'].includes(
        String(row.nysc_status ?? ''),
      )
    if (!isGraduated) return false
    if (nysc && row.nysc_status !== nysc) return false
    if (afcmf === 'yes' && row.afcmf_linked !== true) return false
    if (afcmf === 'no' && row.afcmf_linked === true) return false
    return true
  })
  data.sort((a, b) =>
    String(a.person_name ?? '').localeCompare(String(b.person_name ?? '')),
  )
  return { data, meta: { total: data.length } }
})
