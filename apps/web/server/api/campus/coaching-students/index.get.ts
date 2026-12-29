import { COACHING_STUDENT_FIELDS, programmeChildFilter } from '../../../utils/campus'
import {
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
} from '../../../utils/portal'

/** GET /api/campus/coaching-students?programme= — student subject enrolments with names. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'coaching_students', 'read')
  const query = getQuery(event)
  const programme =
    typeof query.programme === 'string' && query.programme.length > 0
      ? query.programme
      : null
  const limit = Math.min(500, Math.max(1, Number(query.limit) || 500))
  const scopeFilter = await programmeChildFilter(event, scope)
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'coaching_students',
    {
      filter: mergeFilters(
        scopeFilter,
        programme ? { programme: { _eq: programme } } : undefined,
      ),
      fields: COACHING_STUDENT_FIELDS,
      sort: '-created_at',
      limit,
    },
  )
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
  const personNames = new Map<string, string>()
  if (personIds.length > 0 && can(scope, 'people', 'read')) {
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: { id: { _in: personIds } },
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      limit: personIds.length,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const person of people.data) {
      const first = String(person.first_name ?? '').trim()
      const last = String(person.last_name ?? '').trim()
      const preferred = String(person.preferred_name ?? '').trim()
      const name = [preferred || first, last].filter(Boolean).join(' ').trim()
      personNames.set(String(person.id), name || 'Unnamed')
    }
  }
  const programmeNames = new Map<string, { name: string; exam: string }>()
  if (programmeIds.length > 0 && can(scope, 'coaching_programmes', 'read')) {
    const programmes = await listItems<Record<string, unknown>>(
      event,
      scope,
      'coaching_programmes',
      {
        filter: { id: { _in: programmeIds } },
        fields: ['id', 'name', 'exam'],
        limit: programmeIds.length,
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const row of programmes.data) {
      programmeNames.set(String(row.id), {
        name: String(row.name ?? ''),
        exam: String(row.exam ?? ''),
      })
    }
  }
  const data = result.data.map((row) => {
    const prog = row.programme ? programmeNames.get(String(row.programme)) : undefined
    return {
      ...row,
      subjects: Array.isArray(row.subjects) ? row.subjects : [],
      person_name: row.person ? (personNames.get(String(row.person)) ?? null) : null,
      programme_name: prog?.name ?? null,
      programme_exam: prog?.exam ?? null,
    }
  })
  return { data, meta: { total: data.length } }
})
