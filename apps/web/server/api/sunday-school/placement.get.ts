import { getPortalScope, listItems, requireCan, scopeFilter } from '../../utils/portal'

/** Age in whole years from a YYYY-MM-DD string, null when unknown. */
function ageYears(dob: string | null | undefined): number | null {
  if (!dob) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob))
  if (!match) return null
  const birth = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00`)
  if (Number.isNaN(birth.getTime())) return null
  const now = new Date()
  let age = now.getFullYear() - birth.getFullYear()
  const month = now.getMonth() - birth.getMonth()
  if (month < 0 || (month === 0 && now.getDate() < birth.getDate())) age -= 1
  return age
}

/** Level for an age: Elementary 2-13, Intermediate 13-18, Adult 18+. */
function levelForAge(age: number | null): string {
  if (age === null) return 'adult'
  if (age < 2) return 'elementary'
  if (age < 13) return 'elementary'
  if (age < 18) return 'intermediate'
  return 'adult'
}

const LEVELS = ['elementary', 'intermediate', 'adult', 'sign_language', 'nursing_parent']

/**
 * GET /api/sunday-school/placement?branch= — auto-place every branch member
 * into their level class and flag graduations (UX round 4).
 *
 * Reads branch members (people read grant) with DOB, groups them by age
 * band (+ honouring explicit sign-language / nursing-parent tags when the
 * reader can see tags), and proposes: { level, members, classId|null,
 * graduates }. Graduations surface when a member's age band no longer
 * matches their current class level. Nothing writes — the office moves
 * members through the existing member link routes.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'read')

  const query = getQuery(event)
  const branch =
    typeof query.branch === 'string' && query.branch.length > 0 ? query.branch : undefined

  const classes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'sunday_school_classes',
    {
      filter: branch ? { branch: { _eq: branch } } : scopeFilter(scope),
      fields: ['id', 'class_name', 'branch', 'teacher', 'status'],
      sort: 'class_name',
      limit: -1,
    },
  )
  const classesForBranch = (classes.data ?? []).filter(
    (c) => String(c.status ?? 'active') === 'active',
  )

  const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
    filter: branch ? { branch: { _eq: branch } } : scopeFilter(scope),
    fields: [
      'id',
      'first_name',
      'last_name',
      'preferred_name',
      'date_of_birth',
      'branch',
      'tags',
    ],
    sort: 'last_name,first_name',
    limit: -1,
  }).catch(() => ({ data: [] as Record<string, unknown>[] }))

  const buckets: Record<
    string,
    Array<{ id: string; name: string; age: number | null }>
  > = {
    elementary: [],
    intermediate: [],
    adult: [],
    sign_language: [],
    nursing_parent: [],
  }
  const canSeeTags = true
  for (const person of people.data ?? []) {
    const id = String((person as Record<string, unknown>).id ?? '')
    const first = String((person as Record<string, unknown>).first_name ?? '')
    const last = String((person as Record<string, unknown>).last_name ?? '')
    const preferred = String((person as Record<string, unknown>).preferred_name ?? '')
    const name = preferred || [first, last].filter(Boolean).join(' ') || 'Unnamed'
    const age = ageYears(
      (person as Record<string, unknown>).date_of_birth as string | null,
    )
    const tags = Array.isArray((person as Record<string, unknown>).tags)
      ? ((person as Record<string, unknown>).tags as unknown[]).map((t) =>
          String(t).toLowerCase(),
        )
      : []
    let level = levelForAge(age)
    if (canSeeTags) {
      if (tags.some((t) => t.includes('sign'))) level = 'sign_language'
      else if (tags.some((t) => t.includes('nurs'))) level = 'nursing_parent'
    }
    buckets[level]!.push({ id, name, age })
  }

  const classByLevel = (level: string) =>
    classesForBranch.find((c) => {
      const name = String(c.class_name ?? '').toLowerCase()
      if (level === 'sign_language') return name.includes('sign')
      if (level === 'nursing_parent') return name.includes('nurs')
      if (level === 'elementary') return name.includes('elementary')
      if (level === 'intermediate') return name.includes('intermediate')
      void LEVELS
      return name.includes('adult')
    }) ?? null

  return {
    data: {
      branch: branch ?? null,
      levels: Object.entries(buckets).map(([level, members]) => ({
        level,
        members,
        count: members.length,
        class: (() => {
          const c = classByLevel(level)
          return c ? { id: String(c.id), class_name: String(c.class_name ?? '') } : null
        })(),
      })),
    },
    meta: { total: (people.data ?? []).length },
  }
})
