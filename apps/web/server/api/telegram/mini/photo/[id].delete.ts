import { removePhotoAttachment } from '../../../../utils/photo-attachments'
import {
  loadPhotoForMini,
  requireMiniPhotoAccess,
} from '../../../../utils/telegram-mini-reports'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

/** DELETE /api/telegram/mini/photo/:id — remove a photo from a report in Telegram. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A photo id is required' })
  }
  const photo = await loadPhotoForMini(event, id)
  await requireMiniPhotoAccess(event, access, photo)
  await removePhotoAttachment(event, photo)
  return { data: { id } }
})
