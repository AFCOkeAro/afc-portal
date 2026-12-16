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
 * person) to the candidate's latest WAEC breakdown. Only candidates with
 * WAEC or UTME results are listed here; the same candidate set feeds the
 * record-admission picker on the page.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'exam_results', 'read')
  const scopeFilter = campusOutcomeScopeFilter(scope, ['campus_student', 'person'])
  const [admissions, waec, utme] = await Promise.all([
    fetchAllScoped(
      event,
      scope,
      'exam_results',
      mergeFilters(scopeFilter, { exam: { _eq: 'admission' } }),
      EXAM_RESULT_FIELDS,
      '-exam_year',
    ),
    fetchAllScoped(
      event,
      scope,
      'exam_results',
      mergeFilters(scopeFilter, { exam: { _eq: 'waec' } }),
      EXAM_RESULT_FIELDS,
      '-exam_year',
    ),
    fetchAllScoped(
      event,
      scope,
      'exam_results',
      mergeFilters(scopeFilter, { exam: { _eq: 'utme' } }),
      EXAM_RESULT_FIELDS,
      '-exam_year',
    ),
  ])
  const strippedAdmissionsAll = stripResults(scope, admissions)
  const strippedWaec = stripResults(scope, waec)
  const strippedUtme = stripResults(scope, utme)
  const studentToPerson = await resultPersonMap(event, scope, [
    ...strippedAdmissionsAll,
    ...strippedWaec,
    ...strippedUtme,
  ])
  const personOf = (row: Record<string, unknown>): string =>
    row.person
      ? String(row.person)
      : row.campus_student
        ? (studentToPerson.get(String(row.campus_student)) ?? '')
        : ''

  const candidateIds = new Set<string>()
  for (const row of [...strippedWaec, ...strippedUtme]) {
    const pid = personOf(row)
    if (pid) candidateIds.add(pid)
  }
  const strippedAdmissions = strippedAdmissionsAll.filter((row) => {
    const pid = personOf(row)
    return pid.length > 0 && candidateIds.has(pid)
  })
  const waecByPerson = new Map<string, ReturnType<typeof examBreakdown>>()
  for (const row of strippedWaec) {
    const pid = personOf(row)
    if (!pid) continue
    const breakdown = examBreakdown('waec', row.scores)
    if (!waecByPerson.has(pid)) waecByPerson.set(pid, breakdown)
  }
  const personIds = [
    ...new Set(
      [...strippedAdmissions.map(personOf), ...candidateIds].filter(
        (id) => id.length > 0,
      ),
    ),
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
  const candidates = [...candidateIds]
    .map((id) => ({
      id,
      name: people.get(id)?.name ?? id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return { data, meta: { total: data.length }, candidates }
})
