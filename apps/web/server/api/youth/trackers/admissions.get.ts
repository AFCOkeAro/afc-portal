import { AFCF_JAMBITES_URL, examBreakdown } from '@afc/shared'
import { getPortalScope, mergeFilters, requireCan } from '../../../utils/portal'
import {
  campusOutcomeScopeFilter,
  EXAM_RESULT_FIELDS,
  stripResults,
} from '../../../utils/campus'
import {
  fetchAllScoped,
  resolvePeopleMap,
  resultPersonMap,
} from '../../../utils/youth-trackers'

/**
 * GET /api/youth/trackers/admissions — admission rows joined (in memory, by
 * person) to the candidate's latest WAEC breakdown: credits, English/Maths
 * credit flags, five-credit check and the AFCF Jambites handshake link.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'exam_results', 'read')
  const scopeFilter = campusOutcomeScopeFilter(scope, ['campus_student', 'person'])
  const admissions = await fetchAllScoped(
    event,
    scope,
    'exam_results',
    mergeFilters(scopeFilter, { exam: { _eq: 'admission' } }),
    EXAM_RESULT_FIELDS,
    '-exam_year',
  )
  const waec = await fetchAllScoped(
    event,
    scope,
    'exam_results',
    mergeFilters(scopeFilter, { exam: { _eq: 'waec' } }),
    EXAM_RESULT_FIELDS,
    '-exam_year',
  )
  const strippedAdmissions = stripResults(scope, admissions)
  const strippedWaec = stripResults(scope, waec)
  const studentToPerson = await resultPersonMap(event, scope, [
    ...strippedAdmissions,
    ...strippedWaec,
  ])
  const personOf = (row: Record<string, unknown>): string =>
    row.person
      ? String(row.person)
      : row.campus_student
        ? (studentToPerson.get(String(row.campus_student)) ?? '')
        : ''
  const waecByPerson = new Map<string, ReturnType<typeof examBreakdown>>()
  for (const row of strippedWaec) {
    const pid = personOf(row)
    if (!pid) continue
    const breakdown = examBreakdown('waec', row.scores)
    if (!waecByPerson.has(pid)) waecByPerson.set(pid, breakdown)
  }
  const personIds = [
    ...new Set(strippedAdmissions.map(personOf).filter((id) => id.length > 0)),
  ]
  const people = await resolvePeopleMap(event, scope, personIds)
  const data = strippedAdmissions.map((row) => {
    const pid = personOf(row)
    const person = pid ? people.get(pid) : undefined
    const waecBreakdown = pid ? waecByPerson.get(pid) : undefined
    return {
      ...row,
      person_id: pid || null,
      person_name: person?.name ?? null,
      course: row.course ?? null,
      waec: waecBreakdown ?? null,
      credits: waecBreakdown?.credits ?? 0,
      english_credit: waecBreakdown?.englishCredit ?? false,
      maths_credit: waecBreakdown?.mathsCredit ?? false,
      five_credits: waecBreakdown?.fiveCredits ?? false,
      afcf_url: AFCF_JAMBITES_URL,
    }
  })
  return { data, meta: { total: data.length } }
})
