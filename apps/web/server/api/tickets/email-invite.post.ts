import { createError, defineEventHandler, readBody, setHeader } from 'h3'
import { emailSchema } from '@afc/shared'
import nodemailer from 'nodemailer'
import { logCommsSend } from '../../utils/communication-log'
import { assertEmailAllowedForSend } from '../../utils/email-bounces'
import { directusFetch } from '../../utils/directus'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'

interface RegistrationRow {
  id: string
  ticket_code: string
  registrant_first_name: string
  registrant_last_name: string
  event: string
}

interface EventRow {
  id: string
  title: string
  start_at: string
  end_at: string
  location: string | null
}

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Send one friend invitation by email for a registered ticket holder.
 *
 * The ticket code is the bearer key: the inviter does not need a portal
 * session on the public confirmation page. The inviter name is read from the
 * registration, never accepted from the body, so the signature cannot be
 * forged. Only the invitee's name/email and the rendered message leave the
 * server; the inviter's email/phone is never read.
 */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const body = await readBody<Record<string, unknown>>(event)
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  const inviteeName =
    typeof body.invitee_name === 'string' ? body.invitee_name.trim() : ''
  const inviteeEmail =
    typeof body.invitee_email === 'string' ? body.invitee_email.trim() : ''

  if (!code || code.length > 64 || !/^[A-Za-z0-9._-]+$/.test(code)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid ticket code is required',
    })
  }
  if (!inviteeName || inviteeName.length > 120) {
    throw createError({
      statusCode: 400,
      statusMessage: "Enter your friend's name",
      data: { code: 'invalid_invitee_name' },
    })
  }
  const emailCheck = emailSchema.safeParse(inviteeEmail)
  if (!emailCheck.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a valid email address for your friend',
      data: { code: 'invalid_invitee_email' },
    })
  }
  const to = emailCheck.data

  const clientKey = resolveRateLimitKey(
    event.node.req.headers as Record<string, string | string[] | undefined>,
    event.node.req.socket?.remoteAddress,
    'ticket-email-invite',
  )
  const ipLimit = checkPublicRateLimit(clientKey)
  const codeLimit = checkPublicRateLimit(`ticket-email-invite:code:${code}`)
  if (!ipLimit.allowed || !codeLimit.allowed) {
    setHeader(
      event,
      'Retry-After',
      Math.max(
        1,
        Math.ceil(
          (ipLimit.allowed ? codeLimit.retryAfterMs : ipLimit.retryAfterMs) / 1000,
        ),
      ),
    )
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many invitations — try again shortly',
    })
  }

  const registrations = await directusFetch<{ data: RegistrationRow[] }>(
    event,
    '/items/event_registrations',
    {
      query: {
        filter: { ticket_code: { _eq: code } },
        limit: 1,
        fields: 'id,ticket_code,registrant_first_name,registrant_last_name,event',
      },
    },
  )
  const registration = registrations.data?.[0]
  if (!registration) {
    throw createError({ statusCode: 404, statusMessage: 'That ticket was not found' })
  }

  const eventResponse = await directusFetch<{ data: EventRow }>(
    event,
    `/items/events/${registration.event}`,
    { query: { fields: 'id,title,start_at,end_at,location' } },
  )
  const eventRow = eventResponse.data
  if (!eventRow) {
    throw createError({ statusCode: 502, statusMessage: 'Event facts unavailable' })
  }

  const inviterName =
    `${registration.registrant_first_name} ${registration.registrant_last_name}`.trim()
  const eventDate = eventRow.start_at
    ? new Date(eventRow.start_at).toLocaleString('en-NG', {
        timeZone: 'Africa/Lagos',
        dateStyle: 'long',
        timeStyle: 'short',
      })
    : 'Date to be confirmed'
  const location =
    eventRow.location ?? 'Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro'
  const registerUrl = 'https://afcokearo.org/ystc26/#register'
  const subject = `${inviterName} invited you to ${eventRow.title}`

  const text =
    `Hi ${inviteeName},\n\n` +
    `${inviterName} invited you to ${eventRow.title}.\n` +
    `${eventDate}\n${location}\n` +
    `Free — no fees.\n\n` +
    `Register here: ${registerUrl}\n\n` +
    `— ${inviterName}\n` +
    `Apostolic Faith Church, Oke Aro · events@afcokearo.org\n`

  const html = `<div style="margin:0;padding:0;background:#F3F6FC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#090B19;">
  <div style="max-width:600px;margin:0 auto;padding:24px;">
    <div style="background:#090B19;border-radius:16px 16px 0 0;padding:28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.8;">Apostolic Faith Church, Oke Aro · invitation</div>
      <div style="font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.2;margin-top:10px;">${esc(eventRow.title)}</div>
      <div style="font-size:14px;opacity:.85;margin-top:10px;">${esc(eventDate)} · ${esc(location)}</div>
    </div>
    <div style="background:#ffffff;padding:28px;border:1px solid #E8F0FA;border-top:0;">
      <p style="margin:0 0 16px;font-size:16px;">Hi ${esc(inviteeName)},</p>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.7;"><strong>${esc(inviterName)}</strong> invited you to ${esc(eventRow.title)}. It is free — no fees, no payment step.</p>
      <p style="margin:0 0 22px;font-size:16px;line-height:1.7;">${esc(eventDate)}<br>${esc(location)}</p>
      <p style="margin:0 0 22px;"><a href="${registerUrl}" style="display:inline-block;background:#1A63B4;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:600;">Register for PATHWAY</a></p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.7;">If the button does not work, open <a href="${registerUrl}" style="color:#1A63B4;">${registerUrl}</a>.</p>
      <p style="margin:24px 0 0;font-size:15px;">Signed,<br><strong>${esc(inviterName)}</strong></p>
    </div>
    <div style="background:#29186B;border-radius:0 0 16px 16px;padding:18px 28px;color:#ffffff;font-size:12px;line-height:1.5;">
      Apostolic Faith Church, Oke Aro · events@afcokearo.org · Free event
    </div>
  </div>
</div>`

  await assertEmailAllowedForSend(event, to)
  const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Invitation mail is not configured',
    })
  }

  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: Number(process.env.NUXT_SMTP_PORT ?? 587),
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: { user: smtpUser, pass: smtpPassword },
  })

  const commsServerToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  try {
    await transporter.sendMail({
      from,
      to,
      replyTo: 'events@afcokearo.org',
      subject,
      text,
      html,
    })
  } catch {
    if (commsServerToken) {
      await logCommsSend(event, commsServerToken, {
        channel: 'email',
        contact: to,
        consentBasis: 'inviter_vouched',
        status: 'failed',
        errorDetail: 'invite_email_failed',
        messageRef: 'event_invite_email',
        event: String(registration.event ?? eventRow?.id ?? ''),
      }).catch(() => null)
    }
    throw createError({
      statusCode: 502,
      statusMessage: 'The invitation email could not be sent',
      data: { code: 'invite_email_failed' },
    })
  }

  if (commsServerToken) {
    await logCommsSend(event, commsServerToken, {
      channel: 'email',
      contact: to,
      consentBasis: 'inviter_vouched',
      status: 'sent',
      messageRef: 'event_invite_email',
      event: String(registration.event ?? eventRow?.id ?? ''),
    }).catch(() => null)
  }

  return { data: { sent: true } }
})
