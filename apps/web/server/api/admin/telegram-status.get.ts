import { getPortalScope } from '../../utils/portal'
import {
  telegramConfigured,
  telegramConfigFromRuntime,
  telegramDestinations,
} from '../../utils/telegram'
import { loadTelegramRecipients } from '../../utils/telegram-recipients'

/**
 * GET /api/admin/telegram-status — is the Telegram pastor-report transport
 * configured, and to how many chats would it send? Area/super admins only
 * (the same gate as the rest of area-wide admin reads). The token itself
 * is never returned; chat ids are personal delivery keys, so only counts
 * and a last-4 hint cross this route.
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
  const config = useRuntimeConfig(event)
  const cfg = telegramConfigFromRuntime(config)
  const serverToken = String(config.directusServerToken ?? '')
  let profileRecipients: number
  try {
    const recipients = await loadTelegramRecipients(event, serverToken, cfg)
    profileRecipients = recipients.filter((r) => r.source === 'profile').length
  } catch {
    profileRecipients = 0
  }
  const destinations = telegramDestinations(cfg)
  return {
    data: {
      configured: telegramConfigured(cfg, profileRecipients),
      tokenSet: cfg.token.length > 0,
      pastorCount: cfg.pastorChatIds.length,
      profileCount: profileRecipients,
      hasOpsChat: cfg.chatId.length > 0,
      destinationCount: Math.max(destinations.length, profileRecipients),
      destinationHint:
        destinations.length > 0
          ? `…${(destinations[destinations.length - 1] ?? '').slice(-4)}`
          : null,
    },
  }
})
