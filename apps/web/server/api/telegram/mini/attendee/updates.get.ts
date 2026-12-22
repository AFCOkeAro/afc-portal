import { getQuery } from 'h3'
import { directusFetch } from '../../../../utils/directus'
import { telegramBotServerToken } from '../../../../utils/telegram-bot'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import { findAttendeeEventAccess } from '../../../../utils/event-attendee'

/**
 * GET /api/telegram/mini/attendee/updates?event=<id>
 * Live announcements and the public schedule for an attendee's event.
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
      statusMessage: 'Updates are only available for events you are registered for',
      data: { code: 'attendee_forbidden' },
    })
  }
  const nowIso = new Date().toISOString()
  const [announcementRows, sessionRows] = await Promise.all([
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_announcements',
      {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { event: { _eq: eventId } },
              { is_active: { _eq: true } },
              { published_at: { _lte: nowIso } },
              {
                _or: [{ expires_at: { _null: true } }, { expires_at: { _gte: nowIso } }],
              },
            ],
          },
          fields: 'id,title,body,category,pinned,published_at,created_at',
          sort: ['-pinned', '-published_at'],
          limit: 50,
        },
      },
    )
      .then((res) => res.data ?? [])
      .catch(() => [] as Array<Record<string, unknown>>),
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/attendance_sessions',
      {
        accessToken: token,
        query: {
          filter: { event: { _eq: eventId } },
          fields: 'id,session_name,session_date,start_time,end_time,venue,public_visible',
          sort: ['session_date', 'start_time'],
          limit: 50,
        },
      },
    )
      .then((res) => res.data ?? [])
      .catch(() => [] as Array<Record<string, unknown>>),
  ])
  const announcements = announcementRows.map((row) => ({
    id: String(row.id),
    title: row.title ? String(row.title) : null,
    body: String(row.body ?? ''),
    category: String(row.category ?? 'update'),
    pinned: row.pinned === true,
    published_at: row.published_at ? String(row.published_at) : null,
    created_at: row.created_at ? String(row.created_at) : null,
  }))
  const sessions = sessionRows
    .filter((row) => row.public_visible !== false)
    .map((row) => ({
      id: String(row.id),
      name: String(row.session_name ?? 'Session'),
      date: row.session_date ? String(row.session_date).slice(0, 10) : null,
      start_time: row.start_time ? String(row.start_time).slice(0, 5) : null,
      end_time: row.end_time ? String(row.end_time).slice(0, 5) : null,
      venue: row.venue ? String(row.venue) : null,
    }))
  return {
    data: {
      event: { id: context.event.id, title: context.event.title },
      server_time: nowIso,
      announcements,
      sessions,
    },
  }
})
