import { createError, getHeader, readBody } from 'h3'
import {
  handleTelegramUpdate,
  telegramWebhookSecret,
  type TelegramBotUpdate,
} from '../../utils/telegram-bot'
import { telegramConfigFromRuntime } from '../../utils/telegram'

/**
 * POST /api/telegram/webhook — Telegram Bot API updates.
 *
 * Authenticated with Telegram's secret-token header derived from the bot
 * token + session secret (never a path secret in the URL). Replies to /start,
 * /id, /help, /report, /weekly, /events, /attendance, /tasks and /app, and
 * records the chat for profile chat-id discovery. Always returns 200 for
 * valid updates so Telegram does not retry a handled message forever.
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
  const expected = telegramWebhookSecret(cfg.token, String(config.sessionSecret ?? ''))
  const supplied = String(
    getHeader(event, 'x-telegram-bot-api-secret-token') ?? '',
  ).trim()
  if (!supplied || supplied !== expected) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Invalid Telegram webhook secret',
      data: { code: 'invalid_webhook_secret' },
    })
  }
  const update = (await readBody<TelegramBotUpdate>(event).catch(
    () => null,
  )) as TelegramBotUpdate | null
  if (update) {
    await handleTelegramUpdate(event, update).catch(() => undefined)
  }
  return { ok: true }
})
