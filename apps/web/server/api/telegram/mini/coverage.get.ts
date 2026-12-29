import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'
import { buildYouthOfficerCoverage } from '../../../utils/youth-coverage'

/** GET /api/telegram/mini/coverage — scoped youth officer coverage summary. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canViewCoverage) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot view program coverage',
      data: { code: 'forbidden' },
    })
  }
  return await buildYouthOfficerCoverage(event, access.scope)
})
