import { createError, defineEventHandler, readBody } from 'h3'
import { directusFetch } from '../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../utils/portal'
import { logSessionAttendanceEvent } from '../../../utils/session-attendance-log'

/**
 * Record a return from an outdoor/off-site session (AFC-1360).
 *
 * The registration must already be attended for the event. A duplicate return
 * is idempotent. The row is evidence of return, so the route only inserts; it
 * never rewrites an earlier check-out time.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_registrations', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const sessionId = String(body.session ?? '').trim()
  const registrationId = String(body.registration_id ?? '').trim()
  const ticketCode = String(body.ticket_code ?? '').trim()
  if (!sessionId || (!registrationId && !ticketCode)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send a session and a registration id or ticket code',
    })
  }

  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })

  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  const sessionResponse = await directusFetch<{
    data: {
      id: string
      event: string | null
      session_name: string
      requires_checkout: boolean
    }
  }>(event, `/items/attendance_sessions/${sessionId}`, {
    accessToken: serverToken,
    query: { fields: 'id,event,session_name,requires_checkout' },
  }).catch(() => null)
  const session = sessionResponse?.data
  if (!session || String(session.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That session is not on this event',
    })
  }

  let registrationRow:
    | {
        id: string
        person: string | null
        registrant_first_name: string
        registrant_last_name: string
        ticket_code: string | null
        registration_status: string
      }
    | undefined
  if (registrationId) {
    const found = await listItems<{
      id: string
      person: string | null
      registrant_first_name: string
      registrant_last_name: string
      ticket_code: string | null
      registration_status: string
    }>(event, scope, 'event_registrations', {
      filter: { id: { _eq: registrationId }, event: { _eq: id } },
      fields: [
        'id',
        'person',
        'registrant_first_name',
        'registrant_last_name',
        'ticket_code',
        'registration_status',
      ],
      limit: 1,
    })
    registrationRow = found.data[0]
  } else {
    const found = await listItems<{
      id: string
      person: string | null
      registrant_first_name: string
      registrant_last_name: string
      ticket_code: string | null
      registration_status: string
    }>(event, scope, 'event_registrations', {
      filter: { ticket_code: { _eq: ticketCode }, event: { _eq: id } },
      fields: [
        'id',
        'person',
        'registrant_first_name',
        'registrant_last_name',
        'ticket_code',
        'registration_status',
      ],
      limit: 1,
    })
    registrationRow = found.data[0]
  }

  if (!registrationRow) {
    throw createError({ statusCode: 404, statusMessage: 'Registration not found' })
  }
  if (registrationRow.registration_status !== 'attended') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Check this person in before recording a return',
      data: { code: 'not_checked_in' },
    })
  }

  const existing = await directusFetch<{
    data: Array<{ id: string; checked_out_at: string | null }>
  }>(event, '/items/attendance_session_checkouts', {
    accessToken: serverToken,
    query: {
      filter: JSON.stringify({
        session: { _eq: sessionId },
        registration: { _eq: registrationRow.id },
      }),
      fields: 'id,checked_out_at',
      limit: 1,
    },
  }).catch(() => null)
  if (existing?.data?.[0]) {
    const occurredAt = new Date().toISOString()
    await logSessionAttendanceEvent(event, serverToken, {
      sessionId,
      eventId: id,
      registrationId: registrationRow.id,
      personId: registrationRow.person,
      action: 'check_out_duplicate',
      occurredAt,
      recordedBy: scope.session.user.id,
      source: 'staff',
      detail: { checked_out_at: existing.data[0].checked_out_at },
    })
    return {
      data: {
        ...registrationRow,
        already: true,
        session_id: sessionId,
        checked_out_at: existing.data[0].checked_out_at,
      },
    }
  }

  const checkedOutAt = new Date().toISOString()
  const created = await directusFetch<{ data: { id: string } }>(
    event,
    '/items/attendance_session_checkouts',
    {
      method: 'POST',
      accessToken: serverToken,
      body: {
        session: sessionId,
        registration: registrationRow.id,
        checked_out_at: checkedOutAt,
        recorded_by: scope.session.user.id,
      },
    },
  )
  await logSessionAttendanceEvent(event, serverToken, {
    sessionId,
    eventId: id,
    registrationId: registrationRow.id,
    personId: registrationRow.person,
    action: 'check_out',
    occurredAt: checkedOutAt,
    recordedBy: scope.session.user.id,
    source: 'staff',
  })
  return {
    data: {
      ...registrationRow,
      check_out_id: created.data.id,
      session_id: sessionId,
      checked_out_at: checkedOutAt,
      already: false,
    },
  }
})
