import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { getPortalScope, listItems, throwStoreUnavailable } from '../../../utils/portal'
import { requireEventArea } from '../../../utils/event-access'
import { resolveDeviceForEvent, touchDevice } from '../../../utils/device-auth'

const CANDIDATE_FIELDS = [
  'id',
  'registrant_first_name',
  'registrant_last_name',
  'email',
  'phone',
  'registration_status',
] as const

const MAX_CANDIDATES = 5

function maskEmail(value: unknown): string | null {
  const email = String(value ?? '').trim()
  const at = email.indexOf('@')
  if (at <= 0) return null
  return `${email.slice(0, 1)}***@${email.slice(at + 1)}`
}

function maskPhone(value: unknown): string | null {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (digits.length < 4) return null
  return `***${digits.slice(-4)}`
}

/**
 * POST /api/events/:id/kiosk-candidates — name disambiguation for the kiosk.
 *
 * A name that matches several live registrations 409s with a count and no
 * names (the roster stays hidden). This route runs the same match and
 * returns at most five candidates with MASKED contacts only — enough for an
 * attendee to recognise their own row, never a roster dump. A device
 * credential or the staff registration-update grant is required; the
 * check-in itself still goes through the check-in route (by registration id).
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  // Same two ways in as check-in: a device credential, or a staff session
  // holding the registration update grant. The credential is already scoped
  // to this event by resolveDeviceForEvent.
  const deviceToken = String(getHeader(event, 'x-afc-device-token') ?? '').trim()
  const device = deviceToken ? await resolveDeviceForEvent(event, id, deviceToken) : null
  if (device) {
    await touchDevice(event, device.id)
  } else {
    const scope = await getPortalScope(event)
    await requireEventArea(event, scope, id, 'registration', {
      collection: 'event_registrations',
      action: 'update',
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const needle = String(body.name ?? '')
    .trim()
    .toLowerCase()
  if (!needle) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send a name to look up',
      data: { code: 'candidate_needs_name' },
    })
  }

  try {
    const rows = device
      ? ((
          await directusFetch<{ data: Record<string, unknown>[] }>(
            event,
            '/items/event_registrations',
            {
              accessToken: await directusAdminToken(event),
              query: {
                filter: { event: { _eq: id } },
                fields: [...CANDIDATE_FIELDS].join(','),
                limit: -1,
              },
            },
          )
        ).data ?? [])
      : ((
          await listItems<Record<string, unknown>>(
            event,
            await getPortalScope(event),
            'event_registrations',
            {
              filter: { event: { _eq: id } },
              fields: [...CANDIDATE_FIELDS],
              limit: -1,
            },
          )
        ).data ?? [])
    const hits = rows
      .filter((row) => row.registration_status !== 'cancelled')
      .filter((row) =>
        `${String(row.registrant_first_name ?? '')} ${String(row.registrant_last_name ?? '')}`
          .trim()
          .toLowerCase()
          .includes(needle),
      )
      .slice(0, MAX_CANDIDATES)
    return {
      data: {
        total: hits.length,
        candidates: hits.map((row) => ({
          id: String(row.id),
          name:
            `${String(row.registrant_first_name ?? '')} ${String(row.registrant_last_name ?? '')}`.trim() ||
            'Guest',
          email_masked: maskEmail(row.email),
          phone_masked: maskPhone(row.phone),
        })),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
