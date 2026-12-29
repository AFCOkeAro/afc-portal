import { directusFetch } from '../../utils/directus'
import {
  feedbackTemplateToken,
  mapFeedbackTemplate,
  requireFeedbackTemplateRead,
} from '../../utils/feedback-templates'
import { getPortalScope } from '../../utils/portal'

/** GET /api/feedback-templates — editable reusable question templates. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireFeedbackTemplateRead(scope)
  const token = await feedbackTemplateToken(event)
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/feedback_templates',
    {
      accessToken: token,
      query: {
        fields: 'id,name,description,questions,created_by,created_at,updated_at',
        sort: 'name',
        limit: -1,
      },
    },
  )
  return { data: (res.data ?? []).map(mapFeedbackTemplate) }
})
