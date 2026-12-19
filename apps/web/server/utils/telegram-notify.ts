import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { telegramConfigFromRuntime } from './telegram'
import { loadTelegramRecipients } from './telegram-recipients'
import {
  sendTelegramChatMessage,
  telegramBotServerToken,
  telegramSiteUrl,
} from './telegram-bot'

/**
 * Immediate Telegram notifications (Dec 2026): new task assignments and
 * request/approval steps go to the concerned profiles' chat ids. Best-effort
 * by design — a Telegram failure must never block or roll back the write.
 */

async function sendToChatIds(
  event: H3Event,
  chatIds: Iterable<string>,
  text: string,
): Promise<number> {
  const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
  if (!cfg.token) return 0
  const unique = [...new Set([...chatIds].filter((id) => /^-?\d{6,20}$/.test(id)))]
  if (unique.length === 0) return 0
  const results = await Promise.allSettled(
    unique.map((chatId) => sendTelegramChatMessage(cfg.token, chatId, text)),
  )
  return results.filter((result) => result.status === 'fulfilled' && result.value.ok)
    .length
}

export async function notifyTelegramPeople(
  event: H3Event,
  personIds: Array<string | null | undefined>,
  text: string,
): Promise<number> {
  const ids = [...new Set(personIds.filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) return 0
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const chatIds = new Set<string>()
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const res = await directusFetch<{
        data: Array<{ telegram_chat_id: string | null }>
      }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk }, telegram_chat_id: { _nnull: true } },
          fields: 'telegram_chat_id',
          limit: 100,
        },
      })
      for (const row of res.data ?? []) {
        if (row.telegram_chat_id) chatIds.add(String(row.telegram_chat_id).trim())
      }
    }
    return await sendToChatIds(event, chatIds, text)
  } catch {
    return 0
  }
}

export async function notifyTelegramUser(
  event: H3Event,
  userId: string | null | undefined,
  text: string,
): Promise<number> {
  if (!userId) return 0
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const res = await directusFetch<{
      data: { person?: string | null; member_person?: string | null } | null
    }>(event, `/users/${userId}`, {
      accessToken: token,
      query: { fields: 'person,member_person' },
    })
    return notifyTelegramPeople(
      event,
      [res.data?.person ?? null, res.data?.member_person ?? null],
      text,
    )
  } catch {
    return 0
  }
}

export async function notifyTelegramPersonOrUser(
  event: H3Event,
  input: { personId?: string | null; userId?: string | null },
  text: string,
): Promise<number> {
  if (input.personId) {
    const sent = await notifyTelegramPeople(event, [input.personId], text)
    if (sent > 0) return sent
  }
  if (input.userId) return notifyTelegramUser(event, input.userId, text)
  return 0
}

/** Notify every Telegram-linked profile whose scope covers the branches,
 * plus any explicitly named people (assignee, officer, etc.). */
export async function notifyTelegramScope(
  event: H3Event,
  input: {
    branchIds?: Array<string | null | undefined>
    extraPersonIds?: Array<string | null | undefined>
    text: string
  },
): Promise<number> {
  const branchIds = [
    ...new Set(
      (input.branchIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      ),
    ),
  ]
  const chatIds = new Set<string>()
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
    if (!cfg.token) return 0
    const recipients = await loadTelegramRecipients(event, token, cfg)
    for (const recipient of recipients) {
      if (recipient.source !== 'profile') continue
      if (
        recipient.branchIds === null ||
        branchIds.length === 0 ||
        recipient.branchIds.some((id) => branchIds.includes(id))
      ) {
        chatIds.add(recipient.chatId)
      }
    }
    const extraIds = [
      ...new Set(
        (input.extraPersonIds ?? []).filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        ),
      ),
    ]
    if (extraIds.length > 0) {
      for (let i = 0; i < extraIds.length; i += 100) {
        const chunk = extraIds.slice(i, i + 100)
        const res = await directusFetch<{
          data: Array<{ telegram_chat_id: string | null }>
        }>(event, '/items/people', {
          accessToken: token,
          query: {
            filter: { id: { _in: chunk }, telegram_chat_id: { _nnull: true } },
            fields: 'telegram_chat_id',
            limit: 100,
          },
        })
        for (const row of res.data ?? []) {
          if (row.telegram_chat_id) chatIds.add(String(row.telegram_chat_id).trim())
        }
      }
    }
  } catch {
    return 0
  }
  return sendToChatIds(event, chatIds, input.text)
}

export function telegramPortalLink(event: H3Event, path: string): string {
  const base = telegramSiteUrl(event)
  return base ? `${base}${path.startsWith('/') ? path : `/${path}`}` : path
}
