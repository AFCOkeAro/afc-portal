import {
  ageFromDob,
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../../utils/portal'
import { resolveSundaySchoolAgeBand } from '@afc/shared'
import { allEnrolledPersonIds, findSundayClass } from '../../../utils/sunday-school'

const POOL_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'other_names',
  'gender',
  'date_of_birth',
  'branch',
  'membership_status',
  'status',
  'guardian',
  'email',
  'phone',
  'alternate_phone',
]

/**
 * GET /api/sunday-school/:id/pool — eligible branch pool for enrolment.
 *
 * Returns only people the class can actually enrol: active, in the class
 * branch (when the class is branch-based), matching the class gender when
 * male-only/female-only, inside the class age band (strictly by DOB), and
 * NOT already enrolled in ANY class. Unenrolling a student puts them back
 * in this pool on the next refresh.
 *
 * Search + pagination run over the eligible set so the page count and
 * "matching people" total are truthful (the older /api/people pool
 * paginated before age/gender/enrolment filtering and showed sparse pages).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'read')
  requireCan(scope, 'people', 'read')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A class id is required' })

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 50))
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 120) : ''
  const searchTokens = search ? search.split(/\s+/).filter(Boolean) : []

  try {
    const cls = await findSundayClass(event, scope, id)
    const enrolledIds = new Set(await allEnrolledPersonIds(event, scope))
    const gender = cls.gender === 'male' || cls.gender === 'female' ? cls.gender : null
    const band = resolveSundaySchoolAgeBand({
      level: cls.level ?? null,
      age_min: cls.age_min,
      age_max: cls.age_max,
    })
    const ageMin = band.age_min ?? null
    const ageMax = band.age_max ?? null
    const hasAgeBand = ageMin != null || ageMax != null

    const result = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: mergeFilters(
        scopeFilter(scope),
        { status: { _eq: 'active' } },
        cls.branch ? { branch: { _eq: cls.branch } } : undefined,
        gender ? { gender: { _eq: gender } } : undefined,
        enrolledIds.size > 0 ? { id: { _nin: [...enrolledIds] } } : undefined,
        hasAgeBand ? { date_of_birth: { _nnull: true } } : undefined,
      ),
      fields: POOL_FIELDS,
      sort: 'last_name,first_name',
      limit: -1,
      search: searchTokens[0] || undefined,
    })
    const names = await branchNames(event, scope)
    const needles = searchTokens.map((token) => token.toLowerCase())

    const eligible = result.data.filter((person) => {
      const personId = String(person.id ?? '')
      if (!personId || enrolledIds.has(personId)) return false
      const personGender = String(person.gender ?? '').toLowerCase()
      if (gender && personGender !== gender) return false
      const age = ageFromDob((person.date_of_birth as string | null) ?? null)
      if (hasAgeBand) {
        if (age === null) return false
        if (
          (cls.age_min != null && age < cls.age_min) ||
          (ageMin != null && age < ageMin)
        ) {
          return false
        }
        if (
          (cls.age_max != null && age > cls.age_max) ||
          (ageMax != null && age > ageMax)
        ) {
          return false
        }
      }
      if (needles.length > 0) {
        const haystack = [
          person.first_name,
          person.last_name,
          person.preferred_name,
          person.other_names,
          person.email,
          person.phone,
          person.alternate_phone,
        ]
          .map((value) => String(value ?? '').toLowerCase())
          .join(' ')
        if (!needles.every((needle) => haystack.includes(needle))) return false
      }
      return true
    })

    const total = eligible.length
    const start = (page - 1) * limit
    const rows = eligible.slice(start, start + limit).map((person) => {
      const first = String(person.first_name ?? '')
      const last = String(person.last_name ?? '')
      const preferred = String(person.preferred_name ?? '').trim()
      const displayName =
        preferred || [first, last].filter(Boolean).join(' ') || 'Unnamed'
      const branch = person.branch ? String(person.branch) : null
      return {
        id: String(person.id),
        first_name: first,
        last_name: last,
        preferred_name: preferred || null,
        display_name: displayName,
        gender: (person.gender as string | null) ?? null,
        age: ageFromDob((person.date_of_birth as string | null) ?? null),
        branch,
        branch_name: branch ? (names.get(branch) ?? null) : null,
        membership_status: (person.membership_status as string | null) ?? null,
        status: (person.status as string | null) ?? null,
        guardian: person.guardian ? String(person.guardian) : null,
      }
    })

    return { data: rows, meta: { total, page, limit } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
