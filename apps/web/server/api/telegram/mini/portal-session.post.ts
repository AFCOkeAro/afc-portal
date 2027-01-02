import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'
import {
  issueTelegramPersonPortalSession,
  issueTelegramPortalSession,
} from '../../../utils/telegram-portal-session'

/**
 * POST /api/telegram/mini/portal-session
 *
 * Verifies the Telegram WebApp initData and seals a portal session cookie for
 * the linked Directus login, so the mini app can load a portal module in an
 * embedded in-Telegram view instead of sending the user to an external link.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store, max-age=0')
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  const hasPositionalAccess = Boolean(
    access.personId && (access.scope.positionalAccess?.grants.length ?? 0) > 0,
  )
  if (!access.userId && !hasPositionalAccess) {
    throw createError({
      statusCode: 403,
      statusMessage:
        'This Telegram chat is not linked to a portal login yet. Ask the church office to link your account.',
      data: { code: 'telegram_portal_login_missing' },
    })
  }
  const user = access.userId
    ? await issueTelegramPortalSession(event, { userId: access.userId })
    : await issueTelegramPersonPortalSession(event, {
        personId: String(access.personId),
        fallbackName: access.recipient.name,
      })
  return { data: { ok: true, email: user.email, name: user.name } }
})
