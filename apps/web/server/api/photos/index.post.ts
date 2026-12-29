import {
  photoEntityAccess,
  uploadPhotoFiles,
  PHOTO_MAX_FILES,
} from '../../utils/photo-attachments'
import { getPortalScope } from '../../utils/portal'

/** POST /api/photos — multipart upload of report/event photos into S3-backed Directus files. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parts = await readMultipartFormData(event).catch(() => null)
  if (!parts) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send photos as multipart form data',
      data: { code: 'invalid_photo_upload' },
    })
  }
  const field = (name: string): string =>
    String(parts.find((part) => part.name === name)?.data?.toString('utf8') ?? '').trim()
  const entityType = field('entity_type')
  const entityId = field('entity_id')
  const caption = field('caption') || null
  const access = await photoEntityAccess(event, scope, entityType, entityId)
  if (!access.canManage) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot upload photos for this record',
      data: { code: 'forbidden' },
    })
  }
  const files = parts
    .filter(
      (part) => (part.name === 'file' || part.name === 'photos') && part.data?.length,
    )
    .map((part) => ({
      data: part.data,
      type: part.type,
      filename: part.filename,
    }))
  if (files.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose at least one photo to upload',
      data: { code: 'validation_error', fields: { photos: 'Choose photos' } },
    })
  }
  if (files.length > PHOTO_MAX_FILES) {
    throw createError({
      statusCode: 400,
      statusMessage: `Upload at most ${PHOTO_MAX_FILES} photos at once`,
      data: { code: 'too_many_photos' },
    })
  }
  const created = await uploadPhotoFiles(event, files, {
    entityType: access.entityType,
    entityId: access.entityId,
    uploadedBy: scope.session.user.id,
    caption,
  })
  return { data: created }
})
