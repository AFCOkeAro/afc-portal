import { createError } from 'h3'
import {
  countItems,
  deleteItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../utils/portal'

interface EventRow {
  id: string
  title: string
  is_series?: boolean | null
}

interface SessionRow {
  id: string
  summary: string | null
  headcount_total: number | null
}

/**
 * DELETE /api/events/:id — remove an event and the rows that only exist
 * because of it.
 *
 * Deletion is deliberately narrower than "delete the row". An event that has
 * people, money or recorded ministry attached is a record the church must
 * keep: registrations, expenses, feedback, testimonies, blessings, check-ins,
 * session summaries or series occurrences all stop the delete with a named
 * 409 listing what is attached. The operator cancels the event instead.
 *
 * A clean event (draft or cancelled, no history) loses its schedule sessions
 * and budget lines with it, because both are planning artefacts owned by the
 * event. Everything else the schema cascades (resources, speakers,
 * collaborators, rooms, devices, referrals, flyer generations).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'delete')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }

  const row = await findScopedItem<EventRow>(event, scope, 'events', id, {
    fields: ['id', 'title', 'is_series'],
    scope: eventScopeFilter(scope),
  })

  const [registrations, expenses, feedback, testimonies, blessings, children] =
    await Promise.all([
      countItems(event, scope, 'event_registrations', { event: { _eq: id } }),
      countItems(event, scope, 'event_expenses', { event: { _eq: id } }),
      countItems(event, scope, 'event_feedback', { event: { _eq: id } }),
      countItems(event, scope, 'event_testimonies', { event: { _eq: id } }),
      countItems(event, scope, 'blessings', { event: { _eq: id } }),
      countItems(event, scope, 'events', { series_id: { _eq: id } }),
    ])

  const sessions = await listItems<SessionRow>(event, scope, 'attendance_sessions', {
    filter: { event: { _eq: id } },
    fields: ['id', 'summary', 'headcount_total'],
    limit: -1,
  })
  const sessionIds = sessions.data.map((session) => session.id)
  const [checkins, counts] = sessionIds.length
    ? await Promise.all([
        countItems(event, scope, 'attendance_records', {
          session: { _in: sessionIds },
        }),
        countItems(event, scope, 'attendance_counts', {
          session: { _in: sessionIds },
        }),
      ])
    : [0, 0]
  const summaries = sessions.data.filter(
    (session) => String(session.summary ?? '').trim() !== '',
  ).length
  const headcounts = sessions.data.filter(
    (session) => Number(session.headcount_total ?? 0) > 0,
  ).length

  const blockers: Record<string, number> = {
    registrations,
    expenses,
    feedback,
    testimonies,
    blessings,
    series_occurrences: children,
    check_ins: checkins,
    attendance_counts: counts,
    session_summaries: summaries,
    session_headcounts: headcounts,
  }
  const attached = Object.fromEntries(
    Object.entries(blockers).filter(([, count]) => count > 0),
  )
  if (Object.keys(attached).length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'This event has records attached. Cancel or archive it instead of deleting it.',
      data: { code: 'event_has_history', blockers: attached, title: row.title },
    })
  }

  // Budgets are RESTRICT on the event FK and every event gets seeded default
  // lines, so they are removed explicitly. Sessions are emptied above (the
  // guards prove they carry no history) and cascade their activity rows.
  const budgets = await listItems<{ id: string }>(event, scope, 'event_budgets', {
    filter: { event: { _eq: id } },
    fields: ['id'],
    limit: -1,
  })
  for (const budget of budgets.data) {
    await deleteItem(event, scope, 'event_budgets', budget.id)
  }
  for (const session of sessions.data) {
    await deleteItem(event, scope, 'attendance_sessions', session.id)
  }

  await deleteItem(event, scope, 'events', id)
  return { data: { id, title: row.title } }
})
