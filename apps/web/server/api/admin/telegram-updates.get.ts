import type { H3Event } from 'h3'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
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
function portalNameFromRow(row: {
  preferred_name?: string | null
  first_name?: string | null
  last_name?: string | null
  email?: string | null
}): string | null {
  const preferred = String(row.preferred_name ?? '').trim()
  const full =
    `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim()
  return preferred || full || String(row.email ?? '').trim() || null
}

async function resolvePortalNames(
  event: H3Event,
  chatIds: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  if (chatIds.length === 0) return names
  const token = await directusAdminToken(event).catch(() => null)
  if (!token) return names
  const [people, users] = await Promise.all([
    directusFetch<{
      data: Array<{
        preferred_name?: string | null
        first_name?: string | null
        last_name?: string | null
        telegram_chat_id?: string | null
      }>
    }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { telegram_chat_id: { _in: chatIds } },
        fields: 'preferred_name,first_name,last_name,telegram_chat_id',
        limit: -1,
      },
    }).catch(() => ({ data: [] })),
    directusFetch<{
      data: Array<{
        first_name?: string | null
        last_name?: string | null
        email?: string | null
        telegram_chat_id?: string | null
      }>
    }>(event, '/users', {
      accessToken: token,
      query: {
        filter: { telegram_chat_id: { _in: chatIds } },
        fields: 'first_name,last_name,email,telegram_chat_id',
        limit: -1,
      },
    }).catch(() => ({ data: [] })),
  ])
  for (const row of people.data ?? []) {
    const chatId = String(row.telegram_chat_id ?? '').trim()
    const name = portalNameFromRow(row)
    if (chatId && name && !names.has(chatId)) names.set(chatId, name)
  }
  for (const row of users.data ?? []) {
    const chatId = String(row.telegram_chat_id ?? '').trim()
    const name = portalNameFromRow(row)
    if (chatId && name && !names.has(chatId)) names.set(chatId, name)
  }
  return names
}

function chatListLabel(portalName: string | null, telegramName: string): string {
  return portalName ? `${portalName} (${telegramName})` : telegramName
}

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
        const chatIds = (rows.data ?? []).map((row) => String(row.chat_id))
        const portalNames = await resolvePortalNames(event, chatIds)
        return {
          data: (rows.data ?? []).map((row) => {
            const chatId = String(row.chat_id)
            const telegramName = row.label ?? 'Telegram chat'
            const portalName = portalNames.get(chatId) ?? null
            return {
              chatId,
              label: chatListLabel(portalName, telegramName),
              portalName,
              telegramName,
              username: row.username,
              type: 'private',
              lastCommand: row.last_command,
              updatedAt: row.updated_at,
            }
          }),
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
    {
      chatId: string
      label: string
      portalName: string | null
      telegramName: string
      username: string | null
      type: string
    }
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
      portalName: null,
      telegramName: name,
      username: chat.username ?? null,
      type: chat.type ?? 'private',
    })
  }
  const portalNames = await resolvePortalNames(event, [...chats.keys()])
  return {
    data: [...chats.values()].map((row) => {
      const portalName = portalNames.get(row.chatId) ?? null
      return {
        ...row,
        portalName,
        label: chatListLabel(portalName, row.telegramName),
      }
    }),
  }
})
