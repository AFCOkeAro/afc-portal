import { getPortalScope } from '../../utils/portal'
import {
  sendTelegramText,
  telegramConfigured,
  telegramConfigFromRuntime,
} from '../../utils/telegram'

/**
 * POST /api/admin/telegram-test — send a one-line test message to every
 * configured Telegram destination (pastor chats + ops chat). Area/super
 * admins only. Fail-closed: unconfigured transport answers a named 503.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!scope.isArea) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Telegram tests are for area administrators',
      data: { code: 'forbidden' },
    })
  }
  const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
  if (!telegramConfigured(cfg)) {
    throw createError({
      statusCode: 503,
      statusMessage:
        'Telegram is not configured — set NUXT_TELEGRAM_BOT_TOKEN and NUXT_TELEGRAM_PASTOR_CHAT_IDS',
      data: { code: 'telegram_not_configured' },
    })
  }
  const results = await sendTelegramText(
    cfg,
    '✅ AFC portal test message — Telegram pastor report delivery is working.',
  )
  const sent = results.filter((r) => r.ok).length
  return {
    data: {
      sent,
      failed: results.length - sent,
      failures: results
        .filter((r) => !r.ok)
        .map((r) => ({
          chatHint: `…${r.chatId.slice(-4)}`,
          error: r.error ?? 'unknown',
        })),
    },
  }
})
