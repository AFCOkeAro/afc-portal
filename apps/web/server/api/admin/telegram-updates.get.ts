import { directusFetch } from '../../utils/directus'
import { getPortalScope } from '../../utils/portal'
import { telegramConfigFromRuntime } from '../../utils/telegram'
import { telegramBotServerToken } from '../../utils/telegram-bot'

interface TelegramUpdate {
  message?: {
    chat?: {
      id?: number | string
      type?: string
      title?: string
      username?: string
      first_name?: string
      last_name?: string
    }
  }
}

/**
 * GET /api/admin/telegram-updates — recent chats that have messaged the bot.
 * Used by the Hardening status page to help an admin copy a pastor's chat id
 * into their person profile. Returns chat ids + display names only, never
 * message text or tokens. Area/super admins only.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!scope.isArea) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Telegram settings are for area administrators',
      data: { code: 'forbidden' },
    })
  }
  const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
  // Prefer the webhook chat register (migration 0222). Fall back to
  // getUpdates only when the register is unavailable or empty.
  try {
    const token = await telegramBotServerToken(event)
    if (token) {
      const rows = await directusFetch<{
        data: Array<{
          chat_id: string
          label: string | null
          username: string | null
          last_command: string | null
          updated_at: string | null
        }>
      }>(event, '/items/telegram_bot_chats', {
        accessToken: token,
        query: {
          fields: 'chat_id,label,username,last_command,updated_at',
          sort: '-updated_at',
          limit: 50,
        },
      })
      if ((rows.data ?? []).length > 0) {
        return {
          data: (rows.data ?? []).map((row) => ({
            chatId: String(row.chat_id),
            label: row.label ?? 'Telegram chat',
            username: row.username,
            type: 'private',
            lastCommand: row.last_command,
            updatedAt: row.updated_at,
          })),
        }
      }
    }
  } catch {
    // fall through to Telegram getUpdates
  }
  if (!cfg.token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Telegram bot token is not configured',
      data: { code: 'telegram_not_configured' },
    })
  }
  let body: { ok?: boolean; result?: TelegramUpdate[]; description?: string }
  try {
    const res = await fetch(`https://api.telegram.org/bot${cfg.token}/getUpdates`)
    body = (await res.json()) as typeof body
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: 'Could not reach Telegram',
      data: { code: 'telegram_unreachable' },
    })
  }
  if (!body?.ok) {
    throw createError({
      statusCode: 502,
      statusMessage: `Telegram refused the request${body?.description ? `: ${body.description}` : ''}`,
      data: { code: 'telegram_error' },
    })
  }
  const chats = new Map<
    string,
    { chatId: string; label: string; username: string | null; type: string }
  >()
  for (const update of body.result ?? []) {
    const chat = update.message?.chat
    if (!chat?.id) continue
    const chatId = String(chat.id)
    if (chats.has(chatId)) continue
    const name =
      chat.title ||
      [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim() ||
      chat.username ||
      'Telegram chat'
    chats.set(chatId, {
      chatId,
      label: name,
      username: chat.username ?? null,
      type: chat.type ?? 'private',
    })
  }
  return { data: [...chats.values()] }
})
