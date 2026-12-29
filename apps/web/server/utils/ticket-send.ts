import { createError } from 'h3'
import nodemailer from 'nodemailer'
import { directusFetch } from './directus'
import { renderEmailTemplate } from './email-template'
import {
  TICKET_WHATSAPP_TEMPLATE_KEY,
  buildTicketIcs,
  ticketQrPng,
} from './ticket-delivery'
import { logCommsSend, type CommsLogConsentBasis } from './communication-log'
import { assertEmailAllowedForSend, isEmailBlockedForSend } from './email-bounces'
import type {
  ConfirmationSendRequest,
  ConfirmationSendResult,
  ConfirmationTransport,
} from './registration-confirmation'
import {
  buildTicketWhatsappComponents,
  formatWhatsappEventDate,
  resolveWhatsappEnv,
  sendTicketWhatsappTemplate,
  ticketQrLink,
  toE164Digits,
  uploadTicketQrMedia,
} from './whatsapp-transport'

/**
 * Ticket delivery primitives (AFC-1250, reused by AFC-1352).
 *
 * The Flow route and the staff resend route must produce byte-identical
 * tickets: same QR, same calendar file, same registry template and the same
 * `ticket_email_sent_at` marker. Keeping the builders here means a fix cannot
 * land on one send path and miss the other.
 */

export interface TicketEmailRegistration {
  id: string
  ticket_code: string | null
  registrant_first_name: string
  registrant_last_name: string
  email: string | null
  phone?: string | null
  registration_status: string
  event: string
  ticket_email_sent_at?: string | null
  ticket_whatsapp_sent_at?: string | null
  team_name?: string | null
}

export interface TicketEmailEvent {
  id: string
  title: string
  start_at: string
  end_at: string | null
  location: string | null
  /** v6 {{5}} — event address (area detail under the venue line). */
  address?: string | null
}

/** Friendly Lagos start–end range for v6 {{3}} (shared formatter, see whatsapp-transport). */
export function ticketEventDate(eventRow: TicketEmailEvent): string {
  return formatWhatsappEventDate(eventRow.start_at, eventRow.end_at)
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function ticketRegistrationName(row: TicketEmailRegistration): string {
  return `${row.registrant_first_name ?? ''} ${row.registrant_last_name ?? ''}`.trim()
}

/** The fallback used when the editable registry row is missing or broken. */
export function buildTicketEmailFallback(
  row: TicketEmailRegistration,
  eventRow: TicketEmailEvent,
  code: string,
): { subject: string; html: string; text: string } {
  const name = ticketRegistrationName(row)
  const status = row.registration_status
  const eventName = eventRow.title
  const teamName = String(row.team_name ?? '').trim()
  const subject = `Your Apostolic Faith Church ticket — ${code}`

  const html = `<div style="margin:0;padding:0;background:#F3F6FC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#090B19;">
  <div style="max-width:600px;margin:0 auto;padding:24px;">
    <div style="background:#1A63B4;border-radius:16px 16px 0 0;padding:28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.85;">Apostolic Faith Church, Oke Aro</div>
      <div style="font-size:26px;line-height:1.2;font-weight:700;margin-top:8px;">${esc(eventName)}</div>
      <div style="font-size:14px;opacity:.9;margin-top:8px;">Registration confirmed</div>
    </div>
    <div style="background:#ffffff;padding:28px;border:1px solid #E8F0FA;border-top:0;">
      <p style="margin:0 0 16px;font-size:16px;">Hi ${esc(name)},</p>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.6;">Your registration has been received. Show this QR at the door, or type the ticket code if the camera cannot read it.</p>
      <div style="text-align:center;margin:0 0 20px;">
        <img src="cid:ticket-qr" alt="Ticket QR code" width="200" height="200" style="display:inline-block;width:200px;height:200px;border:8px solid #ffffff;border-radius:12px;background:#ffffff;" />
        <div style="font-size:12px;color:#525968;margin-top:8px;">Show this QR at check-in</div>
      </div>
      <div style="background:#F3F6FC;border-left:5px solid #F5BE00;border-radius:10px;padding:18px 20px;margin:0 0 24px;">
        <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#525968;">Ticket code</div>
        <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:26px;font-weight:700;letter-spacing:2px;color:#090B19;margin-top:6px;">${esc(code)}</div>
        <div style="font-size:14px;color:#525968;margin-top:8px;">Status: <strong style="color:#175A35;">${esc(status)}</strong></div>
        ${teamName ? `<div style="font-size:16px;color:#090B19;margin-top:8px;">Team: <strong>${esc(teamName)}</strong></div>` : ''}
      </div>
      <p style="margin:0 0 12px;font-weight:700;">Add to calendar</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;">The calendar file (ticket.ics) is attached. Open it to add ${esc(eventName)} to your calendar.</p>
      <p style="margin:0 0 10px;font-weight:700;">What next?</p>
      <ol style="margin:0 0 24px;padding-left:20px;font-size:15px;line-height:1.7;">
        <li>Save this email or screenshot your ticket code.</li>
        <li>Bring the QR or the ticket code to check-in.</li>
        <li>Reply to this email if your details change.</li>
      </ol>
      <p style="margin:0;font-size:14px;color:#525968;">Need help? Reply to this email or contact the events team at <a href="mailto:events@afcokearo.org" style="color:#1A63B4;">events@afcokearo.org</a>.</p>
    </div>
    <div style="background:#29186B;border-radius:0 0 16px 16px;padding:18px 28px;color:#ffffff;font-size:12px;line-height:1.5;">
      YDD Lagos North · events@afcokearo.org
    </div>
  </div>
</div>`

  const text =
    `Hello ${name},\n\n` +
    `You are registered for ${eventName}.\n` +
    (teamName ? `Team: ${teamName}\n` : '') +
    `Ticket code: ${code}\n` +
    `Status: ${status}\n\n` +
    `Show the QR at the door, or type the ticket code if the camera cannot read it.\n` +
    `The attached ticket.ics adds the event to your calendar.\n\n` +
    `Apostolic Faith Church, Oke Aro\n`

  return { subject, html, text }
}

/** Send the ticket email and stamp the send marker. Throws a named 4xx/5xx. */
export async function sendTicketEmailDelivery(
  event: Parameters<typeof directusFetch>[0],
  row: TicketEmailRegistration,
  eventRow: TicketEmailEvent,
  logComms?: {
    serverToken: string
    consentBasis?: CommsLogConsentBasis
    messageRef?: string
  },
): Promise<void> {
  if (!row.ticket_code || row.ticket_code.trim() === '') {
    throw createError({
      statusCode: 409,
      statusMessage: 'The ticket code is not ready',
      data: { code: 'ticket_not_ready' },
    })
  }
  if (!row.email || row.email.trim() === '') {
    throw createError({
      statusCode: 409,
      statusMessage: 'No stored email for this registration',
      data: { code: 'missing_recipient' },
    })
  }
  await assertEmailAllowedForSend(event, row.email)

  const code = row.ticket_code
  const name = ticketRegistrationName(row)
  const eventName = eventRow.title
  const status = row.registration_status
  const png = Buffer.from(ticketQrPng(code))
  const ics = buildTicketIcs({
    eventName,
    startsAt: eventRow.start_at,
    endsAt: eventRow.end_at ?? eventRow.start_at,
    location: eventRow.location ?? '',
    ticketCode: code,
    registrantName: name,
    organizerEmail: 'events@afcokearo.org',
  })

  const fallback = buildTicketEmailFallback(row, eventRow, code)
  const start = eventRow.start_at
    ? new Date(eventRow.start_at).toLocaleString('en-NG', {
        timeZone: 'Africa/Lagos',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : ''
  const eventLine = [start, eventRow.location ?? ''].filter(Boolean).join(' · ')
  // The ticket email names the team. Registrations assigned at create time
  // already carry it; older rows resolve it best-effort. A missing team never
  // blocks the email — the send still carries the QR for check-in.
  let teamName = String(row.team_name ?? '').trim()
  if (!teamName) {
    try {
      teamName = await resolveDeliveryTeamName(event, row, eventRow)
    } catch {
      teamName = ''
    }
    if (teamName === eventRow.title) teamName = ''
  }
  if (teamName) row.team_name = teamName
  const rendered = await renderEmailTemplate(
    event,
    String(useRuntimeConfig(event).directusServerToken ?? ''),
    'ticket_confirmation_email',
    {
      name,
      event_name: eventName,
      event_line: eventLine,
      ticket_code: code,
      status,
      team: teamName,
    },
    fallback,
  )

  const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
  const smtpPort = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Ticket mail transport is not configured',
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

  const commsServerToken = String(logComms?.serverToken ?? '')
  const commsConsent = logComms?.consentBasis ?? 'legitimate_interest'
  const commsRef = logComms?.messageRef ?? 'ticket_confirmation_email'
  try {
    await transporter.sendMail({
      from,
      to: row.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      attachments: [
        {
          filename: 'ticket-qr.png',
          content: png,
          contentType: 'image/png',
          cid: 'ticket-qr',
        },
        {
          filename: `afc-ticket-${code}.ics`,
          content: ics,
          contentType: 'text/calendar; charset=utf-8',
        },
      ],
    })
  } catch {
    if (commsServerToken && row.email) {
      await logCommsSend(event, commsServerToken, {
        channel: 'email',
        contact: String(row.email),
        consentBasis: commsConsent,
        status: 'failed',
        errorDetail: 'ticket_email_failed',
        messageRef: commsRef,
        event: row.event ?? eventRow.id,
      }).catch(() => null)
    }
    throw createError({
      statusCode: 502,
      statusMessage: 'The ticket email could not be sent',
      data: { code: 'ticket_email_failed' },
    })
  }
  if (commsServerToken && row.email) {
    await logCommsSend(event, commsServerToken, {
      channel: 'email',
      contact: String(row.email),
      consentBasis: commsConsent,
      status: 'sent',
      messageRef: commsRef,
      event: row.event ?? eventRow.id,
    }).catch(() => null)
  }

  try {
    await directusFetch(event, `/items/event_registrations/${row.id}`, {
      method: 'PATCH',
      body: { ticket_email_sent_at: new Date().toISOString() },
    })
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: 'Ticket email sent but the send marker could not be stored',
      data: { code: 'ticket_email_mark_failed' },
    })
  }
}

/**
 * Live SMTP transport for the public registration receipt (single challenge
 * follow-up: the public route used the in-memory stub, so receipts were
 * recorded but never delivered). Same host/credential/from handling as the
 * ticket mailer above. Throws the same named 503 when unconfigured — the
 * route turns that into a failed confirmation, never a failed registration.
 * No SMS equivalent exists yet (Termii transport pending): callers with no
 * email address must report a skipped receipt instead of sending a stub.
 */
export function smtpConfirmationTransport(
  event?: Parameters<typeof directusFetch>[0],
): ConfirmationTransport {
  const sent: ConfirmationSendResult[] = []
  return {
    channel: 'email',
    sent,
    async send(request: ConfirmationSendRequest): Promise<ConfirmationSendResult> {
      if (event) {
        const block = await isEmailBlockedForSend(event, request.to)
        if (block.blocked) {
          throw createError({
            statusCode: 409,
            statusMessage:
              'This email address is flagged as bounced or suppressed — update the email before sending.',
            data: { code: block.reason ?? 'email_suppressed' },
          })
        }
      }
      const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
      const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
      const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
      if (!smtpHost || !smtpUser || !smtpPassword) {
        throw createError({
          statusCode: 503,
          statusMessage: 'Ticket mail transport is not configured',
          data: { code: 'ticket_mail_unavailable' },
        })
      }
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number(process.env.NUXT_SMTP_PORT ?? 587),
        secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
        auth: { user: smtpUser, pass: smtpPassword },
      })
      const from = String(
        process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
      )
      const info = await transporter.sendMail({
        from,
        to: request.to,
        subject: request.subject,
        text: request.text,
        html: request.html,
      })
      const result: ConfirmationSendResult = {
        to: request.to,
        accepted: true,
        providerReference: String(info.messageId ?? ''),
      }
      sent.push(result)
      return result
    },
  }
}

export interface ApprovedWhatsappTemplate {
  providerTemplateId: string
  language: string
}

/** Read the approved ticket WhatsApp gate with the server token. */
export async function readApprovedTicketWhatsappTemplate(
  event: Parameters<typeof directusFetch>[0],
): Promise<ApprovedWhatsappTemplate> {
  try {
    const response = await directusFetch<{
      data: Array<{
        approval_status: string | null
        provider_template_id: string | null
      }>
    }>(event, '/items/message_templates', {
      accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
      query: {
        filter: { key: { _eq: TICKET_WHATSAPP_TEMPLATE_KEY }, active: { _eq: true } },
        limit: 1,
        fields: 'approval_status,provider_template_id',
      },
    })
    const template = response.data?.[0]
    if (
      template?.approval_status !== 'approved' ||
      !String(template.provider_template_id ?? '').trim()
    ) {
      throw createError({
        statusCode: 409,
        statusMessage: 'The church WhatsApp ticket template is not approved yet',
        data: { code: 'template_not_approved' },
      })
    }
    return {
      providerTemplateId: String(template.provider_template_id).trim(),
      language: '',
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'The WhatsApp template registry is unavailable',
      data: { code: 'template_store_unavailable' },
    })
  }
}

/** v6 {{7}} team display ("Name – Colour"). Falls back to the event title when
 * event runs no teams; throws team_not_assigned when the event has teams
 * but this registration is still unassigned, so v6 never goes out with a
 * placeholder where the board expects a real team. */
export async function resolveDeliveryTeamName(
  event: Parameters<typeof directusFetch>[0],
  row: TicketEmailRegistration,
  eventRow: TicketEmailEvent,
): Promise<string> {
  const direct = String(row.team_name ?? '').trim()
  if (direct !== '') return direct
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (serverToken !== '') {
    try {
      const registration = await directusFetch<{ data: Array<{ team: string | null }> }>(
        event,
        '/items/event_registrations',
        {
          accessToken: serverToken,
          query: { filter: { id: { _eq: row.id } }, fields: 'team', limit: 1 },
        },
      )
      const teamId = registration.data?.[0]?.team
      if (teamId) {
        const team = await directusFetch<{
          data: { name: string | null; color_name: string | null }
        }>(event, `/items/event_teams/${teamId}`, {
          accessToken: serverToken,
          query: { fields: 'name,color_name' },
        }).catch(() => null)
        const name = String(team?.data?.name ?? '').trim()
        if (name !== '') {
          const colour = String(team?.data?.color_name ?? '').trim()
          return colour ? `${name} – ${colour}` : name
        }
      }
      const teams = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/items/event_teams',
        {
          accessToken: serverToken,
          query: { filter: { event: { _eq: eventRow.id } }, fields: 'id', limit: 1 },
        },
      ).catch(() => null)
      if ((teams?.data ?? []).length > 0) {
        throw createError({
          statusCode: 409,
          statusMessage: 'Assign a team before sending the WhatsApp ticket',
          data: { code: 'team_not_assigned' },
        })
      }
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error
    }
  }
  return eventRow.title || 'the event'
}

/** Send the ticket QR through the approved WhatsApp template (v6: 7 fields + 3 buttons). */
export async function sendTicketWhatsappDelivery(
  event: Parameters<typeof directusFetch>[0],
  row: TicketEmailRegistration,
  eventRow: TicketEmailEvent,
  logComms?: {
    serverToken: string
    consentBasis?: CommsLogConsentBasis
    messageRef?: string
  },
): Promise<{
  accepted: boolean
  providerReference: string | null
  error: string | null
  providerCode: number | null
}> {
  if (!row.ticket_code || row.ticket_code.trim() === '') {
    throw createError({
      statusCode: 409,
      statusMessage: 'The ticket code is not ready',
      data: { code: 'ticket_not_ready' },
    })
  }
  if (row.ticket_whatsapp_sent_at) {
    return {
      accepted: false,
      providerReference: null,
      error: 'already_sent',
      providerCode: null,
    }
  }
  const to = toE164Digits(row.phone)
  if (to.length < 7) {
    throw createError({
      statusCode: 409,
      statusMessage: 'No valid WhatsApp number on this registration',
      data: { code: 'missing_recipient' },
    })
  }

  const env = resolveWhatsappEnv(useRuntimeConfig(event))
  if (!env) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Church WhatsApp is not configured',
      data: { code: 'whatsapp_unavailable' },
    })
  }
  const template = await readApprovedTicketWhatsappTemplate(event)
  const teamName = await resolveDeliveryTeamName(event, row, eventRow)
  const qrMediaId = await uploadTicketQrMedia(
    env,
    ticketQrPng(row.ticket_code, 16),
    row.ticket_code,
  )
  const components = buildTicketWhatsappComponents({
    registrantName: ticketRegistrationName(row),
    firstName: row.registrant_first_name,
    eventName: eventRow.title,
    eventLine: ticketEventDate(eventRow),
    eventDate: ticketEventDate(eventRow),
    eventVenue: eventRow.location,
    eventArea: eventRow.address ?? null,
    teamName,
    ticketCode: row.ticket_code,
    qrLink: ticketQrLink(env.publicBaseUrl, row.ticket_code),
    qrMediaId,
    flyerCode: row.ticket_code,
  })
  const outcome = await sendTicketWhatsappTemplate({
    env,
    sendKey: `ticket:${row.id}:${Date.now()}`,
    to,
    templateName: template.providerTemplateId,
    language: env.templateLangTicket,
    components,
  })
  if (outcome.accepted) {
    try {
      await directusFetch(event, `/items/event_registrations/${row.id}`, {
        method: 'PATCH',
        accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
        body: { ticket_whatsapp_sent_at: new Date().toISOString() },
      })
    } catch {
      // Delivery succeeded; a marker write failure must not turn it into an error.
    }
  }
  const commsServerToken = String(logComms?.serverToken ?? '')
  if (commsServerToken && row.phone) {
    await logCommsSend(event, commsServerToken, {
      channel: 'whatsapp',
      contact: String(row.phone),
      consentBasis: logComms?.consentBasis ?? 'legitimate_interest',
      status: outcome.accepted ? 'sent' : 'failed',
      providerReference: outcome.providerReference,
      errorDetail: outcome.accepted ? null : (outcome.error ?? 'whatsapp_failed'),
      messageRef: logComms?.messageRef ?? template.providerTemplateId,
      event: row.event ?? eventRow.id,
    }).catch(() => null)
  }
  return {
    accepted: outcome.accepted,
    providerReference: outcome.providerReference,
    error: outcome.error,
    providerCode: outcome.providerCode,
  }
}
