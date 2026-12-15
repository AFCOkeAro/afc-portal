import { getPortalScope } from '../../utils/portal'
import {
  telegramConfigured,
  telegramConfigFromRuntime,
  telegramDestinations,
} from '../../utils/telegram'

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
  const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
  const destinations = telegramDestinations(cfg)
  return {
    data: {
      configured: telegramConfigured(cfg),
      tokenSet: cfg.token.length > 0,
      pastorCount: cfg.pastorChatIds.length,
      hasOpsChat: cfg.chatId.length > 0,
      destinationCount: destinations.length,
      destinationHint:
        destinations.length > 0
          ? `…${(destinations[destinations.length - 1] ?? '').slice(-4)}`
          : null,
    },
  }
})
