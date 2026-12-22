import { getQuery } from 'h3'
import { directusFetch } from '../../../../utils/directus'
import { telegramBotServerToken } from '../../../../utils/telegram-bot'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import { findAttendeeEventAccess } from '../../../../utils/event-attendee'

/**
 * GET /api/telegram/mini/attendee/resources?event=<id>
 * Approved public resources for an event the linked chat is registered for.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store, max-age=0')
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.personId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This chat is not linked to a church person record',
      data: { code: 'attendee_forbidden' },
    })
  }
  const token = await telegramBotServerToken(event)
  const query = getQuery(event)
  const eventId = typeof query.event === 'string' ? query.event.trim() : ''
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose an event',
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
  const rows = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_resources',
    {
      accessToken: token,
      query: {
        filter: {
          event: { _eq: eventId },
          status: { _eq: 'approved' },
          visibility: { _eq: 'public' },
        },
        fields: 'id,title,source_type,kind,url,file_id,session_id,created_at',
        sort: 'created_at',
        limit: 100,
      },
    },
  )
    .then((res) => res.data ?? [])
    .catch(() => null)
  if (rows === null) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The resource library is temporarily unavailable',
      data: { code: 'resources_unavailable' },
    })
  }
  const sessionIds = [
    ...new Set(
      rows.map((row) => row.session_id).filter((v): v is string => typeof v === 'string'),
    ),
  ]
  const sessionNames = new Map<string, string>()
  if (sessionIds.length > 0) {
    const sessions = await directusFetch<{
      data: Array<{ id: string; session_name?: string | null }>
    }>(event, '/items/attendance_sessions', {
      accessToken: token,
      query: {
        filter: { id: { _in: sessionIds } },
        fields: 'id,session_name',
        limit: 100,
      },
    }).catch(() => ({ data: [] as Array<{ id: string; session_name?: string | null }> }))
    for (const row of sessions.data ?? []) {
      sessionNames.set(String(row.id), String(row.session_name ?? 'Session'))
    }
  }
  return {
    data: {
      event: {
        id: context.event.id,
        title: context.event.title,
      },
      resources: rows.map((row) => ({
        id: String(row.id),
        title: String(row.title ?? 'Resource'),
        source_type: String(row.source_type ?? 'link'),
        kind: String(row.kind ?? 'other'),
        url:
          String(row.source_type ?? 'link') === 'link' && row.url
            ? String(row.url)
            : null,
        file_id:
          String(row.source_type ?? 'link') === 'upload' && row.file_id
            ? String(row.file_id)
            : null,
        session_id: typeof row.session_id === 'string' ? row.session_id : null,
        session_name:
          typeof row.session_id === 'string' && row.session_id
            ? (sessionNames.get(row.session_id) ?? 'Session')
            : null,
      })),
    },
  }
})
