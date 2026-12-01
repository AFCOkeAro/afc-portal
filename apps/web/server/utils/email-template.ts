import mjml2html from 'mjml'
import type { H3Event } from 'h3'
import { directusFetch } from './directus'

/**
 * Editable MJML email rendering (AFC-1328).
 *
 * The registry row is the source of truth for the three system emails. The
 * send paths pass their existing builder output as a fallback: a missing row,
 * a disabled row, or a broken MJML compile must never stop a transactional
 * email. Tokens are HTML-escaped on substitution.
 */
export interface EmailFallback {
  subject: string
  html: string
  text: string
}

export interface EmailTemplateRow {
  id: string
  key: string
  subject: string | null
  body: string | null
  mjml: string | null
  html: string | null
  active: boolean
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function substituteEmailTokens(
  source: string,
  tokens: Record<string, string | number | null | undefined>,
): string {
  return source.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (whole, token: string) => {
    if (!(token in tokens)) return whole
    return escapeHtml(tokens[token])
  })
}

/** Compile MJML to email-safe HTML. Throws on an empty/broken result. */
export function compileMjml(source: string): string {
  const result = mjml2html(source, { validationLevel: 'soft', minify: false })
  if (!result.html || result.html.trim() === '') {
    throw new Error('MJML produced no HTML')
  }
  return result.html
}

export async function renderEmailTemplate(
  event: H3Event,
  accessToken: string,
  key: string,
  tokens: Record<string, string | number | null | undefined>,
  fallback: EmailFallback,
): Promise<{
  subject: string
  html: string
  text: string
  source: 'template' | 'fallback'
}> {
  if (!accessToken) return { ...fallback, source: 'fallback' }
  try {
    const response = await directusFetch<{ data: EmailTemplateRow[] }>(
      event,
      '/items/message_templates',
      {
        accessToken,
        query: {
          filter: { key: { _eq: key }, channel: { _eq: 'email' }, active: { _eq: true } },
          fields: 'id,key,subject,body,mjml,html,active',
          limit: 1,
        },
      },
    )
    const row = response.data?.[0]
    if (!row) return { ...fallback, source: 'fallback' }

    const subject = row.subject
      ? substituteEmailTokens(row.subject, tokens)
      : fallback.subject
    const text = row.body ? substituteEmailTokens(row.body, tokens) : fallback.text
    let html = ''
    if (row.mjml) {
      html = compileMjml(substituteEmailTokens(row.mjml, tokens))
    } else if (row.html) {
      html = substituteEmailTokens(row.html, tokens)
    }
    if (!html.trim()) return { ...fallback, source: 'fallback' }
    return { subject, html, text, source: 'template' }
  } catch {
    return { ...fallback, source: 'fallback' }
  }
}
