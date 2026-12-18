import { parseDriveFolderId } from '@afc/shared'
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
