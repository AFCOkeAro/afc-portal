import { parseDriveFolderId } from '@afc/shared'
import {
  driveLinkForFile,
  resolveDriveAudiences,
  verifyDriveAccess,
} from '../../../utils/drive-access'
import { proxyDriveFile } from '../../../utils/google-drive'
import { getPortalScope, requireCan } from '../../../utils/portal'

/** GET /api/drive/file/:id?mode=view|download&kind=&name= — proxy a Drive file. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'read')
  const rawId = String(getRouterParam(event, 'id') ?? '')
  const id = parseDriveFolderId(rawId)
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid Google Drive file id is required',
      data: { code: 'invalid_drive_file' },
    })
  }
  const query = getQuery(event)
  const accessToken = typeof query.access === 'string' ? query.access : ''
  const tokenPayload = accessToken ? verifyDriveAccess(event, accessToken) : null
  if (!tokenPayload) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Open this file from the Documents page so access can be checked',
      data: { code: 'drive_access_denied' },
    })
  }
  const audiences = await resolveDriveAudiences(event, scope)
  const link = await driveLinkForFile(event, id, tokenPayload, scope, audiences)
  if (!link) {
    throw createError({
      statusCode: 403,
      statusMessage: 'You do not have access to this Drive file',
      data: { code: 'drive_access_denied' },
    })
  }
  const mode = String(query.mode ?? 'view') === 'download' ? 'download' : 'view'
  const file = await proxyDriveFile(event, id, {
    mode,
    kind: typeof query.kind === 'string' ? query.kind : undefined,
    name: typeof query.name === 'string' ? query.name : undefined,
  })
  setResponseHeaders(event, {
    'content-type': file.mime,
    'content-disposition': `${file.inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    'cache-control': 'private, max-age=300',
  })
  return file.body
})
