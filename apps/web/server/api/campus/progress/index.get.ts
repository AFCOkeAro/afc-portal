import {
  campusProgressScopeFilter,
  COACHING_PROGRESS_FIELDS,
} from '../../../utils/campus'
import {
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
} from '../../../utils/portal'

/**
 * GET /api/campus/progress?programme=&campus_student=
 *
 * Coaching assessments (AFC-484, US-C2 AC2). Scope resolves through the
 * parent programme. Score reads stay coordinator/branch-admin-own scoped
 * via the route filter; the collection carries no score column restriction
 * of its own (expansion §11.1 names students/results/support, and the
 * route policy is the enforcement point here).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'coaching_progress', 'read')

  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }

  const programme = text('programme')
  const student = text('campus_student') ?? text('student')
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 50))

  // F1: programme AND student scope (intersect) — an area-wide programme
  // alone must not expose another branch's students.
  const scopeFilter = await campusProgressScopeFilter(event, scope)

  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'coaching_progress',
    {
      filter: mergeFilters(
        scopeFilter,
        programme ? { programme: { _eq: programme } } : undefined,
        student ? { campus_student: { _eq: student } } : undefined,
      ),
      fields: COACHING_PROGRESS_FIELDS,
      sort: '-progress_date',
      page,
      limit,
    },
  )

  const campusStudentIds = [
    ...new Set(
      result.data
        .map((row) => row.campus_student)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
  const personIds = [
    ...new Set(
      result.data
        .map((row) => row.person)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
  const programmeIds = [
    ...new Set(
      result.data
        .map((row) => row.programme)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
  const studentPerson = new Map<string, string>()
  if (campusStudentIds.length > 0 && can(scope, 'campus_students', 'read')) {
    const students = await listItems<{ id: string; person?: string | null }>(
      event,
      scope,
      'campus_students',
      {
        filter: { id: { _in: campusStudentIds } },
        fields: ['id', 'person'],
        limit: campusStudentIds.length,
      },
    ).catch(() => ({ data: [] as Array<{ id: string; person?: string | null }> }))
    for (const row of students.data) {
      if (row.person) studentPerson.set(String(row.id), String(row.person))
    }
  }
  const allPersonIds = [
    ...new Set([
      ...personIds,
      ...[...studentPerson.values()].filter((id) => typeof id === 'string' && id),
    ]),
  ]
  const personNames = new Map<string, string>()
  if (allPersonIds.length > 0 && can(scope, 'people', 'read')) {
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: { id: { _in: allPersonIds } },
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      limit: allPersonIds.length,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const person of people.data) {
      const name =
        String(person.preferred_name ?? '').trim() ||
        [person.first_name, person.last_name].filter(Boolean).join(' ').trim()
      personNames.set(String(person.id), name || 'Unnamed')
    }
  }
  const programmeNames = new Map<string, string>()
  if (programmeIds.length > 0 && can(scope, 'coaching_programmes', 'read')) {
    const programmes = await listItems<Record<string, unknown>>(
      event,
      scope,
      'coaching_programmes',
      {
        filter: { id: { _in: programmeIds } },
        fields: ['id', 'name'],
        limit: programmeIds.length,
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const programme of programmes.data) {
      programmeNames.set(String(programme.id), String(programme.name ?? ''))
    }
  }
  return {
    data: result.data.map((row) => {
      const pid =
        (row.person ? String(row.person) : '') ||
        (row.campus_student ? (studentPerson.get(String(row.campus_student)) ?? '') : '')
      return {
        ...row,
        student_name: pid ? (personNames.get(pid) ?? null) : null,
        programme_name: row.programme
          ? (programmeNames.get(String(row.programme)) ?? null)
          : null,
      }
    }),
    meta: { total: result.meta.total, page, limit },
  }
})
