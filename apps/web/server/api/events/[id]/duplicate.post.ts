import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../utils/portal'

/**
 * POST /api/events/:id/duplicate — copy a programme into a new draft.
 *
 * Copies the event's settings (including the flyer template and the public
 * section marks) and its schedule sessions + programme items. It deliberately
 * does NOT copy registrations, expenses, budgets, resources, speakers or
 * check-in history: those are records of the old event, not templates.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  requireCan(scope, 'events', 'create')

  try {
    await findScopedItem(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }

  const accessToken = await directusAdminToken(event)
  let source: Record<string, unknown>
  try {
    const response = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/events/${id}`,
      { accessToken, query: { fields: '*' } },
    )
    source = response.data
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }

  const omitted = new Set([
    'id',
    'slug',
    'status',
    'registration_open',
    'created_at',
    'updated_at',
    'created_by',
    'series_id',
    'is_series',
    'recurrence',
    'recurrence_until',
    'attendance_session',
  ])
  const payload: Record<string, unknown> = Object.fromEntries(
    Object.entries(source).filter(([key]) => !omitted.has(key)),
  )
  payload.title = `Copy of ${String(source.title ?? 'event')}`.slice(0, 200)
  payload.status = 'draft'
  payload.registration_open = false
  payload.registration_mode = source.registration_mode === 'none' ? 'none' : 'list'
  payload.feedback_enabled = source.feedback_enabled === true
  payload.created_by = scope.session.user.id

  let created: Record<string, unknown>
  try {
    const response = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/events',
      { method: 'POST', accessToken, body: payload },
    )
    created = response.data
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }

  const newId = String(created.id)
  let sessionsCopied = 0
  let sessionsError: string | null = null
  try {
    const sessions = await directusFetch<{
      data: Array<Record<string, unknown>>
    }>(event, '/items/attendance_sessions', {
      accessToken,
      query: {
        filter: { event: { _eq: id } },
        fields:
          'id,session_date,session_type,session_name,start_time,end_time,venue,public_visible,requires_checkout,summary',
        sort: 'session_date,start_time,session_name',
        limit: -1,
      },
    })
    for (const session of sessions.data) {
      const newSession = await directusFetch<{ data: { id: string } }>(
        event,
        '/items/attendance_sessions',
        {
          method: 'POST',
          accessToken,
          body: {
            event: newId,
            branch: source.branch ?? null,
            session_date: session.session_date,
            session_type: session.session_type,
            session_name: session.session_name,
            start_time: session.start_time,
            end_time: session.end_time,
            venue: session.venue,
            // Speaker bookings belong to the old event; leave them out.
            speaker: null,
            public_visible: session.public_visible !== false,
            requires_checkout: session.requires_checkout === true,
            summary: session.summary ?? null,
            headcount_men: 0,
            headcount_women: 0,
            headcount_children: 0,
            recorded_by: scope.session.user.id,
            recorded_at: new Date().toISOString(),
          },
        },
      )
      sessionsCopied += 1
      const activities = await directusFetch<{
        data: Array<Record<string, unknown>>
      }>(event, '/items/session_activities', {
        accessToken,
        query: {
          filter: { session: { _eq: session.id } },
          fields: 'activity_type,title,position,duration_minutes,notes',
          sort: 'position',
          limit: -1,
        },
      })
      for (const item of activities.data) {
        await directusFetch(event, '/items/session_activities', {
          method: 'POST',
          accessToken,
          body: {
            session: newSession.data.id,
            activity_type: item.activity_type,
            title: item.title,
            position: item.position,
            duration_minutes: item.duration_minutes,
            notes: item.notes,
            speaker: null,
          },
        })
      }
    }
  } catch (error) {
    sessionsError = (error as { message?: string })?.message ?? 'Schedule copy failed'
  }

  return {
    data: { ...created, id: newId },
    meta: { sessions_copied: sessionsCopied, sessions_error: sessionsError },
  }
})
