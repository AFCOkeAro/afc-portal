import { compileMjml } from '../../../utils/email-template'
import {
  assertApprovedProvider,
  parseTemplateBody,
  validateTemplate,
} from '../../../utils/message-template-admin'
import { requireArea } from '../../../utils/admin-guard'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'

/**
 * PATCH /api/admin/message-templates/:id — edit a registry row (AFC-1327).
 * Key and channel are immutable: changing either would orphan Flow gates and
 * provider mappings. Everything else is editable, with the approved-WhatsApp
 * provider-id rule enforced on the merged row.
 */
interface ExistingTemplate {
  id: string
  key: string
  channel: string
  category: string
  subject: string | null
  body: string
  variables: string[] | null
  approval_status: string
  provider_template_id: string | null
  active: boolean
}

export default defineEventHandler(async (event) => {
  await requireArea(event)
  const token = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid template id' })
  }

  const found = await directusFetch<{ data: ExistingTemplate }>(
    event,
    `/items/message_templates/${id}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,key,channel,category,subject,body,variables,approval_status,provider_template_id,active',
      },
    },
  )
  const existing = found.data
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Template not found' })
  }

  const raw = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const input = parseTemplateBody(raw)
  validateTemplate(input)
  if (input.key !== undefined && input.key !== existing.key) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Template key cannot be changed',
      data: { code: 'validation_error', fields: { key: 'Immutable' } },
    })
  }
  if (input.channel !== undefined && input.channel !== existing.channel) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Template channel cannot be changed',
      data: { code: 'validation_error', fields: { channel: 'Immutable' } },
    })
  }

  const merged = {
    channel: existing.channel,
    approval_status: input.approval_status ?? existing.approval_status,
    provider_template_id:
      input.provider_template_id === undefined
        ? existing.provider_template_id
        : input.provider_template_id,
  }
  assertApprovedProvider(merged)

  const patch: Record<string, unknown> = {}
  for (const key of [
    'category',
    'subject',
    'body',
    'mjml',
    'variables',
    'approval_status',
    'provider_template_id',
    'active',
  ] as const) {
    if (input[key] !== undefined) patch[key] = input[key]
  }
  if (existing.channel === 'email' && input.mjml !== undefined) {
    try {
      patch.html = compileMjml(input.mjml)
    } catch {
      throw createError({
        statusCode: 400,
        statusMessage: 'The MJML source could not be compiled',
        data: { code: 'validation_error', fields: { mjml: 'Invalid MJML' } },
      })
    }
  }
  if (Object.keys(patch).length === 0) return { data: existing }

  const updated = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/message_templates/${id}`,
    { method: 'PATCH', accessToken: token, body: patch },
  )
  return { data: updated.data }
})
