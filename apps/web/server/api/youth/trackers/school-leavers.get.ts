import {
  POST_SECONDARY_STATUS_LABELS,
  YOUTH_CANDIDATE_STATUS_LABELS,
  examBreakdown,
} from '@afc/shared'
import {
  branchNames,
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
} from '../../../utils/portal'
import {
  campusOutcomeScopeFilter,
  EXAM_RESULT_FIELDS,
  stripResults,
} from '../../../utils/campus'
import {
  fetchAllScoped,
  personNameFromRow,
  resultPersonMap,
} from '../../../utils/youth-trackers'

interface CandidateProfile {
  candidate_status: string | null
  secondary_class: string | null
  education_level: string | null
}

/**
 * GET /api/youth/trackers/school-leavers — school-leaver candidates from the
 * church database (post_secondary people with awaiting-result /
 * processing-admission status, plus completed-secondary youth profiles) with
 * their WAEC/UTME result presence. Not the whole church directory.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'read')

  const personFields = [
    'id',
    'first_name',
    'last_name',
    'preferred_name',
    'branch',
    'status',
    'education_level',
    'post_secondary_status',
    'post_secondary_level',
    'secondary_level',
    'secondary_department',
    'institution',
    'course_of_study',
    'waec_subjects',
    'utme_subjects',
  ]
  const peopleRows = await fetchAllScoped(
    event,
    scope,
    'people',
    mergeFilters(scopeFilter(scope), {
      _or: [
        { education_level: { _eq: 'post_secondary' } },
        { post_secondary_status: { _nnull: true } },
      ],
    }),
    personFields,
    'last_name,first_name',
  )
  const peopleById = new Map<string, Record<string, unknown>>()
  for (const row of peopleRows) peopleById.set(String(row.id), row)

  const profilesByPerson = new Map<string, CandidateProfile>()
  if (can(scope, 'youth_profiles', 'read')) {
    const profiles = await listItems<Record<string, unknown>>(
      event,
      scope,
      'youth_profiles',
      {
        filter: mergeFilters(scopeFilter(scope), {
          _or: [
            { secondary_class: { _eq: 'completed' } },
            { candidate_status: { _nnull: true } },
          ],
        }),
        fields: [
          'person',
          'candidate_status',
          'secondary_class',
          'education_level',
          'status',
        ],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    const extraPersonIds: string[] = []
    for (const row of profiles.data) {
      const pid = String(row.person ?? '')
      if (!pid) continue
      profilesByPerson.set(pid, {
        candidate_status:
          typeof row.candidate_status === 'string' ? row.candidate_status : null,
        secondary_class:
          typeof row.secondary_class === 'string' ? row.secondary_class : null,
        education_level:
          typeof row.education_level === 'string' ? row.education_level : null,
      })
      if (!peopleById.has(pid)) extraPersonIds.push(pid)
    }
    if (extraPersonIds.length > 0) {
      const extraPeople = await fetchAllScoped(
        event,
        scope,
        'people',
        mergeFilters(scopeFilter(scope), { id: { _in: extraPersonIds } }),
        personFields,
      )
      for (const row of extraPeople) peopleById.set(String(row.id), row)
    }
  }

  const resultsByPerson = new Map<string, Array<Record<string, unknown>>>()
  if (can(scope, 'exam_results', 'read') && peopleById.size > 0) {
    const resultRows = await fetchAllScoped(
      event,
      scope,
      'exam_results',
      mergeFilters(campusOutcomeScopeFilter(scope, ['campus_student', 'person']), {
        exam: { _in: ['waec', 'utme'] },
      }),
      EXAM_RESULT_FIELDS,
      '-exam_year',
    )
    const stripped = stripResults(scope, resultRows)
    const studentToPerson = await resultPersonMap(event, scope, stripped)
    for (const row of stripped) {
      const pid = row.person
        ? String(row.person)
        : row.campus_student
          ? (studentToPerson.get(String(row.campus_student)) ?? '')
          : ''
      if (!pid || !peopleById.has(pid)) continue
      const breakdown = examBreakdown(String(row.exam ?? ''), row.scores)
      const list = resultsByPerson.get(pid) ?? []
      list.push({ ...row, id: String(row.id), person: pid, breakdown })
      resultsByPerson.set(pid, list)
    }
  }

  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  const data = [...peopleById.entries()]
    .map(([pid, person]) => {
      const profile = profilesByPerson.get(pid)
      const postSecondary =
        typeof person.post_secondary_status === 'string'
          ? person.post_secondary_status
          : null
      const candidateStatus = profile?.candidate_status ?? null
      const schoolStatus =
        postSecondary ?? candidateStatus ?? profile?.secondary_class ?? 'school_leaver'
      const schoolStatusLabel =
        (postSecondary
          ? (POST_SECONDARY_STATUS_LABELS as Record<string, string>)[postSecondary]
          : null) ??
        (candidateStatus
          ? (YOUTH_CANDIDATE_STATUS_LABELS as Record<string, string>)[candidateStatus]
          : null) ??
        (profile?.secondary_class === 'completed'
          ? 'Completed secondary'
          : 'School leaver')
      const results = resultsByPerson.get(pid) ?? []
      return {
        id: pid,
        person: pid,
        person_name: personNameFromRow(person),
        branch: person.branch ? String(person.branch) : null,
        branch_name: person.branch ? (names.get(String(person.branch)) ?? null) : null,
        education_level:
          typeof person.education_level === 'string' ? person.education_level : null,
        post_secondary_status: postSecondary,
        post_secondary_level:
          typeof person.post_secondary_level === 'string'
            ? person.post_secondary_level
            : null,
        candidate_status: candidateStatus,
        secondary_class: profile?.secondary_class ?? null,
        school_status: schoolStatus,
        school_status_label: schoolStatusLabel,
        institution: typeof person.institution === 'string' ? person.institution : null,
        course_of_study:
          typeof person.course_of_study === 'string' ? person.course_of_study : null,
        waec_subjects: Array.isArray(person.waec_subjects)
          ? person.waec_subjects.map((subject) => String(subject))
          : [],
        utme_subjects: Array.isArray(person.utme_subjects)
          ? person.utme_subjects.map((subject) => String(subject))
          : [],
        results,
        result_count: results.length,
        result_status: results.length > 0 ? 'recorded' : 'missing',
        has_result: results.length > 0,
      }
    })
    .sort((a, b) =>
      String(a.person_name ?? '').localeCompare(String(b.person_name ?? '')),
    )

  return { data, meta: { total: data.length } }
})
