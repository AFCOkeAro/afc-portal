import { z } from 'zod'
import nodemailer from 'nodemailer'
import {
  assertUuidParam,
  findScopedItem,
  getPortalScope,
  requireCan,
  scopeFilter,
  throwValidation,
} from '../../../utils/portal'
import { logCommsSend, type CommsLogConsentBasis } from '../../../utils/communication-log'
import { assertEmailAllowedForSend } from '../../../utils/email-bounces'

/**
 * POST /api/visitors/:id/message — one-off message to a single visitor.
 *
 * The visitor stack is people-less by design (no comms audience, no consent
 * rows), so bulk comms can never reach visitors. This route is the narrow
 * exception: a welfare follow-up to exactly one visitor whose contact the
 * caller already sees, gated on visitors:update (same staff who work the
 * follow-up queue), channel explicit per call, audited as a manual
 * communication row. No bulk fan-out — a visitor who needs campaigns
 * converts to a member first (POST convert).
 *
 * Email sends today via the shared SMTP transport. WhatsApp answers 501
 * until an approved one-off template exists (Meta rejects free-text outside
 * the 24h window) — the 501 names the blocker instead of pretending.
 */
const schema = z.object({
  channel: z.enum(['email', 'whatsapp']),
  subject: z.string().trim().max(200).optional().default(''),
  message: z.string().trim().min(1).max(2000),
})

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'visitors', 'update')
  const id = assertUuidParam(getRouterParam(event, 'id'), 'visitor', 'invalid_visitor_id')

  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const visitor = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'visitors',
    id,
    {
      fields: ['id', 'first_name', 'last_name', 'email', 'phone'],
      scope: scopeFilter(scope),
    },
  )
  if (!visitor) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Visitor not found',
      data: { code: 'visitor_not_found' },
    })
  }

  const name =
    `${String(visitor.first_name ?? '').trim()} ${String(visitor.last_name ?? '').trim()}`.trim() ||
    'Friend'
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')

  if (form.channel === 'whatsapp') {
    throw createError({
      statusCode: 501,
      statusMessage: 'Visitor WhatsApp needs an approved one-off template first',
      data: { code: 'visitor_whatsapp_template_pending' },
    })
  }

  const to = String(visitor.email ?? '').trim()
  if (!/\S+@\S+\.\S+/.test(to)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'This visitor has no email address on file',
      data: { code: 'visitor_no_email' },
    })
  }
  await assertEmailAllowedForSend(event, to)
  const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Email is not configured',
      data: { code: 'mail_unavailable' },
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
  const esc = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  await transporter.sendMail({
    from,
    to,
    subject: form.subject || 'A note from Apostolic Faith Church, Oke Aro',
    text: `Hello ${name},\n\n${form.message}\n\nApostolic Faith Church, Oke Aro`,
    html: `<p>Hello ${esc(name)},</p><p>${esc(form.message).replace(/\n/g, '<br>')}</p><p>Apostolic Faith Church, Oke Aro</p>`,
  })
  await logCommsSend(event, serverToken, {
    channel: 'email',
    contact: to,
    consentBasis: 'legitimate_interest' as CommsLogConsentBasis,
    status: 'sent',
    messageRef: 'visitor_one_off',
  }).catch(() => null)
  return { data: { sent: true, channel: 'email' } }
})
