import { createError } from 'h3'

/**
 * Shared validation for the template-management admin routes (AFC-1327).
 * Kept separate from the read-only communications picker: the admin surface
 * edits the registry, the picker only consumes active rows.
 */
export const TEMPLATE_CHANNELS = ['email', 'whatsapp', 'sms'] as const
export const TEMPLATE_CATEGORIES = [
  'marketing',
  'operational',
  'event_invitation',
  'greeting',
  'memory_verse',
  'service_reminder',
  'fallback',
] as const
export const TEMPLATE_STATUSES = [
  'draft',
  'submitted',
  'pending_provider',
  'approved',
  'rejected',
] as const

const KEY_PATTERN = /^[a-z0-9_]{3,64}$/
const TOKEN_PATTERN = /^[A-Za-z0-9_]+$/

export interface TemplateInput {
  key?: string
  channel?: string
  category?: string
  subject?: string | null
  body?: string
  mjml?: string
  variables?: string[]
  approval_status?: string
  provider_template_id?: string | null
  active?: boolean
}

export function parseTemplateBody(raw: Record<string, unknown>): TemplateInput {
  const out: TemplateInput = {}
  if (typeof raw.key === 'string') out.key = raw.key.trim()
  if (typeof raw.channel === 'string') out.channel = raw.channel.trim()
  if (typeof raw.category === 'string') out.category = raw.category.trim()
  if (typeof raw.subject === 'string') out.subject = raw.subject.trim()
  if (raw.subject === null) out.subject = null
  if (typeof raw.body === 'string') out.body = raw.body
  if (typeof raw.mjml === 'string') out.mjml = raw.mjml
  if (Array.isArray(raw.variables)) {
    out.variables = raw.variables
      .map((value) => String(value).trim())
      .filter((value) => value !== '')
  } else if (typeof raw.variables === 'string') {
    out.variables = raw.variables
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value !== '')
  }
  if (typeof raw.approval_status === 'string') {
    out.approval_status = raw.approval_status.trim()
  }
  if (typeof raw.provider_template_id === 'string') {
    out.provider_template_id = raw.provider_template_id.trim()
  }
  if (raw.provider_template_id === null) out.provider_template_id = null
  if (typeof raw.active === 'boolean') out.active = raw.active
  return out
}

export function validateTemplate(input: TemplateInput): void {
  const fields: Record<string, string> = {}
  if (input.key !== undefined && !KEY_PATTERN.test(input.key)) {
    fields.key = 'Use 3-64 lowercase letters, digits or underscores'
  }
  if (
    input.channel !== undefined &&
    !(TEMPLATE_CHANNELS as readonly string[]).includes(input.channel)
  ) {
    fields.channel = 'Channel must be email, whatsapp or sms'
  }
  if (
    input.category !== undefined &&
    !(TEMPLATE_CATEGORIES as readonly string[]).includes(input.category)
  ) {
    fields.category = 'Choose a supported category'
  }
  if (
    input.approval_status !== undefined &&
    !(TEMPLATE_STATUSES as readonly string[]).includes(input.approval_status)
  ) {
    fields.approval_status = 'Choose a supported approval status'
  }
  if (input.body !== undefined && input.body.trim() === '') {
    fields.body = 'Body is required'
  }
  if (input.body !== undefined && input.body.length > 10_000) {
    fields.body = 'Body is too long (max 10,000 characters)'
  }
  if (input.mjml !== undefined && input.mjml.length > 100_000) {
    fields.mjml = 'MJML source is too long (max 100,000 characters)'
  }
  if (
    input.subject !== undefined &&
    input.subject !== null &&
    input.subject.length > 200
  ) {
    fields.subject = 'Subject is too long (max 200 characters)'
  }
  if (
    input.provider_template_id !== undefined &&
    input.provider_template_id !== null &&
    input.provider_template_id.length > 200
  ) {
    fields.provider_template_id = 'Provider template id is too long'
  }
  if (
    input.variables !== undefined &&
    (input.variables.length > 30 ||
      input.variables.some((token) => !TOKEN_PATTERN.test(token)))
  ) {
    fields.variables = 'Variables must be short names such as name or 1'
  }
  if (Object.keys(fields).length > 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the template fields',
      data: { code: 'validation_error', fields },
    })
  }
}

export function assertApprovedProvider(template: {
  channel: string
  approval_status: string
  provider_template_id: string | null
}): void {
  if (
    template.channel === 'whatsapp' &&
    template.approval_status === 'approved' &&
    (template.provider_template_id ?? '').trim() === ''
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An approved WhatsApp template needs a provider template id',
      data: {
        code: 'validation_error',
        fields: { provider_template_id: 'Required when approved' },
      },
    })
  }
}
