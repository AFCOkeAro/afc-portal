import { createError, defineEventHandler, readBody } from 'h3'
import nodemailer from 'nodemailer'
import { directusFetch } from '../../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
} from '../../../../utils/portal'
import {
  registrationName,
  registrationTokenValues,
  renderEmailRow,
  templateMissingVariables,
  whatsappComponentsForTemplate,
  type MessagingEvent,
  type MessagingRegistration,
  type MessagingTemplate,
} from '../../../../utils/registration-messaging'
import { logCommsSend } from '../../../../utils/communication-log'
import { isEmailBlockedForSend } from '../../../../utils/email-bounces'
import {
  resolveWhatsappEnv,
  sendTicketWhatsappTemplate,
} from '../../../../utils/whatsapp-transport'

const TEMPLATE_FIELDS = [
  'id',
  'key',
  'channel',
  'category',
  'subject',
  'body',
  'mjml',
  'html',
  'variables',
  'approval_status',
  'provider_template_id',
  'active',
]

const PEOPLE_FIELDS = ['id', 'first_name', 'last_name', 'email', 'phone'] as const

const EMAIL_CAP = 200
const WHATSAPP_CAP = 20

type Channel = 'email' | 'whatsapp'

interface RowResult {
  id: string
  name: string
  contact: string
  status: 'sent' | 'failed' | 'skipped'
  detail: string
}

function detailOf(cause: unknown): string {
  const error = cause as { statusMessage?: string; message?: string }
  return error?.statusMessage ?? error?.message ?? 'Send failed'
}

/**
 * POST /api/events/:id/non-registrants/message — invite members missing
 * from this event (AFC campaign gaps).
 *
 * Same explicit-send contract as the registered-audience route, but the
 * recipients are scoped active people with no event_registration for this
 * event. The server re-scopes every person id, caps the batch, refuses an
 * unapproved WhatsApp template, and logs every send against the event so the
 * dashboard comms widgets and history see campaign traffic. One bad contact
 * never aborts the batch.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')
  requireCan(scope, 'people', 'read')
  requireCan(scope, 'communications', 'create')

  const eventId = getRouterParam(event, 'id')
  if (!eventId)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const channel = String(body.channel ?? '') as Channel
  if (channel !== 'email' && channel !== 'whatsapp') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Channel must be email or whatsapp',
      data: { code: 'invalid_channel' },
    })
  }
  const templateKey = String(body.template_key ?? '').trim()
  if (templateKey === '') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a message template',
      data: { code: 'template_required' },
    })
  }
  const requested = Array.isArray(body.person_ids)
    ? [...new Set(body.person_ids.map((value) => String(value)))]
    : []
  if (requested.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one member',
      data: { code: 'recipients_required' },
    })
  }
  if (requested.length > EMAIL_CAP) {
    throw createError({
      statusCode: 400,
      statusMessage: `Send at most ${EMAIL_CAP} recipients at a time`,
      data: { code: 'too_many_recipients' },
    })
  }
  if (channel === 'whatsapp' && requested.length > WHATSAPP_CAP) {
    throw createError({
      statusCode: 400,
      statusMessage: `WhatsApp sends at most ${WHATSAPP_CAP} recipients per batch — narrow the audience`,
      data: { code: 'whatsapp_batch_limit', limit: WHATSAPP_CAP },
    })
  }

  const eventRow = await findScopedItem<MessagingEvent>(event, scope, 'events', eventId, {
    fields: ['id', 'title', 'start_at', 'end_at', 'location', 'address'],
    scope: eventScopeFilter(scope),
  })

  const template = await readTemplate(event, templateKey, channel)
  if (!template) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That template is not available for this channel',
      data: { code: 'template_not_found' },
    })
  }
  if (channel === 'whatsapp') {
    if (
      template.approval_status !== 'approved' ||
      !String(template.provider_template_id ?? '').trim()
    ) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That WhatsApp template is not approved yet',
        data: { code: 'template_not_approved' },
      })
    }
  }

  const people = await listItems<{
    id: string
    first_name: string | null
    last_name: string | null
    email: string | null
    phone: string | null
  }>(event, scope, 'people', {
    filter: mergeFilters(
      { status: { _eq: 'active' }, id: { _in: requested } },
      scopeFilter(scope),
    ),
    fields: [...PEOPLE_FIELDS],
    limit: -1,
  })

  const registered = await listItems<{ person: string | null }>(
    event,
    scope,
    'event_registrations',
    {
      filter: { event: { _eq: eventRow.id }, person: { _in: requested } },
      fields: ['person'],
      limit: -1,
    },
  )
  const alreadyRegistered = new Set(
    (registered.data ?? [])
      .map((row) => (row.person ? String(row.person) : ''))
      .filter((value) => value !== ''),
  )

  const rows: MessagingRegistration[] = []
  const results: RowResult[] = []
  const found = new Set((people.data ?? []).map((row) => String(row.id)))
  for (const id of requested) {
    if (!found.has(id)) {
      results.push({
        id,
        name: 'Unknown member',
        contact: '—',
        status: 'skipped',
        detail: 'Not found or outside your scope.',
      })
      continue
    }
    if (alreadyRegistered.has(id)) {
      results.push({
        id,
        name: 'Already registered',
        contact: '—',
        status: 'skipped',
        detail: 'Registered for this event since the audience was loaded.',
      })
      continue
    }
  }
  for (const row of people.data ?? []) {
    if (alreadyRegistered.has(String(row.id))) continue
    rows.push({
      id: String(row.id),
      event: eventRow.id,
      registrant_first_name: row.first_name ?? '',
      registrant_last_name: row.last_name ?? '',
      email: row.email,
      phone: row.phone,
      ticket_code: null,
      registration_status: 'pending',
      participant_category: 'participant',
      team: null,
    })
  }

  if (channel === 'email') {
    await sendEmails(event, template, eventRow, rows, results)
  } else {
    await sendWhatsapps(event, template, eventRow, rows, results)
  }

  const sent = results.filter((row) => row.status === 'sent').length
  const failed = results.filter((row) => row.status === 'failed').length
  const skipped = results.filter((row) => row.status === 'skipped').length
  return {
    data: {
      channel,
      template_key: template.key,
      total: requested.length,
      sent,
      failed,
      skipped,
      results,
    },
  }
})

async function readTemplate(
  event: Parameters<typeof directusFetch>[0],
  key: string,
  channel: Channel,
): Promise<MessagingTemplate | null> {
  try {
    const response = await directusFetch<{ data: MessagingTemplate[] }>(
      event,
      '/items/message_templates',
      {
        accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
        query: {
          filter: { key: { _eq: key }, channel: { _eq: channel }, active: { _eq: true } },
          fields: TEMPLATE_FIELDS.join(','),
          limit: 1,
        },
      },
    )
    return response.data?.[0] ?? null
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'The message template registry is unavailable',
      data: { code: 'template_store_unavailable' },
    })
  }
}

async function sendEmails(
  event: Parameters<typeof directusFetch>[0],
  template: MessagingTemplate,
  eventRow: MessagingEvent,
  rows: MessagingRegistration[],
  results: RowResult[],
): Promise<void> {
  const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Email transport is not configured',
      data: { code: 'ticket_mail_unavailable' },
    })
  }
  const smtpPort = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: { user: smtpUser, pass: smtpPassword },
  })
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )

  for (const row of rows) {
    const name = registrationName(row) || 'Guest'
    if (!row.email || row.email.trim() === '') {
      results.push({
        id: row.id,
        name,
        contact: '—',
        status: 'skipped',
        detail: 'No email address on this member record.',
      })
      continue
    }
    if ((await isEmailBlockedForSend(event, row.email)).blocked) {
      results.push({
        id: row.id,
        name,
        contact: row.email,
        status: 'skipped',
        detail: 'Email flagged as bounced or suppressed.',
      })
      continue
    }
    const values = registrationTokenValues(row, eventRow)
    const missing = templateMissingVariables(template, values)
    if (missing.length > 0) {
      results.push({
        id: row.id,
        name,
        contact: row.email,
        status: 'skipped',
        detail: `Template needs: ${missing.join(', ')}`,
      })
      continue
    }
    try {
      const rendered = renderEmailRow(template, values)
      await transporter.sendMail({
        from,
        to: row.email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      })
      await logInvite(
        event,
        template.key,
        eventRow.id,
        'email',
        String(row.email),
        'sent',
      )
      results.push({
        id: row.id,
        name,
        contact: row.email,
        status: 'sent',
        detail: 'Email sent.',
      })
    } catch (cause) {
      await logInvite(
        event,
        template.key,
        eventRow.id,
        'email',
        String(row.email ?? ''),
        'failed',
        detailOf(cause).slice(0, 120),
      )
      results.push({
        id: row.id,
        name,
        contact: row.email,
        status: 'failed',
        detail: detailOf(cause),
      })
    }
  }
}

async function sendWhatsapps(
  event: Parameters<typeof directusFetch>[0],
  template: MessagingTemplate,
  eventRow: MessagingEvent,
  rows: MessagingRegistration[],
  results: RowResult[],
): Promise<void> {
  const env = resolveWhatsappEnv(useRuntimeConfig(event))
  if (!env) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Church WhatsApp is not configured',
      data: { code: 'whatsapp_unavailable' },
    })
  }
  const providerTemplate = String(template.provider_template_id ?? '').trim()

  for (const row of rows) {
    const name = registrationName(row) || 'Guest'
    if (!row.phone || row.phone.trim() === '') {
      results.push({
        id: row.id,
        name,
        contact: '—',
        status: 'skipped',
        detail: 'No phone number on this member record.',
      })
      continue
    }
    const values = registrationTokenValues(row, eventRow, {
      qrBaseUrl: env.publicBaseUrl,
    })
    const missing = templateMissingVariables(template, values)
    if (missing.length > 0) {
      results.push({
        id: row.id,
        name,
        contact: row.phone,
        status: 'skipped',
        detail: `Template needs: ${missing.join(', ')}`,
      })
      continue
    }
    try {
      const components = whatsappComponentsForTemplate(template, values, null)
      const outcome = await sendTicketWhatsappTemplate({
        env,
        sendKey: `invite:${template.key}:${row.id}:${Date.now()}`,
        to: row.phone,
        templateName: providerTemplate,
        language: env.templateLang,
        components,
      })
      await logInvite(
        event,
        template.key,
        eventRow.id,
        'whatsapp',
        String(row.phone),
        outcome.accepted ? 'sent' : 'failed',
        outcome.accepted ? null : (outcome.error ?? 'whatsapp_failed'),
        outcome.providerReference,
      )
      results.push(
        outcome.accepted
          ? {
              id: row.id,
              name,
              contact: row.phone,
              status: 'sent',
              detail: 'WhatsApp accepted.',
            }
          : {
              id: row.id,
              name,
              contact: row.phone,
              status: 'failed',
              detail: outcome.error ?? 'WhatsApp provider refused the message.',
            },
      )
    } catch (cause) {
      results.push({
        id: row.id,
        name,
        contact: row.phone,
        status: 'failed',
        detail: detailOf(cause),
      })
    }
  }
}

async function logInvite(
  event: Parameters<typeof directusFetch>[0],
  templateKey: string,
  eventId: string,
  channel: 'email' | 'whatsapp',
  contact: string,
  status: 'sent' | 'failed',
  errorDetail?: string | null,
  providerReference?: string | null,
): Promise<void> {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!serverToken) return
  await logCommsSend(event, serverToken, {
    channel,
    contact,
    consentBasis: 'legitimate_interest',
    status,
    errorDetail: errorDetail ?? null,
    providerReference: providerReference ?? null,
    messageRef: `invite:${templateKey}`,
    event: eventId,
  }).catch(() => null)
}
