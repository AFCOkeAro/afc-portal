import { parseDriveFolderId } from '@afc/shared'
import { listDriveFolder } from '../../utils/google-drive'
import { getPortalScope, requireCan } from '../../utils/portal'

/** GET /api/drive/browse?folder_id=... — list a Google Drive folder for portal viewing. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'read')
  const query = getQuery(event)
  const folderId = parseDriveFolderId(String(query.folder_id ?? ''))
  if (!folderId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid Google Drive folder id is required',
      data: { code: 'invalid_drive_folder' },
    })
  }
  return { data: await listDriveFolder(folderId) }
})
