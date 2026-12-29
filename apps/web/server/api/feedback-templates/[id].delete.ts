import { directusFetch } from '../../utils/directus'
import {
  feedbackTemplateToken,
  requireFeedbackTemplateWrite,
} from '../../utils/feedback-templates'
import { getPortalScope } from '../../utils/portal'

/** DELETE /api/feedback-templates/:id — remove a reusable feedback template. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireFeedbackTemplateWrite(scope)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A template id is required' })
  }
  const token = await feedbackTemplateToken(event)
  const existing = await directusFetch<{ data: { id: string } | null }>(
    event,
    `/items/feedback_templates/${id}`,
    { accessToken: token, query: { fields: 'id' } },
  ).catch(() => ({ data: null }))
  if (!existing.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That feedback template was not found',
      data: { code: 'not_found' },
    })
  }
  await directusFetch(event, `/items/feedback_templates/${id}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id, deleted: true } }
})
