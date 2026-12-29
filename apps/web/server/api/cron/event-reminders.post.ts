import type { H3Event } from 'h3'
import { directusFetch } from '../../utils/directus'
import { isEmailBlockedForSend } from '../../utils/email-bounces'

/**
 * POST /api/cron/event-reminders?kind=today|weekly
 *
 * Sends the events-today reminder and the Saturday-night weekly digest.
 * The route is called by the host cron through localhost, so it accepts a
 * loopback caller or the shared cron secret. Recipients come from
 * NUXT_EVENT_REMINDER_EMAILS (comma-separated), falling back to the events
 * inbox. Empty event lists send nothing.
 */
function isLoopback(event: H3Event): boolean {
  const address = event.node.req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function lagosDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function dayKey(value: Date): string {
  return value.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const secret = String(config.cronSecret ?? '').trim()
  const supplied = String(getHeader(event, 'x-afc-cron-secret') ?? '').trim()
  if (!isLoopback(event) && (!secret || supplied !== secret)) {
    throw createError({ statusCode: 403, statusMessage: 'Cron access only' })
  }

  const kind = String(getQuery(event).kind ?? 'today')
  if (kind !== 'today' && kind !== 'weekly') {
    throw createError({
      statusCode: 400,
      statusMessage: 'kind must be today or weekly',
    })
  }

  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The event reminder store is not configured',
    })
  }

  const now = new Date()
  const start = new Date(now)
  start.setUTCHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + (kind === 'weekly' ? 7 : 1))

  const filter = {
    _and: [
      { status: { _eq: 'published' } },
      { start_at: { _lte: end.toISOString() } },
      {
        _or: [
          { end_at: { _gte: start.toISOString() } },
          {
            _and: [
              { end_at: { _null: true } },
              { start_at: { _gte: start.toISOString() } },
            ],
          },
        ],
      },
    ],
  }

  const response = await directusFetch<{
    data: Array<Record<string, unknown>>
  }>(event, '/items/events', {
    accessToken: serverToken,
    query: {
      filter: JSON.stringify(filter),
      fields: 'id,title,start_at,end_at,location,address,event_mode,meeting_link',
      sort: 'start_at',
      limit: 100,
    },
  })
  const events = response.data ?? []

  const rawRecipients = String(config.eventReminderEmails || 'events@afcokearo.org')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.includes('@'))
  const recipients: string[] = []
  for (const candidate of rawRecipients) {
    if (!(await isEmailBlockedForSend(event, candidate)).blocked) {
      recipients.push(candidate)
    }
  }
  if (recipients.length === 0) {
    throw createError({
      statusCode: 503,
      statusMessage: 'No event reminder recipients are configured',
    })
  }

  if (events.length === 0) {
    return {
      data: {
        kind,
        events: 0,
        sent: false,
        reason: 'no_events',
        recipients,
      },
    }
  }

  const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
  const smtpPort = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The reminder mail transport is not configured',
    })
  }

  const rows = events
    .map((row) => {
      const title = esc(row.title ?? 'Event')
      const when =
        row.end_at &&
        String(row.end_at).slice(0, 10) !== String(row.start_at).slice(0, 10)
          ? `${esc(lagosDate(String(row.start_at)))} – ${esc(lagosDate(String(row.end_at)))}`
          : esc(lagosDate(String(row.start_at)))
      const where =
        row.event_mode === 'virtual'
          ? 'Virtual'
          : esc(row.location ?? row.address ?? 'Venue to be confirmed')
      return `<tr><td style="padding:10px 12px;border-bottom:1px solid #e8edf5;"><strong>${title}</strong><br><span style="color:#525968;font-size:13px;">${when}</span></td><td style="padding:10px 12px;border-bottom:1px solid #e8edf5;color:#525968;font-size:13px;">${where}</td></tr>`
    })
    .join('')
  const text = events
    .map((row) => {
      const when =
        row.end_at &&
        String(row.end_at).slice(0, 10) !== String(row.start_at).slice(0, 10)
          ? `${lagosDate(String(row.start_at))} – ${lagosDate(String(row.end_at))}`
          : lagosDate(String(row.start_at))
      return `- ${row.title ?? 'Event'}: ${when} (${row.event_mode === 'virtual' ? 'Virtual' : (row.location ?? row.address ?? 'Venue TBC')})`
    })
    .join('\n')
  const subject =
    kind === 'today'
      ? `Events today — ${dayKey(now)}`
      : `This week at AFC — ${dayKey(now)}`
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111;max-width:680px;margin:0 auto;">
  <h2 style="margin:0 0 4px">${esc(subject)}</h2>
  <p style="margin:0 0 16px;color:#525968;">Apostolic Faith Church, Oke Aro</p>
  <table style="border-collapse:collapse;width:100%;background:#fff;border:1px solid #e8edf5;border-radius:12px;overflow:hidden;">${rows}</table>
  <p style="margin:16px 0 0;font-size:13px;color:#525968;">Open the portal calendar for the full schedule and multi-day events.</p>
</div>`

  const nodemailer = await import('nodemailer')
  const transporter = nodemailer.default.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: { user: smtpUser, pass: smtpPassword },
  })
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  try {
    await transporter.sendMail({
      from,
      to: recipients.join(', '),
      subject,
      text,
      html,
    })
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: 'The event reminder email could not be sent',
    })
  }

  return {
    data: {
      kind,
      events: events.length,
      sent: true,
      recipients,
    },
  }
})
