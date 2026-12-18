import { parseDriveFolderId } from '@afc/shared'
import {
  driveLinkForFolder,
  resolveDriveAudiences,
  signDriveAccess,
  verifyDriveAccess,
} from '../../utils/drive-access'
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
  const scopeForAudiences = scope
  const audiences = await resolveDriveAudiences(event, scopeForAudiences)
  const accessToken =
    typeof query.access === 'string'
      ? query.access
      : typeof query.token === 'string'
        ? query.token
        : ''
  const tokenPayload = accessToken ? verifyDriveAccess(event, accessToken) : null
  if (accessToken && !tokenPayload) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That Drive folder link is no longer valid',
      data: { code: 'drive_access_denied' },
    })
  }
  const link = await driveLinkForFolder(event, folderId, tokenPayload, scope, audiences)
  if (!link) {
    throw createError({
      statusCode: 403,
      statusMessage: 'You do not have access to this Drive folder',
      data: { code: 'drive_access_denied' },
    })
  }
  const result = await listDriveFolder(folderId)
  const entries = result.entries.map((entry) => {
    if (entry.is_folder) {
      return {
        ...entry,
        browse_token: signDriveAccess(event, {
          link_id: link.id,
          folder_id: entry.id,
        }),
      }
    }
    const access = signDriveAccess(event, { link_id: link.id, file_id: entry.id })
    const suffix = `&access=${encodeURIComponent(access)}`
    return {
      ...entry,
      view_url: entry.view_url ? `${entry.view_url}${suffix}` : null,
      download_url: entry.download_url ? `${entry.download_url}${suffix}` : null,
    }
  })
  return { data: { ...result, entries, link_id: link.id } }
})
