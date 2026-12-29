import { createError, defineEventHandler, readBody } from 'h3'
import nodemailer from 'nodemailer'
import { directusFetch } from '../../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../../utils/portal'
import {
  isTicketTemplate,
  registrationName,
  registrationTokenValues,
  renderEmailRow,
  templateHasQrImage,
  templateMissingVariables,
  whatsappComponentsForTemplate,
  type MessagingEvent,
  type MessagingRegistration,
  type MessagingTemplate,
} from '../../../../utils/registration-messaging'
import { logCommsSend } from '../../../../utils/communication-log'
import { isEmailBlockedForSend } from '../../../../utils/email-bounces'
import { buildTicketIcs, ticketQrPng } from '../../../../utils/ticket-delivery'
import {
  resolveWhatsappEnv,
  sendTicketWhatsappTemplate,
  ticketQrLink,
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

const REGISTRATION_FIELDS = [
  'id',
  'event',
  'registrant_first_name',
  'registrant_last_name',
  'email',
  'phone',
  'ticket_code',
  'registration_status',
  'participant_category',
  'branch',
  'team',
]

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
  const error = cause as {
    statusMessage?: string
    message?: string
    data?: { code?: string }
  }
  return error?.statusMessage ?? error?.message ?? 'Send failed'
}

/**
 * Send one registered audience through an approved message template
 * (AFC-1352).
 *
 * The compose modal selects the segment and template; the ids arrive here so
 * the server re-checks every row against the caller's scope. Email renders
 * the registry MJML/HTML/text per recipient. WhatsApp uses the approved
 * provider template and refuses an unapproved row. Per-recipient outcomes are
 * returned so staff see exactly who was skipped and why; one bad contact never
 * aborts the batch.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_registrations', 'update')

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
  const requested = Array.isArray(body.registration_ids)
    ? [...new Set(body.registration_ids.map((value) => String(value)))]
    : []
  if (requested.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one registration',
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
      statusMessage: `WhatsApp sends at most ${WHATSAPP_CAP} recipients per batch — narrow the segment`,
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

  const recipients = await listItems<MessagingRegistration>(
    event,
    scope,
    'event_registrations',
    {
      filter: { event: { _eq: eventId }, id: { _in: requested } },
      fields: REGISTRATION_FIELDS,
      limit: -1,
    },
  )

  const results: RowResult[] = []
  const found = new Set(recipients.data.map((row) => row.id))
  for (const id of requested) {
    if (!found.has(id)) {
      results.push({
        id,
        name: 'Unknown registration',
        contact: '—',
        status: 'skipped',
        detail: 'Not in this event or outside your scope.',
      })
    }
  }

  if (channel === 'email') {
    await sendEmails(event, template, eventRow, recipients.data, results)
  } else {
    await sendWhatsapps(event, template, eventRow, recipients.data, results)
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
  const smtpPort = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Email transport is not configured',
      data: { code: 'ticket_mail_unavailable' },
    })
  }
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
        detail: 'No email address on this registration.',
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
      const attachments = []
      if (templateHasQrImage(template) && row.ticket_code) {
        const code = row.ticket_code
        attachments.push({
          filename: 'ticket-qr.png',
          content: Buffer.from(ticketQrPng(code)),
          contentType: 'image/png',
          cid: 'ticket-qr',
        })
        attachments.push({
          filename: `afc-ticket-${code}.ics`,
          content: buildTicketIcs({
            eventName: eventRow.title,
            startsAt: eventRow.start_at,
            endsAt: eventRow.end_at ?? eventRow.start_at,
            location: eventRow.location ?? '',
            ticketCode: code,
            registrantName: name,
            organizerEmail: 'events@afcokearo.org',
          }),
          contentType: 'text/calendar; charset=utf-8',
        })
      }
      await transporter.sendMail({
        from,
        to: row.email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        ...(attachments.length > 0 ? { attachments } : {}),
      })
      const commsServerToken = String(useRuntimeConfig(event).directusServerToken ?? '')
      if (commsServerToken) {
        await logCommsSend(event, commsServerToken, {
          channel: 'email',
          contact: String(row.email),
          consentBasis: 'legitimate_interest',
          status: 'sent',
          messageRef: `segment:${template.key}`,
          event: eventRow.id,
        }).catch(() => null)
      }
      results.push({
        id: row.id,
        name,
        contact: row.email,
        status: 'sent',
        detail: 'Email sent.',
      })
    } catch (cause) {
      const commsServerToken = String(useRuntimeConfig(event).directusServerToken ?? '')
      if (commsServerToken) {
        await logCommsSend(event, commsServerToken, {
          channel: 'email',
          contact: String(row.email ?? ''),
          consentBasis: 'legitimate_interest',
          status: 'failed',
          errorDetail: detailOf(cause).slice(0, 120),
          messageRef: `segment:${template.key}`,
          event: eventRow.id,
        }).catch(() => null)
      }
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

  // v5 carries the team: resolve every distinct assigned team once so the
  // batch does not fan out one team read per recipient.
  const teamIds = [
    ...new Set(rows.map((row) => String(row.team ?? '')).filter((value) => value !== '')),
  ]
  const teamNames = new Map<string, string>()
  if (teamIds.length > 0) {
    try {
      const teams = await directusFetch<{
        data: Array<{ id: string; name: string | null; color_name: string | null }>
      }>(event, '/items/event_teams', {
        accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
        query: {
          filter: { id: { _in: teamIds } },
          fields: 'id,name,color_name',
          limit: -1,
        },
      })
      for (const team of teams.data ?? []) {
        const name = String(team.name ?? '').trim()
        if (!name) continue
        const colour = String(team.color_name ?? '').trim()
        teamNames.set(String(team.id), colour ? `${name} – ${colour}` : name)
      }
    } catch {
      // Unreadable teams fail closed per recipient below (missing `team`).
    }
  }

  for (const row of rows) {
    const name = registrationName(row) || 'Guest'
    if (!row.phone || row.phone.trim() === '') {
      results.push({
        id: row.id,
        name,
        contact: '—',
        status: 'skipped',
        detail: 'No phone number on this registration.',
      })
      continue
    }
    const teamId = String(row.team ?? '')
    const values = registrationTokenValues(row, eventRow, {
      qrBaseUrl: env.publicBaseUrl,
      teamName: teamId ? (teamNames.get(teamId) ?? '') : '',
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
      const components = whatsappComponentsForTemplate(
        template,
        values,
        row.ticket_code ? ticketQrLink(env.publicBaseUrl, row.ticket_code) : null,
      )
      const outcome = await sendTicketWhatsappTemplate({
        env,
        sendKey: `segment:${template.key}:${row.id}:${Date.now()}`,
        to: row.phone,
        templateName: providerTemplate,
        language: isTicketTemplate(template) ? env.templateLangTicket : env.templateLang,
        components,
      })
      const commsServerToken = String(useRuntimeConfig(event).directusServerToken ?? '')
      if (commsServerToken) {
        await logCommsSend(event, commsServerToken, {
          channel: 'whatsapp',
          contact: String(row.phone),
          consentBasis: 'legitimate_interest',
          status: outcome.accepted ? 'sent' : 'failed',
          providerReference: outcome.providerReference,
          errorDetail: outcome.accepted ? null : (outcome.error ?? 'whatsapp_failed'),
          messageRef: `segment:${template.key}`,
          event: eventRow.id,
        }).catch(() => null)
      }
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
