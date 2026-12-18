/* eslint-disable @typescript-eslint/no-explicit-any */
import { directusBaseUrl } from '../../../utils/directus'
import {
  getPhotoAttachment,
  photoEntityAccess,
  photoToken,
} from '../../../utils/photo-attachments'
import { getPortalScope } from '../../../utils/portal'

/** GET /api/photos/:id/file — stream one attached photo (inline or ?download=1). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const photo = await getPhotoAttachment(event, id)
  if (!photo) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That photo was not found',
      data: { code: 'not_found' },
    })
  }
  await photoEntityAccess(event, scope, photo.entity_type, photo.entity_id)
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
  const download = String(getQuery(event).download ?? '') === '1'
  setResponseHeaders(event, {
    'content-type': mime,
    'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    'cache-control': 'private, max-age=3600',
  })
  return Buffer.from(bytes)
})
