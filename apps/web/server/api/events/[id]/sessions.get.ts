import { createError, defineEventHandler } from 'h3'
import { directusFetch } from '../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../utils/portal'

/**
 * Session choices for event check-in (owner feedback 2026-12-02).
 *
 * Check-in staff need the sessions that actually exist for this event
 * (Welcome Program, Prayer Room, etc.), not a hardcoded Arrival/General list.
 * The event must be in the caller's scope; the session read is the narrow
 * name/date/type projection only, so the check-in surface does not need the
 * attendance module's wider grant.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_registrations', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })

  const response = await directusFetch<{
    data: Array<{
      id: string
      session_name: string
      session_date: string
      session_type: string
      public_visible: boolean
      requires_checkout: boolean
      start_time: string | null
      end_time: string | null
      summary: string | null
      headcount_total: number | null
    }>
  }>(event, '/items/attendance_sessions', {
    accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
    query: {
      filter: JSON.stringify({ event: { _eq: id } }),
      fields:
        'id,session_name,session_date,session_type,public_visible,requires_checkout,start_time,end_time,summary,headcount_total',
      sort: 'session_date,session_name',
      limit: -1,
    },
  })

  return { data: response.data ?? [] }
})
