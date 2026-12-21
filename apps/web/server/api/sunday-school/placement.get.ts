import { resolveSundaySchoolAgeBand } from '@afc/shared'
import {
  ageFromDob,
  getPortalScope,
  listItems,
  requireCan,
  scopeFilter,
} from '../../utils/portal'

/**
 * Board age bands (Dec 2026): Elementary 2-12, Junior 13-17, Senior 18+.
 * Children under 2 and people without a date of birth are reported as
 * unplaced with a reason — enrolment is strictly by age, so placement
 * never guesses a band for them.
 */
function levelForAge(age: number | null): string | null {
  if (age === null) return null
  if (age < 2) return null
  if (age <= 12) return 'elementary'
  if (age <= 17) return 'junior'
  return 'senior'
}

interface PlacementPerson {
  id: string
  name: string
  age: number | null
}

interface PlacementClass {
  id: string
  class_name: string
  level: string | null
  age_min: number | null
  age_max: number | null
  language: string | null
  gender: string | null
}

/** Legacy name matching for rows without a stored level (pre-0149). */
function legacyLevelForClass(cls: PlacementClass): string | null {
  const name = cls.class_name.toLowerCase()
  if (name.includes('sign')) return 'senior'
  if (name.includes('elementary')) return 'elementary'
  if (name.includes('junior') || name.includes('intermediate')) return 'junior'
  if (name.includes('adult') || name.includes('senior')) return 'senior'
  return null
}

function classMatchesAge(cls: PlacementClass, age: number | null): boolean {
  const band = resolveSundaySchoolAgeBand({
    level: cls.level ?? null,
    age_min: cls.age_min,
    age_max: cls.age_max,
  })
  const ageMin = band.age_min ?? null
  const ageMax = band.age_max ?? null
  if (ageMin == null && ageMax == null) return true
  if (age === null) return false
  if (ageMin != null && age < ageMin) return false
  if (ageMax != null && age > ageMax) return false
  return true
}

/**
 * GET /api/sunday-school/placement?branch= — propose class placements for
 * branch members by strict age band (0149 class fields first, legacy name
 * matching as fallback), surface the unplaced (no DOB / under 2 / no
 * class for the band) and graduates (enrolled class's band no longer
 * contains their age). Nothing writes.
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
      fields: [
        'id',
        'class_name',
        'branch',
        'level',
        'age_min',
        'age_max',
        'language',
        'gender',
        'status',
      ],
      sort: 'class_name',
      limit: -1,
    },
  )
  const activeClasses: PlacementClass[] = (classes.data ?? [])
    .filter((c) => String(c.status ?? 'active') === 'active')
    .map((c) => ({
      id: String(c.id),
      class_name: String(c.class_name ?? ''),
      level: (c.level as string | null) ?? null,
      age_min: c.age_min == null ? null : Number(c.age_min),
      age_max: c.age_max == null ? null : Number(c.age_max),
      language: (c.language as string | null) ?? null,
      gender: (c.gender as string | null) ?? null,
    }))
  const classById = new Map(activeClasses.map((c) => [c.id, c]))

  const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
    filter: branch ? { branch: { _eq: branch } } : scopeFilter(scope),
    fields: [
      'id',
      'first_name',
      'last_name',
      'preferred_name',
      'date_of_birth',
      'gender',
      'branch',
      'tags',
      'sunday_school_class',
    ],
    sort: 'last_name,first_name',
    limit: -1,
  }).catch(() => ({ data: [] as Record<string, unknown>[] }))

  const enrolmentByPerson = new Map<string, string>()
  try {
    const enrolments = await listItems<{ person: string | null; class: string | null }>(
      event,
      scope,
      'sunday_school_enrolments',
      {
        filter: branch ? { branch: { _eq: branch } } : scopeFilter(scope),
        fields: ['person', 'class'],
        limit: -1,
      },
    )
    for (const e of enrolments.data) {
      if (e.person && e.class) enrolmentByPerson.set(String(e.person), String(e.class))
    }
  } catch {
    // Graduates are advisory; placement buckets still compute.
  }

  const buckets: Record<string, PlacementPerson[]> = {
    elementary: [],
    junior: [],
    senior: [],
  }
  const unplaced: Array<PlacementPerson & { reason: string }> = []
  const graduates: Array<PlacementPerson & { class_name: string }> = []

  for (const person of people.data ?? []) {
    const row = person as Record<string, unknown>
    const id = String(row.id ?? '')
    const first = String(row.first_name ?? '')
    const last = String(row.last_name ?? '')
    const preferred = String(row.preferred_name ?? '')
    const name = preferred || [first, last].filter(Boolean).join(' ') || 'Unnamed'
    const age = ageFromDob((row.date_of_birth as string | null) ?? null)
    const tags = Array.isArray(row.tags)
      ? (row.tags as unknown[]).map((t) => String(t).toLowerCase())
      : []
    const wantsSign = tags.some((t) => t.includes('sign'))

    // Graduation: currently enrolled (join table), but the band excludes them now.
    const enrolledClassId = enrolmentByPerson.get(id) ?? null
    const enrolledClass = enrolledClassId ? classById.get(enrolledClassId) : undefined
    if (enrolledClass && age !== null && !classMatchesAge(enrolledClass, age)) {
      graduates.push({ id, name, age, class_name: enrolledClass.class_name })
    }

    if (age === null) {
      unplaced.push({ id, name, age, reason: 'dob_unknown' })
      continue
    }
    if (age < 2) {
      unplaced.push({ id, name, age, reason: 'under_2' })
      continue
    }
    const level = wantsSign ? 'senior' : levelForAge(age)
    if (!level) {
      unplaced.push({ id, name, age, reason: 'under_2' })
      continue
    }
    buckets[level]!.push({ id, name, age })
  }

  const candidatesFor = (level: string, wantsSign: boolean): PlacementClass[] =>
    activeClasses.filter((cls) => {
      const clsLevel = cls.level ?? legacyLevelForClass(cls)
      if (clsLevel !== level) return false
      if (wantsSign)
        return (
          cls.language === 'sign_language' ||
          cls.class_name.toLowerCase().includes('sign')
        )
      return true
    })

  return {
    data: {
      branch: branch ?? null,
      levels: (Object.entries(buckets) as Array<[string, PlacementPerson[]]>).map(
        ([level, members]) => {
          const candidates = candidatesFor(level, false)
          return {
            level,
            members,
            count: members.length,
            class: candidates[0]
              ? { id: candidates[0].id, class_name: candidates[0].class_name }
              : null,
            classes: candidates.map((c) => ({ id: c.id, class_name: c.class_name })),
          }
        },
      ),
      unplaced,
      graduates,
    },
    meta: { total: (people.data ?? []).length },
  }
})
