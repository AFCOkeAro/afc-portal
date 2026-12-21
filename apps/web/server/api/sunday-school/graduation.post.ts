/**
 * POST /api/sunday-school/graduation — move enrolled students whose age
 * has carried them out of their class band into the next matching class
 * (board Dec 2026). Same branch (or area classes), age inside the target
 * band, gender compatible; prefers same-language then exact-gender then
 * lowest band. Students with no target are reported stuck, never dropped.
 * Body: { branch?: uuid } — omit to run over the caller's whole scope.
 */
import { resolveSundaySchoolAgeBand } from '@afc/shared'
import { branchPlacement, SUNDAY_SCHOOL_CLASS_FIELDS } from '../../utils/sunday-school'
import {
  ageFromDob,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  updateItem,
} from '../../utils/portal'

interface ClassLike {
  id: string
  class_name: string
  branch: string | null
  zone: string | null
  level: string | null
  age_min: number | null
  age_max: number | null
  language: string | null
  gender: string | null
  status: string | null
}

function toClass(row: Record<string, unknown>): ClassLike {
  return {
    id: String(row.id),
    class_name: String(row.class_name ?? ''),
    branch: row.branch ? String(row.branch) : null,
    zone: row.zone ? String(row.zone) : null,
    level: (row.level as string | null) ?? null,
    age_min: row.age_min == null ? null : Number(row.age_min),
    age_max: row.age_max == null ? null : Number(row.age_max),
    language: (row.language as string | null) ?? null,
    gender: (row.gender as string | null) ?? 'all',
    status: (row.status as string | null) ?? null,
  }
}

function ageInBand(age: number | null, cls: ClassLike): boolean {
  if (age === null) return false
  const band = resolveSundaySchoolAgeBand({
    level: cls.level ?? null,
    age_min: cls.age_min,
    age_max: cls.age_max,
  })
  const ageMin = band.age_min ?? null
  const ageMax = band.age_max ?? null
  if (ageMin != null && age < ageMin) return false
  if (ageMax != null && age > ageMax) return false
  return true
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_enrolments', 'update')

  const body = (await readBody(event).catch(() => ({}))) as { branch?: string }
  const onlyBranch =
    typeof body.branch === 'string' && body.branch !== '' ? body.branch : undefined

  try {
    const enrolments = await listItems<{
      id: string | number
      person: string | null
      class: string | null
      branch: string | null
    }>(event, scope, 'sunday_school_enrolments', {
      filter: mergeFilters(
        onlyBranch ? { branch: { _eq: onlyBranch } } : undefined,
        scopeFilter(scope),
      ),
      fields: ['id', 'person', 'class', 'branch'],
      limit: -1,
    })
    if (enrolments.data.length === 0) {
      return { data: { moved: [], stuck: [] } }
    }

    const classes = await listItems<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_classes',
      {
        filter: mergeFilters(
          { status: { _eq: 'active' } },
          scope.isArea
            ? undefined
            : {
                _or: [{ branch: { _in: scope.branchIds } }, { branch: { _null: true } }],
              },
        ),
        fields: SUNDAY_SCHOOL_CLASS_FIELDS,
        limit: -1,
      },
    )
    const classById = new Map(classes.data.map((c) => [String(c.id), toClass(c)]))

    const personIds = [
      ...new Set(
        enrolments.data
          .map((e) => e.person)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    ]
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: mergeFilters({ id: { _in: personIds } }, scopeFilter(scope)),
      fields: ['id', 'date_of_birth', 'gender', 'branch'],
      limit: personIds.length,
    })
    const personById = new Map(people.data.map((p) => [String(p.id), p]))

    const moved: Array<{ person: string; from: string; to: string; age: number }> = []
    const stuck: Array<{
      person: string
      class: string
      age: number | null
      reason: string
    }> = []

    for (const enrolment of enrolments.data) {
      const personId = enrolment.person ? String(enrolment.person) : ''
      const classId = enrolment.class ? String(enrolment.class) : ''
      const current = classById.get(classId)
      const person = personById.get(personId)
      if (!personId || !current || !person) continue
      const age = ageFromDob((person.date_of_birth as string | null) ?? null)
      if (age === null) {
        stuck.push({ person: personId, class: classId, age, reason: 'dob_unknown' })
        continue
      }
      if (ageInBand(age, current)) continue

      const gender = String(person.gender ?? '').toLowerCase()
      const enrolBranch = enrolment.branch ? String(enrolment.branch) : current.branch
      const candidates = [...classById.values()]
        .filter((cls) => cls.id !== classId)
        .filter((cls) => !cls.branch || !enrolBranch || cls.branch === enrolBranch)
        .filter((cls) => ageInBand(age, cls))
        .filter((cls) => !cls.gender || cls.gender === 'all' || cls.gender === gender)
        .sort((a, b) => {
          const langA = current.language && a.language === current.language ? 0 : 1
          const langB = current.language && b.language === current.language ? 0 : 1
          if (langA !== langB) return langA - langB
          const genA = a.gender === gender ? 0 : 1
          const genB = b.gender === gender ? 0 : 1
          if (genA !== genB) return genA - genB
          return (a.age_min ?? 0) - (b.age_min ?? 0)
        })
      const target = candidates[0]
      if (!target) {
        stuck.push({ person: personId, class: classId, age, reason: 'no_target_class' })
        continue
      }
      const targetBranch = target.branch ?? enrolBranch
      const placed = target.zone
        ? { zone: target.zone }
        : await branchPlacement(event, scope, targetBranch)
      await updateItem(event, scope, 'sunday_school_enrolments', String(enrolment.id), {
        class: target.id,
        branch: targetBranch,
        zone: target.zone ?? placed.zone,
      })
      moved.push({ person: personId, from: classId, to: target.id, age })
    }

    return { data: { moved, stuck } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
