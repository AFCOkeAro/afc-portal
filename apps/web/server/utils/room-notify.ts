import type { H3Event } from 'h3'
import nodemailer from 'nodemailer'
import { resolveWhatsappEnv, toE164Digits } from './whatsapp-transport'
import { isEmailBlockedForSend } from './email-bounces'

export interface RoomWelcomeRecipient {
  name: string
  email: string | null
  phone: string | null
  ticketCode: string | null
}

export interface RoomWelcomeInput {
  eventTitle: string
  roomName: string
  building: string | null
  notes: string | null
  checkInUrl: string
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function roomLine(input: RoomWelcomeInput): string {
  return [input.roomName, input.building].filter(Boolean).join(' · ')
}

export function roomWelcomeText(
  recipient: RoomWelcomeRecipient,
  input: RoomWelcomeInput,
): string {
  return [
    `Hello ${recipient.name},`,
    '',
    `Your room for ${input.eventTitle} is ready.`,
    `Room: ${roomLine(input)}`,
    input.notes ? `Guide: ${input.notes}` : '',
    recipient.ticketCode ? `Ticket: ${recipient.ticketCode}` : '',
    `Check-in: ${input.checkInUrl}`,
    '',
    'Please keep this message. The welcome desk can help if anything changes.',
    'Apostolic Faith Church, Oke Aro',
  ]
    .filter((line) => line !== '')
    .join('\n')
}

export async function sendRoomWelcomeEmail(
  event: H3Event,
  recipient: RoomWelcomeRecipient,
  input: RoomWelcomeInput,
): Promise<boolean> {
  if (!recipient.email) return false
  if ((await isEmailBlockedForSend(event, recipient.email)).blocked) return false
  const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
  const smtpPort = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) return false

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: { user: smtpUser, pass: smtpPassword },
  })
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const text = roomWelcomeText(recipient, input)
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#111">
  <h2 style="margin:0 0 12px">Your room for ${esc(input.eventTitle)}</h2>
  <p>Hello ${esc(recipient.name)},</p>
  <p>Your room is ready. Please keep this message for check-in.</p>
  <table style="border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:6px 12px;font-weight:700">Room</td><td style="padding:6px 12px">${esc(roomLine(input))}</td></tr>
    ${
      input.notes
        ? `<tr><td style="padding:6px 12px;font-weight:700">Guide</td><td style="padding:6px 12px">${esc(input.notes)}</td></tr>`
        : ''
    }
    ${
      recipient.ticketCode
        ? `<tr><td style="padding:6px 12px;font-weight:700">Ticket</td><td style="padding:6px 12px">${esc(recipient.ticketCode)}</td></tr>`
        : ''
    }
  </table>
  <p><a href="${esc(input.checkInUrl)}">Open the event check-in page</a></p>
  <p style="color:#555;font-size:13px">Apostolic Faith Church, Oke Aro · events@afcokearo.org</p>
</div>`
  try {
    await transporter.sendMail({
      from,
      to: recipient.email,
      subject: `Your room for ${input.eventTitle}`,
      text,
      html,
    })
    return true
  } catch {
    return false
  }
}

export async function sendRoomWelcomeWhatsapp(
  event: H3Event,
  recipient: RoomWelcomeRecipient,
  input: RoomWelcomeInput,
): Promise<boolean> {
  const config = useRuntimeConfig(event)
  const env = resolveWhatsappEnv(config)
  if (!env || !recipient.phone) return false
  const to = toE164Digits(recipient.phone)
  if (to.length < 7) return false
  try {
    const response = await fetch(
      `https://graph.facebook.com/v${env.apiVersion}/${env.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'text',
          text: { preview_url: false, body: roomWelcomeText(recipient, input) },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    )
    return response.ok
  } catch {
    return false
  }
}
