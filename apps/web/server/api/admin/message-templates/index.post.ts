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
 * POST /api/admin/message-templates — create a registry row (AFC-1327).
 * Area-admin only. Creates the local template; WhatsApp submission/approval
 * stays a Meta-side action recorded via approval_status/provider_template_id.
 */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const token = await directusAdminToken(event)
  const raw = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const input = parseTemplateBody(raw)
  validateTemplate(input)

  if (!input.key || !input.channel || !input.body) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Key, channel and body are required',
      data: {
        code: 'validation_error',
        fields: {
          ...(input.key ? {} : { key: 'Required' }),
          ...(input.channel ? {} : { channel: 'Required' }),
          ...(input.body ? {} : { body: 'Required' }),
        },
      },
    })
  }

  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/message_templates',
    {
      accessToken: token,
      query: {
        filter: { key: { _eq: input.key } },
        fields: 'id',
        limit: 1,
      },
    },
  )
  if ((existing.data ?? []).length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'A template with that key already exists',
      data: { code: 'already_exists' },
    })
  }

  const merged = {
    channel: input.channel,
    approval_status: input.approval_status ?? 'draft',
    provider_template_id: input.provider_template_id ?? null,
  }
  assertApprovedProvider(merged)

  let compiledHtml: string | null = null
  if (input.channel === 'email' && input.mjml) {
    try {
      compiledHtml = compileMjml(input.mjml)
    } catch {
      throw createError({
        statusCode: 400,
        statusMessage: 'The MJML source could not be compiled',
        data: { code: 'validation_error', fields: { mjml: 'Invalid MJML' } },
      })
    }
  }

  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/message_templates',
    {
      method: 'POST',
      accessToken: token,
      body: {
        key: input.key,
        channel: input.channel,
        category: input.category ?? 'operational',
        subject: input.subject ?? null,
        body: input.body,
        mjml: input.channel === 'email' ? (input.mjml ?? null) : null,
        html: compiledHtml,
        variables: input.variables ?? [],
        approval_status: merged.approval_status,
        provider_template_id: merged.provider_template_id,
        active: input.active ?? true,
      },
    },
  )
  return { data: created.data }
})
