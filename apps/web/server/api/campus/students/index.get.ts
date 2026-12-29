import { computeYearOnCampus } from '@afc/shared'
import { loadCampusDirectory } from '../../../utils/campus-institutions'
import {
  campusStudentScopeFilter,
  CAMPUS_STUDENT_FIELDS,
  stripStudents,
} from '../../../utils/campus'
import {
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
} from '../../../utils/portal'

/**
 * GET /api/campus/students?branch=&zone=&level=&nysc_status=&status=
 *
 * Campus students (AFC-484, US-C4/US-C5). Scope resolves on the student's
 * own branch/zone denorm. financial_support_total is stripped per the role
 * matrix (§11.1) before rows leave the server.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')

  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }

  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 25))

  const scopeFilter = await campusStudentScopeFilter(event, scope, {
    branch: text('branch'),
    zone: text('zone'),
  })

  const level = text('level')
  const nysc = text('nysc_status')
  const status = text('status')

  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'campus_students',
    {
      filter: mergeFilters(
        scopeFilter,
        level ? { level: { _eq: level } } : undefined,
        nysc ? { nysc_status: { _eq: nysc } } : undefined,
        status ? { status: { _eq: status } } : undefined,
      ),
      fields: CAMPUS_STUDENT_FIELDS,
      sort: '-created_at',
      page,
      limit,
    },
  )

  const stripped = stripStudents(scope, result.data)
  const relatedIds = [
    ...new Set(
      stripped
        .flatMap((row: Record<string, unknown>) => [
          row.person,
          row.mentor_person,
          row.poc_person,
        ])
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
  const personNames = new Map<string, string>()
  if (relatedIds.length > 0 && can(scope, 'people', 'read')) {
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: { id: { _in: relatedIds } },
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      limit: relatedIds.length,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const person of people.data) {
      const name =
        String(person.preferred_name ?? '').trim() ||
        [person.first_name, person.last_name].filter(Boolean).join(' ').trim()
      personNames.set(String(person.id), name || 'Unnamed')
    }
  }
  const nameOf = (value: unknown): string | null =>
    typeof value === 'string' && value ? (personNames.get(value) ?? null) : null
  const institutionNames = new Map<string, string>()
  try {
    const directory = await loadCampusDirectory(event)
    for (const row of directory) {
      institutionNames.set(row.id, row.name)
    }
  } catch {
    // Institution names are best-effort enrichment.
  }
  return {
    data: stripped.map((row: Record<string, unknown>) => ({
      ...row,
      person_name: nameOf(row.person),
      mentor_name: nameOf(row.mentor_person),
      poc_name: nameOf(row.poc_person),
      institution_name: row.institution
        ? (institutionNames.get(String(row.institution)) ?? null)
        : null,
      year_on_campus: computeYearOnCampus(
        row.admission_year == null ? null : Number(row.admission_year),
      ),
    })),
    meta: { total: result.meta.total, page, limit },
  }
})
