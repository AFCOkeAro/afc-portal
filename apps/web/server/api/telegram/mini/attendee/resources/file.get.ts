import { getQuery } from 'h3'
import { directusBaseUrl, directusFetch } from '../../../../../utils/directus'
import { telegramBotServerToken } from '../../../../../utils/telegram-bot'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../../utils/telegram-mini-access'
import { findAttendeeEventAccess } from '../../../../../utils/event-attendee'

/**
 * GET /api/telegram/mini/attendee/resources/file?event=<id>&file=<uuid>
 * Proxy an approved public resource file for a registered Telegram attendee.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access || !access.personId) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  const token = await telegramBotServerToken(event)
  const query = getQuery(event)
  const eventId = typeof query.event === 'string' ? query.event.trim() : ''
  const file = typeof query.file === 'string' ? query.file.trim() : ''
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !file) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and file id are required',
      data: { code: 'validation_error' },
    })
  }
  const context = await findAttendeeEventAccess(event, token, access.personId, eventId)
  if (!context) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Resources are only available for events you are registered for',
      data: { code: 'attendee_forbidden' },
    })
  }
  const rows = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/event_resources',
    {
      accessToken: token,
      query: {
        filter: {
          event: { _eq: eventId },
          file_id: { _eq: file },
          status: { _eq: 'approved' },
          visibility: { _eq: 'public' },
        },
        fields: 'id',
        limit: 1,
      },
    },
  )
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
    { headers: { Authorization: `Bearer ${token}` } },
  )
    .then(async (res) => (res.ok ? await res.json() : null))
    .catch(() => null)
  const upstream = await fetch(
    `${directusBaseUrl(event)}/assets/${encodeURIComponent(file)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  ).catch(() => null)
  if (!upstream || !upstream.ok || !upstream.body) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The file store is unavailable',
      data: { code: 'resource_file_unavailable' },
    })
  }
  const filename = String(
    (meta as { data?: { filename_download?: string } } | null)?.data?.filename_download ??
      'resource',
  ).replace(/["\r\n]/g, '')
  return new Response(upstream.body, {
    headers: {
      'content-type':
        upstream.headers.get('content-type') ||
        String((meta as { data?: { type?: string } } | null)?.data?.type ?? '') ||
        'application/octet-stream',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, max-age=0',
    },
  })
})
