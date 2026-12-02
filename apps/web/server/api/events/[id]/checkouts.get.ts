import { createError, defineEventHandler, getQuery } from 'h3'
import { directusFetch } from '../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../utils/portal'

/**
 * Return check read for one outdoor/off-site session (AFC-1360).
 *
 * Not returned = registrations marked attended for the event that do not yet
 * have a check-out row for the selected session. The check-out register is
 * read with the server token after the event and session are scope-checked;
 * the response carries names/tickets only, no health or guardian data.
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

  const [registrations, checkouts] = await Promise.all([
    directusFetch<{
      data: Array<{
        id: string
        registrant_first_name: string
        registrant_last_name: string
        ticket_code: string | null
        phone: string | null
        registration_status: string
      }>
    }>(event, '/items/event_registrations', {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          event: { _eq: id },
          registration_status: { _eq: 'attended' },
        }),
        fields:
          'id,registrant_first_name,registrant_last_name,ticket_code,phone,registration_status',
        sort: 'registrant_last_name,registrant_first_name',
        limit: -1,
      },
    }),
    directusFetch<{ data: Array<{ registration: string }> }>(
      event,
      '/items/attendance_session_checkouts',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ session: { _eq: sessionId } }),
          fields: 'registration',
          limit: -1,
        },
      },
    ),
  ])

  const checkedOut = new Set(checkouts.data.map((row) => String(row.registration)))
  const notReturned = (registrations.data ?? [])
    .filter((row) => !checkedOut.has(String(row.id)))
    .map((row) => ({
      id: String(row.id),
      name:
        `${row.registrant_first_name ?? ''} ${row.registrant_last_name ?? ''}`.trim() ||
        'Unnamed',
      ticket_code: row.ticket_code,
      phone: row.phone,
    }))

  return {
    data: {
      session: {
        id: session.id,
        name: session.session_name,
        requires_checkout: session.requires_checkout,
      },
      checked_in: registrations.data?.length ?? 0,
      checked_out: checkedOut.size,
      not_returned: notReturned,
    },
  }
})
