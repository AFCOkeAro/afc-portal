import { requireArea } from '../../../utils/admin-guard'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'

/**
 * GET /api/admin/message-templates — all template registry rows.
 *
 * Area-admin only. This is the management surface behind the Templates page:
 * it reads the full registry (including inactive and unapproved rows) so an
 * operator can edit, retire or preview any template. The compose picker keeps
 * its own read-only, active-only endpoint.
 */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const token = await directusAdminToken(event)
  const response = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/message_templates',
    {
      accessToken: token,
      query: {
        fields:
          'id,key,channel,category,subject,approval_status,provider_template_id,body,mjml,html,variables,active,updated_at',
        sort: 'channel,key',
        limit: -1,
      },
    },
  )
  return { data: response.data ?? [] }
})
