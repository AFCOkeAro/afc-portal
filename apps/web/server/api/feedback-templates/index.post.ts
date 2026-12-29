import { z } from 'zod'
import { feedbackQuestionSchema } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import {
  feedbackTemplateToken,
  mapFeedbackTemplate,
  normalizeTemplateQuestions,
  requireFeedbackTemplateWrite,
} from '../../utils/feedback-templates'
import { getPortalScope, throwValidation } from '../../utils/portal'

const createSchema = z.object({
  name: z.string().trim().min(1, 'Give the template a name').max(120),
  description: z.string().trim().max(400).nullish(),
  questions: z.array(feedbackQuestionSchema).min(1, 'Add at least one question').max(20),
})

/** POST /api/feedback-templates — save the current question list as a new template. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireFeedbackTemplateWrite(scope)
  const parsed = createSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const input = parsed.data
  const questions = normalizeTemplateQuestions(input.questions)
  const token = await feedbackTemplateToken(event)

  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/feedback_templates',
    {
      accessToken: token,
      query: {
        filter: { name: { _eq: input.name.trim() } },
        fields: 'id',
        limit: 1,
      },
    },
  )
  if ((existing.data ?? []).length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'A template with that name already exists',
      data: { code: 'feedback_template_name_exists' },
    })
  }
  const now = new Date().toISOString()
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/feedback_templates',
    {
      method: 'POST',
      accessToken: token,
      body: {
        name: input.name.trim(),
        description: input.description?.trim() || null,
        questions,
        created_by: scope.session.user.id,
        created_at: now,
        updated_at: now,
      },
    },
  )
  return { data: mapFeedbackTemplate(created.data) }
})
