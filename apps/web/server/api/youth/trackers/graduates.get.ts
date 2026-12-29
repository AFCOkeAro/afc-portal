import {
  branchCollectionScope,
  branchNames,
  can,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../utils/portal'
import {
  campusTrackerRows,
  educationPeopleRows,
  nyscFromPostTertiaryStatus,
  personNameFromRow,
  resolveZonesMap,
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
  const zoneFilter = text('zone')
  const campusRows = await campusTrackerRows(event, scope)
  const names = await branchNames(event, scope)
  const zoneNames = await resolveZonesMap(event, scope)
  const branchesRes = await listItems<Record<string, unknown>>(event, scope, 'branches', {
    filter: branchCollectionScope(scope),
    fields: ['id', 'zone'],
    limit: -1,
  }).catch(() => ({ data: [], meta: { total: 0, page: 1, limit: -1 } }))
  const branchZone = new Map(
    branchesRes.data.map((row) => [String(row.id), row.zone ? String(row.zone) : null]),
  )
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
    const branchId = person.branch ? String(person.branch) : null
    const zone = branchId ? (branchZone.get(branchId) ?? null) : null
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
      branch: branchId,
      branch_name: branchId ? (names.get(branchId) ?? null) : null,
      zone,
      zone_name: zone ? (zoneNames.get(zone) ?? null) : null,
      coordinator_name: null,
      coordinator_phone: null,
      status: 'graduated',
      notes: null,
    })
  }
  const ACTIVE_CORPS = ['not_deployed', 'waiting_callup', 'deployed', 'serving', 'exempt']
  const data = combined.filter((row) => {
    const postTertiary =
      row.source === 'people' ||
      row.status === 'graduated' ||
      row.level === 'graduated' ||
      row.nysc_status === 'completed'
    const inCorps = postTertiary && ACTIVE_CORPS.includes(String(row.nysc_status ?? ''))
    // Active NYSC members (including exempt) live on the Corps Member tab;
    // completed one-year service and post-graduate study are Graduates.
    const isGraduated = postTertiary && !inCorps
    if (!isGraduated) return false
    if (nysc && row.nysc_status !== nysc) return false
    if (afcmf === 'yes' && row.afcmf_linked !== true) return false
    if (afcmf === 'no' && row.afcmf_linked === true) return false
    if (zoneFilter && String(row.zone ?? '') !== zoneFilter) return false
    return true
  })
  data.sort((a, b) =>
    String(a.person_name ?? '').localeCompare(String(b.person_name ?? '')),
  )
  return { data, meta: { total: data.length } }
})
