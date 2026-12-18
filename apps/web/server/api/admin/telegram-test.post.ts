import { getPortalScope } from '../../utils/portal'
import {
  sendTelegramText,
  telegramConfigured,
  telegramConfigFromRuntime,
} from '../../utils/telegram'
import { loadTelegramRecipients } from '../../utils/telegram-recipients'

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
  const config = useRuntimeConfig(event)
  const cfg = telegramConfigFromRuntime(config)
  const serverToken = String(config.directusServerToken ?? '')
  const recipients = await loadTelegramRecipients(event, serverToken, cfg).catch(() => [])
  if (!telegramConfigured(cfg, recipients.length)) {
    throw createError({
      statusCode: 503,
      statusMessage:
        'Telegram is not configured — set NUXT_TELEGRAM_BOT_TOKEN and add a chat id to a pastor profile or NUXT_TELEGRAM_PASTOR_CHAT_IDS',
      data: { code: 'telegram_not_configured' },
    })
  }
  const results: Array<{
    label: string
    chatHint: string
    ok: boolean
    error?: string
  }> = []
  for (const recipient of recipients) {
    const sent = await sendTelegramText(
      { ...cfg, pastorChatIds: [recipient.chatId], chatId: '' },
      `✅ AFC portal test message — ${recipient.scopeLabel} pastor report delivery is working.`,
    )
    const result = sent[0]
    results.push({
      label: `${recipient.name} · ${recipient.scopeLabel}`,
      chatHint: `…${recipient.chatId.slice(-4)}`,
      ok: result?.ok === true,
      error: result?.error,
    })
  }
  const sent = results.filter((r) => r.ok).length
  return {
    data: {
      sent,
      failed: results.length - sent,
      failures: results
        .filter((r) => !r.ok)
        .map((r) => ({
          label: r.label,
          chatHint: r.chatHint,
          error: r.error ?? 'unknown',
        })),
    },
  }
})
