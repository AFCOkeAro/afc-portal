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

const patchSchema = z.object({
  name: z.string().trim().min(1, 'Give the template a name').max(120).optional(),
  description: z.string().trim().max(400).nullish(),
  questions: z
    .array(feedbackQuestionSchema)
    .min(1, 'Add at least one question')
    .max(20)
    .optional(),
})

/** PATCH /api/feedback-templates/:id — edit template name, description and questions. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireFeedbackTemplateWrite(scope)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A template id is required' })
  }
  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const input = parsed.data
  const token = await feedbackTemplateToken(event)

  const existing = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/feedback_templates/${id}`,
    {
      accessToken: token,
      query: { fields: 'id,name,description,questions' },
    },
  ).catch(() => ({ data: null }))
  if (!existing.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That feedback template was not found',
      data: { code: 'not_found' },
    })
  }
  if (input.name !== undefined && input.name.trim() !== String(existing.data.name)) {
    const duplicate = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/feedback_templates',
      {
        accessToken: token,
        query: {
          filter: {
            name: { _eq: input.name.trim() },
            id: { _neq: id },
          },
          fields: 'id',
          limit: 1,
        },
      },
    )
    if ((duplicate.data ?? []).length > 0) {
      throw createError({
        statusCode: 409,
        statusMessage: 'A template with that name already exists',
        data: { code: 'feedback_template_name_exists' },
      })
    }
  }
  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  }
  if (input.name !== undefined) patch.name = input.name.trim()
  if (input.description !== undefined) {
    patch.description = input.description?.trim() || null
  }
  if (input.questions !== undefined) {
    patch.questions = normalizeTemplateQuestions(input.questions)
  }
  const updated = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/feedback_templates/${id}`,
    {
      method: 'PATCH',
      accessToken: token,
      body: patch,
    },
  )
  return { data: mapFeedbackTemplate(updated.data) }
})
