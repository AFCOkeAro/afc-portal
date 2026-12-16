import { examBreakdown } from '@afc/shared'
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
 * GET /api/youth/trackers/exams?exam=waec|utme&year=
 * WAEC/UTME results with structured subject breakdown, credits, English/
 * Maths credit flags and UTME totals.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'exam_results', 'read')
  const query = getQuery(event)
  const exam = query.exam === 'waec' || query.exam === 'utme' ? query.exam : undefined
  const year =
    typeof query.year === 'string' && /^\d{4}$/.test(query.year)
      ? Number(query.year)
      : undefined
  const filter = mergeFilters(
    campusOutcomeScopeFilter(scope, ['campus_student', 'person']),
    exam ? { exam: { _eq: exam } } : { exam: { _in: ['waec', 'utme'] } },
    year ? { exam_year: { _eq: year } } : undefined,
  )
  const rows = await fetchAllScoped(
    event,
    scope,
    'exam_results',
    filter,
    EXAM_RESULT_FIELDS,
    '-exam_year',
  )
  const stripped = stripResults(scope, rows)
  const studentToPerson = await resultPersonMap(event, scope, stripped)
  const personIds: string[] = []
  for (const row of stripped) {
    const pid = row.person
      ? String(row.person)
      : row.campus_student
        ? (studentToPerson.get(String(row.campus_student)) ?? '')
        : ''
    if (pid) personIds.push(pid)
  }
  const people = await resolvePeopleMap(event, scope, personIds)
  const data = stripped.map((row) => {
    const pid = row.person
      ? String(row.person)
      : row.campus_student
        ? (studentToPerson.get(String(row.campus_student)) ?? '')
        : ''
    const person = pid ? people.get(pid) : undefined
    const breakdown = examBreakdown(String(row.exam ?? ''), row.scores)
    return {
      ...row,
      person_name: person?.name ?? null,
      breakdown,
    }
  })
  return { data, meta: { total: data.length } }
})
