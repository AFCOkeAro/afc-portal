import { z } from 'zod'
import { feedbackQuestionSchema } from '@afc/shared'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { collaboratorHasArea } from '../../../utils/event-access'

const patchSchema = z.object({
  feedback_questions: z.array(feedbackQuestionSchema).max(20),
  feedback_enabled: z.boolean().optional(),
  feedback_whatsapp_mode: z.boolean().optional(),
})

/**
 * PATCH /api/events/:id/feedback-questions — save the per-event feedback
 * question set (0172 editor). The full event PATCH requires the whole
 * form, so the Feedback tab saves through this narrow route instead:
 * events:update (or a details-area collaborator), duplicate keys and
 * radio-without-options refused by name.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'details')
  try {
    requireCan(scope, 'events', 'update')
  } catch {
    if (!collaboratorOk)
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot change feedback questions on this event',
        data: { code: 'forbidden' },
      })
  }

  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const questions = parsed.data.feedback_questions
  const keys = new Set<string>()
  for (const question of questions) {
    if (keys.has(question.key)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Two questions share the same key',
        data: {
          code: 'duplicate_question_key',
          fields: { feedback_questions: `Duplicate key ${question.key}` },
        },
      })
    }
    keys.add(question.key)
    if (
      (question.type === 'radio' || question.type === 'checkbox') &&
      !question.options?.some((option) => option.trim() !== '')
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A choice question needs at least one option',
        data: {
          code: 'question_options_required',
          fields: { feedback_questions: `"${question.label}" needs options` },
        },
      })
    }
  }

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'events',
      id,
      {
        feedback_questions: questions,
        ...(parsed.data.feedback_enabled !== undefined
          ? { feedback_enabled: parsed.data.feedback_enabled }
          : parsed.data.feedback_whatsapp_mode === true
            ? { feedback_enabled: true }
            : {}),
        ...(parsed.data.feedback_whatsapp_mode !== undefined
          ? { feedback_whatsapp_mode: parsed.data.feedback_whatsapp_mode }
          : {}),
      },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
