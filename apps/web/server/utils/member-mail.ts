import nodemailer from 'nodemailer'
import type { H3Event } from 'h3'
import { renderEmailTemplate } from './email-template'
import { assertEmailAllowedForSend } from './email-bounces'

/**
 * Member email transport (AFC-1314 item 2). The minimal nodemailer
 * transport copied from the ticket flow (api/tickets/flow-send.post.ts):
 * same NUXT_SMTP_* env, same secure/port handling. Sender branding is
 * consistent with the ticket email by construction — one env knob
 * (NUXT_TICKET_FROM) with the same default, one visual language.
 *
 * The caller (api/auth/member-password/request.post.ts) builds the link and
 * owns the token; this module never logs a recipient or a token. Delivery
 * failures throw and the route answers the generic ack — a bounce is
 * indistinguishable from a send, so there is nothing for a caller to learn.
 */

export interface MemberPasswordResetEmail {
  to: string
  firstName: string
  resetUrl: string
}

/**
 * True when the SMTP transport env is present (host + user + password, the
 * same three flow-send.post.ts requires). Port and secure have defaults.
 */
export function memberMailTransportConfigured(): boolean {
  return Boolean(
    process.env.NUXT_SMTP_HOST &&
    process.env.NUXT_SMTP_USER &&
    process.env.NUXT_SMTP_PASSWORD,
  )
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Send the member set-password email. The link is the caller's; the expiry
 * copy (60 minutes) mirrors MEMBER_PASSWORD_RESET_EXPIRY_MINUTES, which the
 * route uses to stamp the row — one value, stated once per email.
 */
export async function sendMemberPasswordResetEmail(
  event: H3Event,
  email: MemberPasswordResetEmail,
): Promise<void> {
  await assertEmailAllowedForSend(event, email.to)
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const name = esc(email.firstName || 'there')
  const fallbackSubject = 'Set your Apostolic Faith Church member password'

  const fallbackHtml = `<div style="margin:0;padding:0;background:#F3F6FC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#090B19;">
  <div style="max-width:600px;margin:0 auto;padding:24px;">
    <div style="background:#1A63B4;border-radius:16px 16px 0 0;padding:28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.85;">Apostolic Faith Church, Oke Aro</div>
      <div style="font-size:26px;line-height:1.2;font-weight:700;margin-top:8px;">Member portal access</div>
      <div style="font-size:14px;opacity:.9;margin-top:8px;">Set your password</div>
    </div>
    <div style="background:#ffffff;padding:28px;border:1px solid #E8F0FA;border-top:0;">
      <p style="margin:0 0 16px;font-size:16px;">Hi ${name},</p>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.6;">Use the button below to set the password for your member account. The link works once and expires in 60 minutes.</p>
      <div style="text-align:center;margin:0 0 20px;">
        <a href="${esc(email.resetUrl)}" style="display:inline-block;background:#1A63B4;color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;padding:14px 28px;border-radius:10px;">Set your password</a>
      </div>
      <div style="background:#F3F6FC;border-left:5px solid #F5BE00;border-radius:10px;padding:18px 20px;margin:0 0 24px;">
        <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#525968;">If the button does not work</div>
        <div style="font-size:14px;line-height:1.6;word-break:break-all;margin-top:6px;">Open this link: ${esc(email.resetUrl)}</div>
      </div>
      <p style="margin:0 0 8px;font-size:14px;line-height:1.6;">If you did not request this, you can ignore this email — nothing changes until the link is used.</p>
      <p style="margin:0;font-size:14px;color:#525968;">Need help? Reply to this email or contact the church office.</p>
    </div>
    <div style="background:#29186B;border-radius:0 0 16px 16px;padding:18px 28px;color:#ffffff;font-size:12px;line-height:1.5;">
      YDD Lagos North · events@afcokearo.org
    </div>
  </div>
</div>`

  const fallbackText =
    `Hello ${name},\n\n` +
    `Set the password for your Apostolic Faith Church member account with this link (works once, expires in 60 minutes):\n\n` +
    `${email.resetUrl}\n\n` +
    `If you did not request this, ignore this email.\n\n` +
    `Apostolic Faith Church, Oke Aro\n`

  const rendered = await renderEmailTemplate(
    event,
    String(useRuntimeConfig(event).directusServerToken ?? ''),
    'member_password_reset_email',
    { first_name: email.firstName, reset_url: email.resetUrl },
    { subject: fallbackSubject, html: fallbackHtml, text: fallbackText },
  )

  const transporter = nodemailer.createTransport({
    host: String(process.env.NUXT_SMTP_HOST ?? ''),
    port: Number(process.env.NUXT_SMTP_PORT ?? 587),
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: {
      user: String(process.env.NUXT_SMTP_USER ?? ''),
      pass: String(process.env.NUXT_SMTP_PASSWORD ?? ''),
    },
  })

  await transporter.sendMail({
    from,
    to: email.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  })
}

export interface MemberWelcomeEmail {
  to: string
  firstName: string
  loginUrl: string
  memberUrl: string
  /** One-click address check (stateless 30-day link). Empty = skip the line. */
  confirmUrl?: string
}

/**
 * Welcome email after the membership step (AFC-1355). Its job is recovery:
 * the person can sign in even if the event step failed, and the member page
 * carries the one-click event card. Best-effort at the caller; never blocks
 * the membership response.
 */
export async function sendMemberWelcomeEmail(
  event: H3Event,
  email: MemberWelcomeEmail,
): Promise<void> {
  await assertEmailAllowedForSend(event, email.to)
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const name = esc(email.firstName || 'there')
  const fallbackSubject = 'Your Apostolic Faith Church member account'
  const confirmLine = email.confirmUrl
    ? `Please confirm this email address (one click, keeps your ticket emails reaching you): ${email.confirmUrl}\n\n`
    : ''
  const fallbackText =
    `Hello ${name},\n\n` +
    `Your Apostolic Faith Church member account is ready.\n\n` +
    confirmLine +
    `Sign in: ${email.loginUrl}\n` +
    `Your member page: ${email.memberUrl}\n\n` +
    `If your PATHWAY event registration did not complete, sign in and use the event card on your member page.\n\n` +
    `Apostolic Faith Church, Oke Aro\n`
  const fallbackHtml = `<div style="margin:0;padding:0;background:#F3F6FC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#090B19;">
  <div style="max-width:600px;margin:0 auto;padding:24px;">
    <div style="background:#1A63B4;border-radius:16px 16px 0 0;padding:28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.85;">Apostolic Faith Church, Oke Aro</div>
      <div style="font-size:26px;line-height:1.2;font-weight:700;margin-top:8px;">Your member account is ready</div>
    </div>
    <div style="background:#ffffff;padding:28px;border:1px solid #E8F0FA;border-top:0;">
      <p style="margin:0 0 16px;font-size:16px;">Hi ${name},</p>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.6;">Your membership record is saved. Sign in to view your ticket or finish your PATHWAY event registration.</p>
      <p style="margin:0 0 20px;"><a href="${esc(email.loginUrl)}" style="display:inline-block;background:#1A63B4;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:600;">Sign in to the member portal</a></p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.7;">Member page: <a href="${esc(email.memberUrl)}">${esc(email.memberUrl)}</a></p>
      ${email.confirmUrl ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.7;">Please <a href="${esc(email.confirmUrl)}">confirm this email address</a> (one click — keeps your ticket emails reaching you).</p>` : ''}
      <p style="margin:0;font-size:14px;color:#525968;">Need help? Reply to this email or contact events@afcokearo.org.</p>
    </div>
    <div style="background:#29186B;border-radius:0 0 16px 16px;padding:18px 28px;color:#ffffff;font-size:12px;">YDD Lagos North · events@afcokearo.org</div>
  </div>
</div>`
  const rendered = await renderEmailTemplate(
    event,
    String(useRuntimeConfig(event).directusServerToken ?? ''),
    'member_welcome_email',
    {
      first_name: email.firstName,
      login_url: email.loginUrl,
      member_url: email.memberUrl,
      confirm_url: email.confirmUrl ?? '',
    },
    { subject: fallbackSubject, html: fallbackHtml, text: fallbackText },
  )
  const transporter = nodemailer.createTransport({
    host: String(process.env.NUXT_SMTP_HOST ?? ''),
    port: Number(process.env.NUXT_SMTP_PORT ?? 587),
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: {
      user: String(process.env.NUXT_SMTP_USER ?? ''),
      pass: String(process.env.NUXT_SMTP_PASSWORD ?? ''),
    },
  })
  await transporter.sendMail({
    from,
    to: email.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  })
}

/** Send a 6-digit Telegram chat-linking code to the person's church email. */
export async function sendTelegramLinkCodeEmail(
  event: H3Event,
  email: { to: string; firstName: string; code: string },
): Promise<void> {
  await assertEmailAllowedForSend(event, email.to)
  if (!memberMailTransportConfigured()) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The mail service is not configured',
      data: { code: 'mail_not_configured' },
    })
  }
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const name = esc(email.firstName || 'there')
  const transporter = nodemailer.createTransport({
    host: String(process.env.NUXT_SMTP_HOST ?? ''),
    port: Number(process.env.NUXT_SMTP_PORT ?? 587),
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: {
      user: String(process.env.NUXT_SMTP_USER ?? ''),
      pass: String(process.env.NUXT_SMTP_PASSWORD ?? ''),
    },
  })
  await transporter.sendMail({
    from,
    to: email.to,
    subject: 'Your Apostolic Faith Church Telegram linking code',
    text:
      `Hello ${name},\n\n` +
      `Your Telegram linking code is: ${email.code}\n\n` +
      `Enter this code in the church Telegram bot to link your Telegram chat to your church record. It expires in 15 minutes.\n\n` +
      `If you did not request this, ignore this email.\n`,
    html: `<div style="font-family:Arial,sans-serif;padding:24px;color:#111827">
      <p>Hello ${name},</p>
      <p>Your Telegram linking code is:</p>
      <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0">${esc(email.code)}</p>
      <p>Enter this code in the church Telegram bot to link your Telegram chat to your church record. It expires in 15 minutes.</p>
      <p style="color:#6b7280;font-size:13px">If you did not request this, ignore this email.</p>
    </div>`,
  })
}

/** Send the 6-digit sign-in verification code (member and staff login). */
export async function sendLoginVerificationCodeEmail(
  event: H3Event,
  email: { to: string; firstName: string; code: string },
): Promise<void> {
  await assertEmailAllowedForSend(event, email.to)
  if (!memberMailTransportConfigured()) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The mail service is not configured',
      data: { code: 'mail_not_configured' },
    })
  }
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const name = esc(email.firstName || 'there')
  const fallbackSubject = 'Your Apostolic Faith Church sign-in verification code'
  const fallbackText =
    `Hello ${name},\n\n` +
    `Your sign-in verification code is: ${email.code}\n\n` +
    `Enter this code on the sign-in page to finish logging in. It expires in 15 minutes.\n\n` +
    `If you did not try to sign in, change your password and tell the church office.\n\n` +
    `Apostolic Faith Church, Oke Aro\n`
  const fallbackHtml = `<div style="margin:0;padding:0;background:#F3F6FC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#090B19;">
  <div style="max-width:600px;margin:0 auto;padding:24px;">
    <div style="background:#1A63B4;border-radius:16px 16px 0 0;padding:28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.85;">Apostolic Faith Church, Oke Aro</div>
      <div style="font-size:26px;line-height:1.2;font-weight:700;margin-top:8px;">Verify your email to sign in</div>
    </div>
    <div style="background:#ffffff;padding:28px;border:1px solid #E8F0FA;border-top:0;">
      <p style="margin:0 0 16px;font-size:16px;">Hi ${name},</p>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Enter this code on the sign-in page to finish logging in to your portal account:</p>
      <p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:16px 0">${esc(email.code)}</p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;">This code expires in 15 minutes and can be used once.</p>
      <p style="margin:0;font-size:14px;color:#525968;">If you did not try to sign in, change your password and contact the church office.</p>
    </div>
    <div style="background:#29186B;border-radius:0 0 16px 16px;padding:18px 28px;color:#ffffff;font-size:12px;line-height:1.5;">
      YDD Lagos North · events@afcokearo.org
    </div>
  </div>
</div>`
  const rendered = await renderEmailTemplate(
    event,
    String(useRuntimeConfig(event).directusServerToken ?? ''),
    'login_verification_email',
    { first_name: email.firstName, code: email.code },
    { subject: fallbackSubject, html: fallbackHtml, text: fallbackText },
  )
  const transporter = nodemailer.createTransport({
    host: String(process.env.NUXT_SMTP_HOST ?? ''),
    port: Number(process.env.NUXT_SMTP_PORT ?? 587),
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: {
      user: String(process.env.NUXT_SMTP_USER ?? ''),
      pass: String(process.env.NUXT_SMTP_PASSWORD ?? ''),
    },
  })
  await transporter.sendMail({
    from,
    to: email.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  })
}
