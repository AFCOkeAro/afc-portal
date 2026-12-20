/**
 * Telegram Bot API transport (pastor report, Dec 2026).
 *
 * One bot, many chats: every pastor who messages the bot once gets a
 * personal chat id, and the report is sent per chat id — Telegram has no
 * group requirement and no per-recipient approval step. Configuration is
 * fail-closed: no token or no chat ids means `telegramConfigured()` is
 * false and callers answer a named 503 instead of pretending to send.
 *
 * Env (runtime config, never hardcoded):
 *   NUXT_TELEGRAM_BOT_TOKEN        from @BotFather
 *   NUXT_TELEGRAM_PASTOR_CHAT_IDS  comma-separated personal chat ids
 *   NUXT_TELEGRAM_CHAT_ID          optional ops/reporting chat id
 */

export interface TelegramConfig {
  token: string
  pastorChatIds: string[]
  chatId: string
}

export function parseChatIds(raw: unknown): string[] {
  return String(raw ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter((v) => /^-?\d{6,20}$/.test(v))
}

export function telegramConfigFromRuntime(config: {
  telegramBotToken?: unknown
  telegramPastorChatIds?: unknown
  telegramChatId?: unknown
}): TelegramConfig {
  return {
    token: String(config.telegramBotToken ?? '').trim(),
    pastorChatIds: parseChatIds(config.telegramPastorChatIds),
    chatId: String(config.telegramChatId ?? '').trim(),
  }
}

export function telegramConfigured(
  cfg: TelegramConfig,
  profileRecipientCount = 0,
): boolean {
  return (
    cfg.token.length > 0 &&
    (cfg.pastorChatIds.length > 0 || cfg.chatId.length > 0 || profileRecipientCount > 0)
  )
}

/** Every destination the pastor report goes to: pastors first, ops last. */
export function telegramDestinations(cfg: TelegramConfig): string[] {
  const all = [...cfg.pastorChatIds]
  if (cfg.chatId && !all.includes(cfg.chatId)) all.push(cfg.chatId)
  return all
}

export interface TelegramSendResult {
  chatId: string
  ok: boolean
  error?: string
}

/**
 * Send one text message to every destination. Per-chat fail-soft: one bad
 * chat id (bot blocked, chat deleted) never stops the others. Telegram
 * caps messages at 4096 chars — the report builder keeps well under that;
 * we still split defensively on paragraph boundaries.
 */
export async function sendTelegramText(
  cfg: TelegramConfig,
  text: string,
  fetchFn: typeof fetch = fetch,
  extra: Record<string, unknown> = {},
): Promise<TelegramSendResult[]> {
  const destinations = telegramDestinations(cfg)
  const results: TelegramSendResult[] = []
  if (!cfg.token || destinations.length === 0) return results
  const chunks = splitForTelegram(text)
  for (const chatId of destinations) {
    try {
      for (const chunk of chunks) {
        const res = await fetchFn(
          `https://api.telegram.org/bot${cfg.token}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: chunk, ...extra }),
          },
        )
        if (!res.ok) {
          const body = await res.text().catch(() => '')
          throw new Error(`Telegram ${res.status}: ${body.slice(0, 160)}`)
        }
      }
      results.push({ chatId, ok: true })
    } catch (cause) {
      results.push({
        chatId,
        ok: false,
        error: cause instanceof Error ? cause.message : String(cause),
      })
    }
  }
  return results
}

export function splitForTelegram(text: string, limit = 4000): string[] {
  if (text.length <= limit) return [text]
  const parts: string[] = []
  let current = ''
  for (const paragraph of text.split('\n\n')) {
    const piece = (current ? current + '\n\n' : '') + paragraph
    if (piece.length > limit && current) {
      parts.push(current)
      current = paragraph
    } else {
      current = piece
    }
  }
  if (current) parts.push(current)
  return parts
}
