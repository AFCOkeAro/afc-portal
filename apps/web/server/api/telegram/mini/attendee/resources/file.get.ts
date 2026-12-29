import { getQuery } from 'h3'
import { directusBaseUrl, directusFetch } from '../../../../../utils/directus'
import { telegramBotServerToken } from '../../../../../utils/telegram-bot'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../../utils/telegram-mini-access'
import { findAttendeeEventAccess } from '../../../../../utils/event-attendee'
import { verifyAttendeeDownload } from '../../../../../utils/telegram-attendee-download'

/**
 * GET /api/telegram/mini/attendee/resources/file?token=<signed>
 * (or ?event=<id>&file=<uuid> with Telegram initData headers).
 * Proxy an approved public resource file for a registered Telegram attendee.
 * The token path exists because Telegram's in-app browser cannot use blob
 * downloads or custom headers on a browser download link.
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const serverToken = await telegramBotServerToken(event)
  let eventId: string
  let file: string
  let claimFilename: string | null = null
  const downloadToken = typeof query.token === 'string' ? query.token.trim() : ''
  if (downloadToken) {
    const claim = verifyAttendeeDownload(event, downloadToken)
    if (!claim || claim.kind !== 'resource' || !claim.fileId || !claim.personId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That download link is invalid or has expired',
        data: { code: 'invalid_download_token' },
      })
    }
    eventId = claim.eventId
    file = claim.fileId
    claimFilename = claim.filename ?? null
    const context = await findAttendeeEventAccess(
      event,
      serverToken,
      claim.personId,
      eventId,
    )
    if (!context) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Resources are only available for events you are registered for',
        data: { code: 'attendee_forbidden' },
      })
    }
  } else {
    const { chatId } = verifyTelegramMiniRequest(event)
    const access = await resolveTelegramMiniAccess(event, chatId)
    if (!access || !access.personId) {
      throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
    }
    eventId = typeof query.event === 'string' ? query.event.trim() : ''
    file = typeof query.file === 'string' ? query.file.trim() : ''
    if (!/^[0-9a-f-]{36}$/i.test(eventId) || !file) {
      throw createError({
        statusCode: 400,
        statusMessage: 'An event and file id are required',
        data: { code: 'validation_error' },
      })
    }
    const context = await findAttendeeEventAccess(
      event,
      serverToken,
      access.personId,
      eventId,
    )
    if (!context) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Resources are only available for events you are registered for',
        data: { code: 'attendee_forbidden' },
      })
    }
  }
  const rows = await directusFetch<{
    data: Array<{ id: string; title?: string | null }>
  }>(event, '/items/event_resources', {
    accessToken: serverToken,
    query: {
      filter: {
        event: { _eq: eventId },
        file_id: { _eq: file },
        status: { _eq: 'approved' },
        visibility: { _eq: 'public' },
      },
      fields: 'id,title',
      limit: 1,
    },
  })
    .then((res) => res.data ?? [])
    .catch(() => [])
  if (rows.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That file was not found for this event',
      data: { code: 'not_found' },
    })
  }
  const meta = await fetch(
    `${directusBaseUrl(event)}/files/${encodeURIComponent(file)}?fields=filename_download,type`,
    { headers: { Authorization: `Bearer ${serverToken}` } },
  )
    .then(async (res) => (res.ok ? await res.json() : null))
    .catch(() => null)
  const upstream = await fetch(
    `${directusBaseUrl(event)}/assets/${encodeURIComponent(file)}`,
    {
      headers: { Authorization: `Bearer ${serverToken}` },
    },
  ).catch(() => null)
  if (!upstream || !upstream.ok || !upstream.body) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The file store is unavailable',
      data: { code: 'resource_file_unavailable' },
    })
  }
  const rawFilename =
    (meta as { data?: { filename_download?: string } } | null)?.data?.filename_download ||
    claimFilename ||
    String(rows[0]?.title ?? 'resource')
  const filename = rawFilename.replace(/["\r\n\\]/g, '').trim() || 'resource'
  const contentType =
    upstream.headers.get('content-type') ||
    String((meta as { data?: { type?: string } } | null)?.data?.type ?? '') ||
    'application/octet-stream'
  return new Response(upstream.body, {
    headers: {
      'content-type': contentType,
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
    },
  })
})
