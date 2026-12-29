import { deletePhotoAttachment } from '../../utils/photo-attachments'
import { getPortalScope } from '../../utils/portal'

/** DELETE /api/photos/:id — remove a photo attachment and its S3 file. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A photo id is required' })
  }
  return { data: await deletePhotoAttachment(event, scope, id) }
})
