import type { H3Event } from 'h3'
import {
  buildPastorReport,
  renderPastorReport,
  type PastorReportKind,
} from '../../utils/pastor-report'
import { sendTelegramText, telegramConfigFromRuntime } from '../../utils/telegram'
import { loadTelegramRecipients } from '../../utils/telegram-recipients'

/**
 * POST /api/cron/pastor-report?kind=daily|weekly|auto&dry=1
 *
 * The pastor report: upcoming birthdays + anniversaries with a celebration
 * prompt, plus YTD attendance average, blessings and visitors. Sent over
 * Telegram to each configured pastor chat id (personal delivery — a pastor
 * messages the church bot once and receives their own copy; no group).
 *
 * Called by the host cron at 06:00 Africa/Lagos daily (`kind=auto` sends
 * the weekly next-7-days edition on Sundays and today's edition on other
 * days), through container localhost like the event-reminder cron, or with
 * the shared cron secret from an external scheduler. Fail-closed: without
 * NUXT_TELEGRAM_BOT_TOKEN + at least one pastor chat id the route answers
 * `telegram_not_configured` and sends nothing to anyone. `dry=1` builds
 * and returns the text without sending (preview/smoke).
 */
function isLoopback(event: H3Event): boolean {
  const address = event.node.req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function lagosWeekday(now: Date): number {
  // 0 = Sunday … 6 = Saturday, Africa/Lagos.
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Lagos',
    weekday: 'short',
  }).format(now)
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  }
  return map[weekday] ?? now.getUTCDay()
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const secret = String(config.cronSecret ?? '').trim()
  const supplied = String(getHeader(event, 'x-afc-cron-secret') ?? '').trim()
  if (!isLoopback(event) && (!secret || supplied !== secret)) {
    throw createError({ statusCode: 403, statusMessage: 'Cron access only' })
  }

  const now = new Date()
  const rawKind = String(getQuery(event).kind ?? 'auto')
  let kind: PastorReportKind
  if (rawKind === 'daily' || rawKind === 'weekly') {
    kind = rawKind
  } else if (rawKind === 'auto') {
    kind = lagosWeekday(now) === 0 ? 'weekly' : 'daily'
  } else {
    throw createError({
      statusCode: 400,
      statusMessage: 'kind must be daily, weekly or auto',
    })
  }
  const dry = String(getQuery(event).dry ?? '') === '1'

  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The pastor report store is not configured',
      data: { code: 'pastor_report_not_configured' },
    })
  }

  const telegram = telegramConfigFromRuntime(config)
  if (!telegram.token) {
    throw createError({
      statusCode: 503,
      statusMessage:
        'Telegram is not configured — set NUXT_TELEGRAM_BOT_TOKEN on the server',
      data: { code: 'telegram_not_configured' },
    })
  }
  const allRecipients = await loadTelegramRecipients(event, serverToken, telegram)
  const recipients = allRecipients.filter((recipient) => recipient.reportEligible)
  if (dry) {
    const report = await buildPastorReport(event, serverToken, kind, now)
    return {
      data: {
        dry: true,
        kind,
        text: renderPastorReport(report),
        birthdays: report.birthdays.length,
        anniversaries: report.anniversaries.length,
        destinations: recipients.length,
        recipients: recipients.map((r) => ({ scope: r.scopeLabel, source: r.source })),
      },
    }
  }
  if (recipients.length === 0) {
    throw createError({
      statusCode: 503,
      statusMessage:
        'Telegram is not configured — add a chat id to a pastor profile (or set NUXT_TELEGRAM_PASTOR_CHAT_IDS)',
      data: { code: 'telegram_not_configured' },
    })
  }
  const results: Array<{ label: string; ok: boolean; error?: string }> = []
  for (const recipient of recipients) {
    const report = await buildPastorReport(event, serverToken, kind, now, {
      branchIds: recipient.branchIds,
      label: recipient.scopeLabel,
      youthOnly: recipient.youthOnly,
    })
    const sent = await sendTelegramText(
      { ...telegram, pastorChatIds: [recipient.chatId], chatId: '' },
      renderPastorReport(report),
      fetch,
      { parse_mode: 'HTML' },
    )
    const result = sent[0]
    results.push({
      label: recipient.scopeLabel,
      ok: result?.ok === true,
      error: result?.error,
    })
  }
  const sent = results.filter((r) => r.ok).length
  if (sent === 0) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Telegram rejected every delivery',
      data: {
        code: 'telegram_send_failed',
        failures: results.map((r) => ({
          scope: r.label,
          error: r.error ?? 'unknown',
        })),
      },
    })
  }
  return {
    data: {
      kind,
      sent,
      failed: results.length - sent,
      recipients: results.length,
      failures: results.filter((r) => !r.ok),
    },
  }
})
