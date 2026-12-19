import { getHeader } from 'h3'
import { directusFetch } from '../../utils/directus'
import { telegramConfigFromRuntime } from '../../utils/telegram'
import {
  loadBotAttendance,
  loadBotUpcomingEvents,
  resolveTelegramBotRecipient,
  telegramBotServerToken,
  verifyTelegramInitData,
} from '../../utils/telegram-bot'

/**
 * GET /api/telegram/mini — data for the Telegram mini app.
 * Authenticated by Telegram Web App initData (HMAC-SHA256 with the bot token).
 * Resolves the chat id against people.telegram_chat_id and returns only the
 * same scoped attendance/events/reports the bot/report already expose.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const cfg = telegramConfigFromRuntime(config)
  if (!cfg.token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Telegram is not configured',
      data: { code: 'telegram_not_configured' },
    })
  }
  const initData = String(getHeader(event, 'x-telegram-init-data') ?? '')
  const verified = verifyTelegramInitData(cfg.token, initData)
  if (!verified.ok || !verified.user) {
    let keys: string[]
    try {
      keys = [...new URLSearchParams(initData).keys()]
    } catch {
      keys = []
    }
    console.warn('[telegram-mini] rejected initData', {
      error: verified.error,
      length: initData.length,
      keys,
      hasSignature: keys.includes('signature'),
      hasHash: keys.includes('hash'),
      percentEncoded: /%3D/i.test(initData) && !initData.includes('hash='),
    })
    throw createError({
      statusCode: 401,
      statusMessage: verified.error ?? 'Open this mini app from Telegram',
      data: { code: 'invalid_telegram_init_data', reason: verified.error },
    })
  }
  const token = await telegramBotServerToken(event)
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The portal store is not configured',
      data: { code: 'directus_not_configured' },
    })
  }
  const chatId = verified.user.id
  const recipient = await resolveTelegramBotRecipient(event, token, chatId)
  if (!recipient) {
    return {
      data: {
        linked: false,
        chatId,
        name: [verified.user.first_name, verified.user.last_name]
          .filter(Boolean)
          .join(' '),
        scopeLabel: null,
        attendance: null,
        events: [],
        reports: [],
      },
    }
  }
  const [attendance, events, reportsRes, branchesRes] = await Promise.all([
    loadBotAttendance(event, token, recipient.branchIds),
    loadBotUpcomingEvents(event, token, recipient.branchIds, 30, 8),
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_monthly_reports',
      {
        accessToken: token,
        query: {
          filter: recipient.branchIds
            ? { branch: { _in: recipient.branchIds } }
            : undefined,
          fields:
            'id,report_month,branch,status,youth_attendance_total,prayer_attendance_total,updated_at',
          sort: '-report_month,-updated_at',
          limit: 6,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    directusFetch<{ data: Array<{ id: string; name: string }> }>(
      event,
      '/items/branches',
      { accessToken: token, query: { fields: 'id,name', limit: -1 } },
    ).catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
  ])
  const branchNames = new Map(
    (branchesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
  )
  const reports = (reportsRes.data ?? []).map((row) => ({
    id: String(row.id),
    month: String(row.report_month ?? '').slice(0, 7),
    branchName: row.branch
      ? (branchNames.get(String(row.branch)) ?? null)
      : 'All branches',
    status: String(row.status ?? ''),
    youthAttendance: Number(row.youth_attendance_total ?? 0),
    prayerAttendance: Number(row.prayer_attendance_total ?? 0),
  }))
  return {
    data: {
      linked: true,
      chatId,
      name: recipient.name,
      scopeLabel: recipient.scopeLabel,
      attendance,
      events,
      reports,
    },
  }
})
