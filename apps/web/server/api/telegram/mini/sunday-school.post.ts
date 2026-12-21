import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import { isTeachingWorker } from '../../../utils/teaching-workers'
import { syncExtendedSundaySchoolSession } from '../../../utils/sunday-school'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const schema = z.object({
  class: z.string().uuid('Choose a class'),
  service_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date'),
  present: z.array(z.string().uuid()).default([]),
  teacher_person: z.string().uuid().nullable().optional(),
  teacher_assistant_person: z.string().uuid().nullable().optional(),
  combined_class: z.boolean().optional(),
  extended_into_devotional: z.boolean().optional(),
})

/** POST /api/telegram/mini/sunday-school — mark a class register for one Sunday. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitSundaySchool) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot mark Sunday School attendance',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the Sunday School fields',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  const date = new Date(`${form.service_date}T12:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.getUTCDay() !== 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Sunday School register date must be a Sunday',
      data: { code: 'not_a_sunday' },
    })
  }
  const token = access.scope.token
  const classRes = await directusFetch<{
    data: {
      id: string
      class_name?: string | null
      branch?: string | null
      zone?: string | null
    } | null
  }>(event, `/items/sunday_school_classes/${form.class}`, {
    accessToken: token,
    query: { fields: 'id,class_name,branch,zone' },
  }).catch(() => ({ data: null }))
  const cls = classRes.data
  if (!cls) {
    throw createError({ statusCode: 404, statusMessage: 'Class not found' })
  }
  const branchId = cls.branch ? String(cls.branch) : null
  if (branchId && !miniBranchInScope(access, branchId)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That class branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const enrolments = await directusFetch<{ data: Array<{ person: string | null }> }>(
    event,
    '/items/sunday_school_enrolments',
    {
      accessToken: token,
      query: {
        filter: { class: { _eq: form.class } },
        fields: 'person',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ person: string | null }> }))
  const enrolledIds = new Set(
    (enrolments.data ?? [])
      .map((row) => (row.person ? String(row.person) : ''))
      .filter(Boolean),
  )
  const presentIds = [...new Set(form.present)]
  if (presentIds.some((personId) => !enrolledIds.has(personId))) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Some marked people are not enrolled in this class',
      data: { code: 'not_enrolled' },
    })
  }
  const checkTeacher = async (
    personId: string | null | undefined,
    field: 'teacher_person' | 'teacher_assistant_person',
  ): Promise<string | null> => {
    if (!personId) return null
    const personRes = await directusFetch<{
      data: {
        id: string
        branch?: string | null
        worker_roles?: unknown
        status?: string | null
      } | null
    }>(event, `/items/people/${personId}`, {
      accessToken: token,
      query: { fields: 'id,branch,worker_roles,status' },
    }).catch(() => ({ data: null }))
    const person = personRes.data
    if (!person || person.status === 'archived' || !isTeachingWorker(person)) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'Choose a worker labelled Teacher, Minister or Pastor for this class',
        data: {
          code: 'not_teaching_worker',
          fields: { [field]: 'Choose a Teacher, Minister or Pastor' },
        },
      })
    }
    if (branchId && person.branch && String(person.branch) !== branchId) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Choose a teacher from this branch',
        data: {
          code: 'teacher_branch_mismatch',
          fields: { [field]: 'That worker belongs to another branch' },
        },
      })
    }
    return personId
  }
  const teacherPerson = await checkTeacher(form.teacher_person, 'teacher_person')
  const assistantPerson = await checkTeacher(
    form.teacher_assistant_person,
    'teacher_assistant_person',
  )

  const existingRegs = await directusFetch<{
    data: Array<{
      id: string
      teacher_person?: string | null
      teacher_assistant_person?: string | null
    }>
  }>(event, '/items/sunday_school_registers', {
    accessToken: token,
    query: {
      filter: { class: { _eq: form.class }, service_date: { _eq: form.service_date } },
      fields: 'id,teacher_person,teacher_assistant_person',
      limit: 1,
    },
  })
  const existingRegister = existingRegs.data?.[0] ?? null
  let registerId = existingRegister?.id ? String(existingRegister.id) : ''
  if (!registerId) {
    let zone = cls.zone ? String(cls.zone) : null
    if (!zone && branchId) {
      const branchRow = await directusFetch<{ data: { zone?: string | null } | null }>(
        event,
        `/items/branches/${branchId}`,
        { accessToken: token, query: { fields: 'zone' } },
      ).catch(() => ({ data: null }))
      zone = branchRow.data?.zone ? String(branchRow.data.zone) : null
    }
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/sunday_school_registers',
      {
        method: 'POST',
        accessToken: token,
        body: {
          class: form.class,
          branch: branchId,
          zone,
          service_date: form.service_date,
          teacher_person: teacherPerson,
          teacher_assistant_person: assistantPerson,
          combined_class: form.combined_class === true,
          extended_into_devotional: form.extended_into_devotional === true,
          created_by: access.userId,
        },
      },
    )
    registerId = String(created.data.id)
  } else {
    const registerPatch: Record<string, unknown> = {}
    if (form.teacher_person !== undefined) registerPatch.teacher_person = teacherPerson
    if (form.teacher_assistant_person !== undefined) {
      registerPatch.teacher_assistant_person = assistantPerson
    }
    if (form.combined_class !== undefined) {
      registerPatch.combined_class = form.combined_class
    }
    if (form.extended_into_devotional !== undefined) {
      registerPatch.extended_into_devotional = form.extended_into_devotional
    }
    if (Object.keys(registerPatch).length > 0) {
      await directusFetch(event, `/items/sunday_school_registers/${registerId}`, {
        method: 'PATCH',
        accessToken: token,
        body: registerPatch,
      })
    }
  }
  if (form.extended_into_devotional !== undefined) {
    await syncExtendedSundaySchoolSession(
      event,
      {
        branch: branchId,
        zone: cls.zone ? String(cls.zone) : null,
        service_date: form.service_date,
      },
      form.extended_into_devotional,
      access.userId,
    )
  }
  const existing = await directusFetch<{
    data: Array<{ id: string; person: string | null; present: boolean | null }>
  }>(event, '/items/sunday_school_attendance', {
    accessToken: token,
    query: {
      filter: { register: { _eq: registerId } },
      fields: 'id,person,present',
      limit: -1,
    },
  }).catch(() => ({
    data: [] as Array<{ id: string; person: string | null; present: boolean | null }>,
  }))
  const existingByPerson = new Map(
    (existing.data ?? [])
      .filter((row) => row.person)
      .map((row) => [String(row.person), row]),
  )
  const presentSet = new Set(presentIds)
  for (const personId of presentIds) {
    const current = existingByPerson.get(personId)
    if (current) {
      if (current.present !== true) {
        await directusFetch(
          event,
          `/items/sunday_school_attendance/${String(current.id)}`,
          {
            method: 'PATCH',
            accessToken: token,
            body: { present: true },
          },
        )
      }
    } else {
      await directusFetch(event, '/items/sunday_school_attendance', {
        method: 'POST',
        accessToken: token,
        body: {
          register: registerId,
          person: personId,
          branch: branchId,
          zone: cls.zone ? String(cls.zone) : null,
          present: true,
        },
      })
    }
  }
  for (const [personId, current] of existingByPerson) {
    if (presentSet.has(personId) || current.present === false) continue
    await directusFetch(event, `/items/sunday_school_attendance/${String(current.id)}`, {
      method: 'PATCH',
      accessToken: token,
      body: { present: false },
    })
  }
  return {
    data: {
      register_id: registerId,
      present_count: presentIds.length,
      enrolled_count: enrolledIds.size,
      teacher_person: teacherPerson,
      teacher_assistant_person: assistantPerson,
    },
  }
})
