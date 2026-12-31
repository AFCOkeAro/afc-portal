import { outreachWeekStartKey } from '@afc/shared'
import { telegramBotServerToken } from '../../../utils/telegram-bot'
import { hasUsableCoordinates } from '../../../utils/location-coordinates'
import { loadOutreachLocationsList } from '../../../utils/outreach-weekly-report'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

/** GET /api/telegram/mini/avs-weekly-report — outreach schools for the Telegram form. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access)
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  const token = await telegramBotServerToken(event)
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The outreach register is not configured',
    })
  }
  const branchIds = access.allBranches ? null : access.scope.branchIds
  const filter = branchIds
    ? {
        _and: [
          { status: { _eq: 'active' } },
          { _or: [{ branch: { _in: branchIds } }, { branch: { _null: true } }] },
        ],
      }
    : { status: { _eq: 'active' } }
  const rows = await loadOutreachLocationsList(
    event,
    token,
    filter,
    'id,name,branch,geo_lat,geo_lng',
  )
  return {
    data: {
      locations: rows.map((row) => ({
        id: String(row.id),
        name: String(row.name ?? 'School'),
        branch: row.branch ? String(row.branch) : null,
        branch_name: row.branch_name ? String(row.branch_name) : 'Area-wide',
        has_coordinates: hasUsableCoordinates(row.geo_lat, row.geo_lng),
      })),
      default_week: outreachWeekStartKey(new Date()),
      secretary_name: access.recipient.name,
    },
  }
})
