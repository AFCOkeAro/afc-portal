import { parseDriveFolderId } from '@afc/shared'
import {
  driveLinkForFolder,
  resolveDriveAudiences,
  signDriveAccess,
  verifyDriveAccess,
} from '../../utils/drive-access'
import { fetchEventDriveLink, resolveEventDriveAccess } from '../../utils/event-drive'
import { listDriveFolder } from '../../utils/google-drive'
import { getPortalScope, requireCan } from '../../utils/portal'

/** GET /api/drive/browse?folder_id=... — list a Google Drive folder for portal viewing. */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const folderId = parseDriveFolderId(String(query.folder_id ?? ''))
  if (!folderId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid Google Drive folder id is required',
      data: { code: 'invalid_drive_folder' },
    })
  }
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

  const queryEventId =
    typeof query.event === 'string' && query.event.trim() !== '' ? query.event.trim() : ''
  const queryLinkId =
    typeof query.link === 'string' && query.link.trim() !== '' ? query.link.trim() : ''
  const tokenEventId =
    tokenPayload?.source === 'event' && tokenPayload.event_id
      ? String(tokenPayload.event_id)
      : ''

  // Event Drive folders use the same folder browser/file proxy, but access is
  // governed by the event's staff scope or a collaborator `drive` area.
  if (tokenEventId || queryEventId || queryLinkId) {
    const eventId = tokenEventId || queryEventId
    const linkId =
      tokenEventId && tokenPayload ? String(tokenPayload.link_id ?? '') : queryLinkId
    if (!eventId || !linkId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'An event and Event Drive link are required',
        data: { code: 'invalid_drive_folder' },
      })
    }
    const driveAccess = await resolveEventDriveAccess(event, eventId)
    const link = await fetchEventDriveLink(event, linkId)
    if (!link || link.event !== eventId || (!link.active && !driveAccess.can_manage)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You do not have access to that Event Drive folder',
        data: { code: 'drive_access_denied' },
      })
    }
    if (tokenPayload) {
      if (
        tokenPayload.source !== 'event' ||
        String(tokenPayload.event_id ?? '') !== eventId ||
        String(tokenPayload.link_id ?? '') !== link.id ||
        tokenPayload.folder_id !== folderId
      ) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That Event Drive folder link is no longer valid',
          data: { code: 'drive_access_denied' },
        })
      }
    } else if (link.folder_id !== folderId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You do not have access to that Event Drive folder',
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
            source: 'event',
            event_id: eventId,
          }),
        }
      }
      const access = signDriveAccess(event, {
        link_id: link.id,
        file_id: entry.id,
        source: 'event',
        event_id: eventId,
      })
      const suffix = `&access=${encodeURIComponent(access)}`
      return {
        ...entry,
        view_url: entry.view_url ? `${entry.view_url}${suffix}` : null,
        download_url: entry.download_url ? `${entry.download_url}${suffix}` : null,
      }
    })
    return {
      data: {
        ...result,
        entries,
        link_id: link.id,
        event_id: eventId,
      },
    }
  }

  // Library documents path (module-level drive_library_links).
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'read')
  const audiences = await resolveDriveAudiences(event, scope)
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
