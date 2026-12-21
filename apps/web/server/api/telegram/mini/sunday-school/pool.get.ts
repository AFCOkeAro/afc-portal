import { z } from 'zod'
import { resolveSundaySchoolAgeBand } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { ageFromDob } from '../../../../utils/portal'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

const querySchema = z.object({
  class: z.string().uuid('Choose a class'),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

interface MiniClassRow {
  id: string
  class_name?: string | null
  branch?: string | null
  level?: string | null
  gender?: string | null
  age_min?: number | null
  age_max?: number | null
  status?: string | null
}

interface MiniPersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  gender?: string | null
  date_of_birth?: string | null
  branch?: string | null
  status?: string | null
  phone?: string | null
  email?: string | null
}

/**
 * GET /api/telegram/mini/sunday-school/pool?class=&search=&page=&limit=
 * Eligible students for Telegram class enrolment: active, in the class
 * branch, matching the class gender, inside the effective age band
 * (fixed for Junior/Senior, capped at 13 for Elementary) and not already
 * enrolled in any class.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canEnrolSundaySchool) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot enrol Sunday School students',
      data: { code: 'forbidden' },
    })
  }
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a class to load the eligible students',
      data: { code: 'validation_error' },
    })
  }
  const { class: classId, search = '', page = 1, limit = 50 } = parsed.data
  const token = access.scope.token
  const classRes = await directusFetch<{ data: MiniClassRow | null }>(
    event,
    `/items/sunday_school_classes/${classId}`,
    {
      accessToken: token,
      query: {
        fields: 'id,class_name,branch,level,gender,age_min,age_max,status',
      },
    },
  ).catch(() => ({ data: null }))
  const cls = classRes.data
  if (!cls) {
    throw createError({ statusCode: 404, statusMessage: 'Class not found' })
  }
  const clsBranch = cls.branch ? String(cls.branch) : null
  if (clsBranch && !miniBranchInScope(access, clsBranch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That class branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const band = resolveSundaySchoolAgeBand({
    level: cls.level ?? null,
    age_min: cls.age_min == null ? null : Number(cls.age_min),
    age_max: cls.age_max == null ? null : Number(cls.age_max),
  })
  const ageMin = band.age_min ?? null
  const ageMax = band.age_max ?? null
  const gender = cls.gender === 'male' || cls.gender === 'female' ? cls.gender : null
  const branchIds = access.branches.map((branch) => branch.id)
  const branchNames = new Map(access.branches.map((branch) => [branch.id, branch.name]))
  const scopedBranch = clsBranch ?? (branchIds.length > 0 ? branchIds : null)

  const [enrolmentsRes, peopleRes] = await Promise.all([
    directusFetch<{ data: Array<{ person: string | null }> }>(
      event,
      '/items/sunday_school_enrolments',
      {
        accessToken: token,
        query: { fields: 'person', limit: -1 },
      },
    ).catch(() => ({ data: [] as Array<{ person: string | null }> })),
    directusFetch<{ data: MiniPersonRow[] }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: {
          _and: [
            { status: { _eq: 'active' } },
            ...(scopedBranch ? [{ branch: { _in: scopedBranch } }] : []),
          ],
        },
        fields:
          'id,first_name,last_name,preferred_name,gender,date_of_birth,branch,status,phone,email',
        sort: 'last_name,first_name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as MiniPersonRow[] })),
  ])
  const enrolledIds = new Set(
    (enrolmentsRes.data ?? [])
      .map((row) => (row.person ? String(row.person) : ''))
      .filter(Boolean),
  )
  const needles = search
    .split(/\s+/)
    .map((token) => token.toLowerCase())
    .filter(Boolean)
  const eligible = (peopleRes.data ?? [])
    .filter((person) => {
      const personId = String(person.id ?? '')
      if (!personId || enrolledIds.has(personId)) return false
      const personBranch = person.branch ? String(person.branch) : null
      if (clsBranch && personBranch !== clsBranch) return false
      if (personBranch && branchIds.length > 0 && !branchIds.includes(personBranch)) {
        return false
      }
      if (gender && String(person.gender ?? '').toLowerCase() !== gender) return false
      const age = ageFromDob(person.date_of_birth ?? null)
      if (ageMin != null || ageMax != null) {
        if (age == null) return false
        if (ageMin != null && age < ageMin) return false
        if (ageMax != null && age > ageMax) return false
      }
      if (needles.length > 0) {
        const haystack = [
          person.first_name,
          person.last_name,
          person.preferred_name,
          person.phone,
          person.email,
        ]
          .map((value) => String(value ?? '').toLowerCase())
          .join(' ')
        if (!needles.every((needle) => haystack.includes(needle))) return false
      }
      return true
    })
    .map((person) => {
      const first = String(person.first_name ?? '')
      const last = String(person.last_name ?? '')
      const preferred = String(person.preferred_name ?? '').trim()
      const branch = person.branch ? String(person.branch) : null
      return {
        id: String(person.id),
        first_name: first,
        last_name: last,
        preferred_name: preferred || null,
        display_name: preferred || [first, last].filter(Boolean).join(' ') || 'Unnamed',
        gender: person.gender ? String(person.gender) : null,
        age: ageFromDob(person.date_of_birth ?? null),
        branch,
        branch_name: branch ? (branchNames.get(branch) ?? null) : null,
      }
    })
  const total = eligible.length
  const start = (page - 1) * limit
  return {
    data: eligible.slice(start, start + limit),
    meta: { total, page, limit },
  }
})
