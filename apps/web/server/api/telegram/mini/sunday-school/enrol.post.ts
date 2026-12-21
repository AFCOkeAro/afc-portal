import { z } from 'zod'
import { directusFetch } from '../../../../utils/directus'
import { assertEnrolmentEligible } from '../../../../utils/sunday-school'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

const schema = z.object({
  class: z.string().uuid('Choose a class'),
  person: z.string().uuid('Choose a student'),
})

interface MiniClassRow {
  id: string
  class_name?: string | null
  branch?: string | null
  zone?: string | null
  level?: string | null
  gender?: string | null
  age_min?: number | null
  age_max?: number | null
}

interface MiniPersonRow {
  id: string
  branch?: string | null
  date_of_birth?: string | null
  gender?: string | null
  status?: string | null
}

/**
 * POST /api/telegram/mini/sunday-school/enrol — branch/zone/area pastor
 * leaders (and staff with class + people update grants) enrol one eligible
 * member into a Sunday School class from Telegram. Same strict age/gender
 * and one-class-per-person rules as the web enrolment route.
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
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a class and a student',
      data: { code: 'validation_error' },
    })
  }
  const token = access.scope.token
  const classRes = await directusFetch<{ data: MiniClassRow | null }>(
    event,
    `/items/sunday_school_classes/${parsed.data.class}`,
    {
      accessToken: token,
      query: {
        fields: 'id,class_name,branch,zone,level,gender,age_min,age_max',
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
  const personRes = await directusFetch<{ data: MiniPersonRow | null }>(
    event,
    `/items/people/${parsed.data.person}`,
    {
      accessToken: token,
      query: {
        fields: 'id,branch,date_of_birth,gender,status',
      },
    },
  ).catch(() => ({ data: null }))
  const person = personRes.data
  if (!person) {
    throw createError({ statusCode: 404, statusMessage: 'Person not found' })
  }
  if (['archived', 'deceased', 'left'].includes(String(person.status ?? ''))) {
    throw createError({
      statusCode: 422,
      statusMessage: 'This person is not active in the register',
      data: { code: 'person_inactive' },
    })
  }
  const personBranch = person.branch ? String(person.branch) : null
  if (clsBranch && personBranch !== clsBranch) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Only members of this class branch can enrol',
      data: { code: 'branch_mismatch' },
    })
  }
  if (
    !clsBranch &&
    personBranch &&
    !access.allBranches &&
    !access.scope.branchIds.includes(personBranch)
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That person is outside your scope',
      data: { code: 'person_out_of_scope' },
    })
  }
  try {
    const age = assertEnrolmentEligible(
      {
        date_of_birth: person.date_of_birth ?? null,
        gender: person.gender ?? null,
      },
      {
        class_name: String(cls.class_name ?? 'Class'),
        level: cls.level ?? null,
        age_min: cls.age_min == null ? null : Number(cls.age_min),
        age_max: cls.age_max == null ? null : Number(cls.age_max),
        gender: cls.gender ?? 'all',
      },
    )
    const enrolBranch = clsBranch ?? personBranch
    let zone = cls.zone ? String(cls.zone) : null
    if (!zone && enrolBranch) {
      const branchRow = await directusFetch<{
        data: { zone?: string | null } | null
      }>(event, `/items/branches/${enrolBranch}`, {
        accessToken: token,
        query: { fields: 'zone' },
      }).catch(() => ({ data: null }))
      zone = branchRow.data?.zone ? String(branchRow.data.zone) : null
    }
    const existingRes = await directusFetch<{
      data: Array<{ id: string; class: string | null }>
    }>(event, '/items/sunday_school_enrolments', {
      accessToken: token,
      query: {
        filter: { person: { _eq: parsed.data.person } },
        fields: 'id,class',
        limit: 1,
      },
    }).catch(() => ({ data: [] as Array<{ id: string; class: string | null }> }))
    const existing = existingRes.data?.[0] ?? null
    if (existing && String(existing.class ?? '') !== parsed.data.class) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'This person is already enrolled in another class — unenrol them first',
        data: {
          code: 'already_enrolled',
          fields: { person: 'Already enrolled in another class' },
        },
      })
    }
    if (existing) {
      await directusFetch(event, `/items/sunday_school_enrolments/${existing.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          class: parsed.data.class,
          branch: enrolBranch,
          zone,
        },
      })
    } else {
      await directusFetch(event, '/items/sunday_school_enrolments', {
        method: 'POST',
        accessToken: token,
        body: {
          person: parsed.data.person,
          class: parsed.data.class,
          branch: enrolBranch,
          zone,
          ...(access.userId ? { enrolled_by: access.userId } : {}),
        },
      })
    }
    const enrolled = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/sunday_school_enrolments',
      {
        accessToken: token,
        query: {
          filter: { class: { _eq: parsed.data.class } },
          fields: 'id',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    await directusFetch(event, `/items/sunday_school_classes/${parsed.data.class}`, {
      method: 'PATCH',
      accessToken: token,
      body: { students_count: enrolled.data?.length ?? 0 },
    }).catch(() => null)
    return {
      data: { person: parsed.data.person, class: parsed.data.class, age },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'The Sunday School store is unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
