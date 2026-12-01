import { compileMjml, substituteEmailTokens } from '../../../utils/email-template'
import { requireArea } from '../../../utils/admin-guard'

/**
 * POST /api/admin/message-templates/preview — compile MJML with sample tokens
 * for the editor's live email preview (AFC-1328). Area-admin only.
 */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const mjml = typeof body.mjml === 'string' ? body.mjml : ''
  const sample =
    typeof body.sample === 'object' && body.sample !== null
      ? (body.sample as Record<string, string>)
      : {}
  if (mjml.trim() === '') {
    throw createError({
      statusCode: 400,
      statusMessage: 'MJML source is required',
      data: { code: 'validation_error', fields: { mjml: 'Required' } },
    })
  }
  try {
    return { html: compileMjml(substituteEmailTokens(mjml, sample)) }
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'The MJML source could not be compiled',
      data: { code: 'validation_error', fields: { mjml: 'Invalid MJML' } },
    })
  }
})
