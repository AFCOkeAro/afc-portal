import { z } from 'zod'
import { feedbackQuestionSchema } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  id: z.string().uuid().optional(),
  month: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  theme: optional(200),
  attendance_count: z.coerce.number().int().min(0).max(100000).default(0),
  feedback_summary: optional(4000),
  feedback_score: z
    .union([z.coerce.number().int().min(1).max(5), z.null(), z.literal('')])
    .optional()
    .transform((value) => (value === '' || value === undefined ? null : value)),
  report: optional(8000),
  status: z.enum(['planned', 'completed', 'cancelled']).default('planned'),
  feedback_questions: z.array(feedbackQuestionSchema).max(20).default([]),
  checklist: z
    .array(
      z.object({
        item: z.string().trim().min(1).max(300),
        done: z.boolean().default(false),
      }),
    )
    .max(100)
    .default([]),
})

/** POST /api/youth/mindshift — create/update a month, its report and prep checklist. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit MINDShift records',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const questionKeys = new Set<string>()
  for (const question of form.feedback_questions) {
    if (questionKeys.has(question.key)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Two feedback questions share the same key',
        data: { code: 'duplicate_question_key' },
      })
    }
    questionKeys.add(question.key)
    if (
      (question.type === 'radio' || question.type === 'checkbox') &&
      !question.options?.some((option) => option.trim() !== '')
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: `"${question.label}" needs at least one option`,
        data: { code: 'question_options_required' },
      })
    }
  }
  const token = await initiativeToken(event)
  const now = new Date().toISOString()
  try {
    let monthId = form.id ?? ''
    if (monthId) {
      await directusFetch(event, `/items/youth_mindshift_months/${monthId}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          month: form.month,
          theme: form.theme,
          attendance_count: form.attendance_count,
          feedback_summary: form.feedback_summary,
          feedback_score: form.feedback_score,
          report: form.report,
          status: form.status,
          feedback_questions: form.feedback_questions,
          updated_at: now,
        },
      })
    } else {
      const existing = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/items/youth_mindshift_months',
        {
          accessToken: token,
          query: { filter: { month: { _eq: form.month } }, fields: 'id', limit: 1 },
        },
      )
      if (existing.data[0]) {
        monthId = String(existing.data[0].id)
        await directusFetch(event, `/items/youth_mindshift_months/${monthId}`, {
          method: 'PATCH',
          accessToken: token,
          body: {
            theme: form.theme,
            attendance_count: form.attendance_count,
            feedback_summary: form.feedback_summary,
            feedback_score: form.feedback_score,
            report: form.report,
            status: form.status,
            feedback_questions: form.feedback_questions,
            updated_at: now,
          },
        })
      } else {
        const created = await directusFetch<{ data: { id: string } }>(
          event,
          '/items/youth_mindshift_months',
          {
            method: 'POST',
            accessToken: token,
            body: {
              month: form.month,
              theme: form.theme,
              attendance_count: form.attendance_count,
              feedback_summary: form.feedback_summary,
              feedback_score: form.feedback_score,
              report: form.report,
              status: form.status,
              feedback_questions: form.feedback_questions,
              created_by: scope.session.user.id,
              created_at: now,
              updated_at: now,
            },
          },
        )
        monthId = String(created.data.id)
      }
    }
    const existingChecklist = await directusFetch<{
      data: Array<{ id: string }>
    }>(event, '/items/youth_mindshift_checklist', {
      accessToken: token,
      query: { filter: { month: { _eq: monthId } }, fields: 'id', limit: -1 },
    }).catch(() => ({ data: [] as Array<{ id: string }> }))
    for (const item of existingChecklist.data ?? []) {
      await directusFetch(event, `/items/youth_mindshift_checklist/${String(item.id)}`, {
        method: 'DELETE',
        accessToken: token,
      })
    }
    let position = 0
    for (const item of form.checklist) {
      await directusFetch(event, '/items/youth_mindshift_checklist', {
        method: 'POST',
        accessToken: token,
        body: {
          month: monthId,
          item: item.item,
          done: item.done,
          position,
          created_at: now,
        },
      })
      position += 1
    }
    return { data: { id: monthId } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_mindshift', '0196')
  }
})
