import { createError, defineEventHandler, getQuery } from 'h3'
import { directusFetch } from '../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../utils/portal'
import { isRapidSessionMovement } from '../../../utils/session-attendance-log'

type RegistrationRow = {
  id: string
  person: string | null
  registrant_first_name: string
  registrant_last_name: string
  ticket_code: string | null
  phone: string | null
  registration_status: string
  checked_in_at: string | null
}

type CheckoutRow = {
  registration: string
  checked_out_at: string | null
  recorded_by: string | null
}

type SessionEventRow = {
  id: string
  registration: string | null
  person: string | null
  action: string
  occurred_at: string | null
  recorded_by: string | null
  source: string | null
}

/**
 * Return check read for one outdoor/off-site session (AFC-1360).
 *
 * Not returned = registrations marked attended for the event that do not yet
 * have a check-out row for the selected session. The check-out register is
 * read with the server token after the event and session are scope-checked;
 * the response carries names/tickets only, no health or guardian data.
 *
 * Timestamped return-check view: every row carries its event check-in and
 * session check-in times, each return carries checked_out_at + actor, and the
 * recent attendance_session_events trail flags rapid check-out/check-in pairs
 * (including re-scans after a return) so sharp gate practices are visible.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_registrations', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const sessionId = String(getQuery(event).session ?? '').trim()
  if (!sessionId)
    throw createError({ statusCode: 400, statusMessage: 'Choose a session' })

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

  const [registrations, checkouts, attendance, events] = await Promise.all([
    directusFetch<{ data: RegistrationRow[] }>(event, '/items/event_registrations', {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          event: { _eq: id },
          registration_status: { _eq: 'attended' },
        }),
        fields:
          'id,person,registrant_first_name,registrant_last_name,ticket_code,phone,registration_status,checked_in_at',
        sort: 'registrant_last_name,registrant_first_name',
        limit: -1,
      },
    }),
    directusFetch<{ data: CheckoutRow[] }>(event, '/items/attendance_session_checkouts', {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({ session: { _eq: sessionId } }),
        fields: 'registration,checked_out_at,recorded_by',
        sort: ['-checked_out_at'],
        limit: -1,
      },
    }),
    directusFetch<{
      data: Array<{
        person: string | null
        attendee_name: string | null
        recorded_at: string | null
      }>
    }>(event, '/items/attendance_records', {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({ session: { _eq: sessionId } }),
        fields: 'person,attendee_name,recorded_at',
        sort: ['-recorded_at'],
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        person: string | null
        attendee_name: string | null
        recorded_at: string | null
      }>,
    })),
    directusFetch<{ data: SessionEventRow[] }>(
      event,
      '/items/attendance_session_events',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ session: { _eq: sessionId } }),
          fields: 'id,registration,person,action,occurred_at,recorded_by,source',
          sort: ['-occurred_at'],
          limit: 200,
        },
      },
    ).catch(() => ({ data: [] as SessionEventRow[] })),
  ])

  const registrationRows = registrations.data ?? []
  const registrationById = new Map(registrationRows.map((row) => [String(row.id), row]))
  const fullName = (row: RegistrationRow): string =>
    `${row.registrant_first_name ?? ''} ${row.registrant_last_name ?? ''}`.trim() ||
    'Unnamed'

  const attendanceRows = [...(attendance.data ?? [])].sort((a, b) =>
    String(b.recorded_at ?? '').localeCompare(String(a.recorded_at ?? '')),
  )
  const sessionPeople = new Set(
    attendanceRows.map((row) => (row.person ? String(row.person) : '')).filter(Boolean),
  )
  const sessionNames = new Set(
    attendanceRows.map((row) => String(row.attendee_name ?? '').trim()).filter(Boolean),
  )
  const attendanceByPerson = new Map<string, string>()
  const attendanceByName = new Map<string, string>()
  for (const row of attendanceRows) {
    if (!row.recorded_at) continue
    if (row.person) {
      const key = String(row.person)
      if (!attendanceByPerson.has(key)) attendanceByPerson.set(key, row.recorded_at)
    }
    const name = String(row.attendee_name ?? '').trim()
    if (name && !attendanceByName.has(name)) attendanceByName.set(name, row.recorded_at)
  }
  const sessionCheckinAt = (row: RegistrationRow): string | null => {
    if (row.person) {
      const byPerson = attendanceByPerson.get(String(row.person))
      if (byPerson) return byPerson
    }
    return attendanceByName.get(fullName(row)) ?? null
  }
  const sessionAttendanceKnown = attendanceRows.length > 0

  const checkoutRows = checkouts.data ?? []
  const checkedOut = new Set(checkoutRows.map((row) => String(row.registration)))
  const notReturned = registrationRows
    .filter((row) => {
      if (checkedOut.has(String(row.id))) return false
      if (!sessionAttendanceKnown) return true
      if (row.person && sessionPeople.has(String(row.person))) return true
      return sessionNames.has(fullName(row))
    })
    .map((row) => ({
      id: String(row.id),
      name: fullName(row),
      ticket_code: row.ticket_code,
      phone: row.phone,
      checked_in_at: row.checked_in_at ?? null,
      session_checked_in_at: sessionCheckinAt(row),
    }))

  const returned = checkoutRows.map((row) => {
    const reg = registrationById.get(String(row.registration))
    const sessionCheckin = reg ? sessionCheckinAt(reg) : null
    return {
      id: String(row.registration),
      name: reg ? fullName(reg) : 'Unknown registration',
      ticket_code: reg?.ticket_code ?? null,
      checked_in_at: reg?.checked_in_at ?? null,
      session_checked_in_at: sessionCheckin,
      checked_out_at: row.checked_out_at,
      recorded_by: row.recorded_by ?? null,
      rapid_movement: isRapidSessionMovement(row.checked_out_at, sessionCheckin),
    }
  })

  const eventRows = [...(events.data ?? [])].sort((a, b) =>
    String(b.occurred_at ?? '').localeCompare(String(a.occurred_at ?? '')),
  )
  const eventsByRegistration = new Map<string, SessionEventRow[]>()
  for (const row of eventRows) {
    const key = String(row.registration ?? '')
    if (!key) continue
    const list = eventsByRegistration.get(key) ?? []
    list.push(row)
    eventsByRegistration.set(key, list)
  }
  const eventFamily = (action: string): 'in' | 'out' =>
    action.startsWith('check_out') ? 'out' : 'in'
  const activity = eventRows.map((row) => {
    const reg = row.registration
      ? registrationById.get(String(row.registration))
      : undefined
    let suspicious = row.action === 'check_in_after_checkout'
    if (!suspicious && row.registration) {
      const peers = eventsByRegistration.get(String(row.registration)) ?? []
      const family = eventFamily(row.action)
      suspicious = peers.some(
        (peer) =>
          peer.id !== row.id &&
          eventFamily(peer.action) !== family &&
          isRapidSessionMovement(peer.occurred_at, row.occurred_at),
      )
    }
    return {
      id: String(row.id),
      registration: row.registration ? String(row.registration) : null,
      name: reg
        ? fullName(reg)
        : row.person
          ? 'Unknown registration'
          : 'Unknown participant',
      ticket_code: reg?.ticket_code ?? null,
      action: row.action,
      occurred_at: row.occurred_at,
      recorded_by: row.recorded_by ?? null,
      source: row.source ?? 'system',
      suspicious,
    }
  })
  const suspiciousCount =
    activity.filter((row) => row.suspicious).length +
    returned.filter((row) => row.rapid_movement).length

  return {
    data: {
      session: {
        id: session.id,
        name: session.session_name,
        requires_checkout: session.requires_checkout,
      },
      checked_in: registrationRows.length,
      checked_out: checkedOut.size,
      not_returned: notReturned,
      returned,
      activity,
      suspicious_count: suspiciousCount,
    },
  }
})
