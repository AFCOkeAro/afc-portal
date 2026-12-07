import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { getPortalScope, throwStoreUnavailable } from '../../../utils/portal'
import { requireEventArea } from '../../../utils/event-access'
import { resolveDeviceForEvent, touchDevice } from '../../../utils/device-auth'

const KIOSK_SESSION_FIELDS = [
  'id',
  'session_name',
  'session_date',
  'start_time',
  'end_time',
  'venue',
] as const

interface KioskSessionRow {
  id: string
  session_name: string
  session_date: string
  start_time: string | null
  end_time: string | null
  venue: string | null
}

/**
 * GET /api/events/:id/kiosk-sessions — trusted session list for the kiosk.
 *
 * The public feed omits the schedule when the event section is not public,
 * which is correct for anonymous visitors but wrong for a paired tablet
 * standing in the venue. This route answers the same narrow projection
 * (time/place/title only — never headcount, attendance, or PII) to two
 * callers: an enrolled device credential, or a staff session holding the
 * registration update grant. Gating mirrors kiosk-candidates exactly.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const deviceToken = String(getHeader(event, 'x-afc-device-token') ?? '').trim()
  const device = deviceToken ? await resolveDeviceForEvent(event, id, deviceToken) : null

  if (device) {
    if (device.open_access === false) {
      throw createError({
        statusCode: 403,
        statusMessage: 'This kiosk needs staff sign-in — please ask an usher',
        data: { code: 'device_closed' },
      })
    }
    await touchDevice(event, device.id)
  } else {
    const scope = await getPortalScope(event)
    await requireEventArea(event, scope, id, 'registration', {
      collection: 'event_registrations',
      action: 'update',
    })
  }

  try {
    const accessToken = await directusAdminToken(event)
    // The scope column lands with migration 0137; older databases simply
    // miss it, so read it best-effort and default to the shipped behaviour.
    let scopeValue: 'today' | 'today_or_upcoming' | 'all_upcoming' = 'today_or_upcoming'
    try {
      const scoped = await directusFetch<{ data: { kiosk_session_scope?: string } }>(
        event,
        `/items/events/${id}`,
        { accessToken, query: { fields: 'id,kiosk_session_scope' } },
      )
      const raw = String(scoped.data?.kiosk_session_scope ?? '')
      if (raw === 'today' || raw === 'today_or_upcoming' || raw === 'all_upcoming') {
        scopeValue = raw
      }
    } catch {
      /* Pre-0137 database: keep the default. */
    }
    const rows =
      (
        await directusFetch<{ data: KioskSessionRow[] }>(
          event,
          '/items/attendance_sessions',
          {
            accessToken,
            query: {
              filter: { event: { _eq: id } },
              fields: [...KIOSK_SESSION_FIELDS].join(','),
              sort: 'session_date,start_time,session_name',
              limit: -1,
            },
          },
        )
      ).data ?? []
    return {
      data: rows.map((row) => ({
        id: String(row.id),
        session_name: String(row.session_name ?? 'Session'),
        session_date: String(row.session_date ?? ''),
        start_time: row.start_time ?? null,
        end_time: row.end_time ?? null,
        venue: row.venue ?? null,
      })),
      scope: scopeValue,
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_store', '0021')
  }
})
