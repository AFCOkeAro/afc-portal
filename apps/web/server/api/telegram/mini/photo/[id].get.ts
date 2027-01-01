/* eslint-disable @typescript-eslint/no-explicit-any */
import { directusBaseUrl } from '../../../../utils/directus'
import { photoToken } from '../../../../utils/photo-attachments'
import {
  loadPhotoForMini,
  requireMiniPhotoAccess,
} from '../../../../utils/telegram-mini-reports'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

/** GET /api/telegram/mini/photo/:id — stream report photos inside Telegram. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  const photo = await loadPhotoForMini(event, id)
  await requireMiniPhotoAccess(event, access, photo)
  const token = await photoToken(event)
  const headers = { Authorization: `Bearer ${token}` }
  const meta = await ($fetch as any)(`${directusBaseUrl(event)}/files/${photo.file_id}`, {
    query: { fields: 'id,type,filename_download' },
    headers,
  }).catch(() => null)
  if (!meta?.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That photo file was not found',
      data: { code: 'not_found' },
    })
  }
  const mime = String(meta.data.type ?? photo.mime_type ?? 'application/octet-stream')
  const name = String(meta.data.filename_download ?? photo.filename ?? 'photo')
  const bytes = await ($fetch as any)(
    `${directusBaseUrl(event)}/assets/${photo.file_id}`,
    { headers, responseType: 'arrayBuffer' },
  ).catch(() => null)
  if (!bytes) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The photo storage is temporarily unavailable',
      data: { code: 'photo_store_unavailable' },
    })
  }
  setResponseHeaders(event, {
    'content-type': mime,
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
    'cache-control': 'private, max-age=300',
  })
  return Buffer.from(bytes)
})
