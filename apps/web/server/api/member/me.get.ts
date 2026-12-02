import { directusFetch } from '../../utils/directus'
import { readSession } from '../../utils/session'
import { ticketQrPngDataUrl } from '../../utils/ticket-delivery'

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  branch: string | null
  membership_status: string | null
  member_since: string | null
}

interface BranchRow {
  id: string
  name: string
  code: string
}

interface RegistrationRow {
  id: string
  ticket_code: string | null
  registration_status: string | null
  event: string | null
}

interface EventRow {
  id: string
  title: string
  start_at: string | null
  end_at: string | null
  location: string | null
}

/**
 * GET /api/member/me — the signed-in member's own record and tickets.
 *
 * Auth is the portal session plus the member_person link. Reads ride the
 * server token; the member's Directus role is No Access, so the browser never
 * receives a token that can read the people/registration collections.
 */
export default defineEventHandler(async (event) => {
  const session = await readSession(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  }
  const personId = session.session.user.personId
  if (!personId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This account is not linked to a member record',
    })
  }

  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The member record service is not configured',
    })
  }

  const personResponse = await directusFetch<{ data: PersonRow }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: serverToken,
      query: {
        fields:
          'id,first_name,last_name,email,phone,branch,membership_status,member_since',
      },
    },
  )
  const person = personResponse.data

  let branchName: string | null = null
  let branchCode: string | null = null
  if (person.branch) {
    try {
      const branchResponse = await directusFetch<{ data: BranchRow }>(
        event,
        `/items/branches/${person.branch}`,
        { accessToken: serverToken, query: { fields: 'id,name,code' } },
      )
      branchName = branchResponse.data?.name ?? null
      branchCode = branchResponse.data?.code ?? null
    } catch {
      // A missing branch row must not block the member's own record.
    }
  }

  const registrationsResponse = await directusFetch<{ data: RegistrationRow[] }>(
    event,
    '/items/event_registrations',
    {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({ person: { _eq: personId } }),
        fields: 'id,ticket_code,registration_status,event',
        sort: '-created_at',
        limit: 50,
      },
    },
  )
  const registrations = registrationsResponse.data ?? []
  const eventIds = [...new Set(registrations.map((row) => row.event).filter(Boolean))]

  let events: EventRow[] = []
  if (eventIds.length > 0) {
    const eventsResponse = await directusFetch<{ data: EventRow[] }>(
      event,
      '/items/events',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ id: { _in: eventIds } }),
          fields: 'id,title,start_at,end_at,location',
          limit: -1,
        },
      },
    )
    events = eventsResponse.data ?? []
  }
  const eventsById = new Map(events.map((row) => [row.id, row]))

  const openEventsResponse = await directusFetch<{ data: EventRow[] }>(
    event,
    '/items/events',
    {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          status: { _eq: 'published' },
          registration_open: { _eq: true },
          registration_visibility: { _eq: 'public' },
          _or: [
            { branch: { _null: true } },
            ...(person.branch ? [{ branch: { _eq: person.branch } }] : []),
          ],
        }),
        fields: 'id,title,start_at,end_at,location',
        sort: 'start_at',
        limit: 20,
      },
    },
  )
  const registeredIds = new Set(
    registrations
      .filter((row) => row.registration_status !== 'cancelled')
      .map((row) => row.event)
      .filter(Boolean),
  )
  const openEvents = (openEventsResponse.data ?? []).filter(
    (row) => !registeredIds.has(row.id),
  )

  return {
    profile: {
      id: person.id,
      first_name: person.first_name,
      last_name: person.last_name,
      email: person.email,
      phone: person.phone,
      membership_status: person.membership_status,
      member_since: person.member_since,
      branch_name: branchName,
      branch_code: branchCode,
    },
    open_events: openEvents.map((row) => ({
      id: row.id,
      title: row.title,
      start_at: row.start_at,
      end_at: row.end_at,
      location: row.location,
    })),
    registrations: registrations.map((row) => {
      const eventRow = row.event ? eventsById.get(row.event) : undefined
      return {
        id: row.id,
        ticket_code: row.ticket_code,
        ticket_qr_data_url: row.ticket_code ? ticketQrPngDataUrl(row.ticket_code) : null,
        registration_status: row.registration_status,
        event_title: eventRow?.title ?? null,
        event_start_at: eventRow?.start_at ?? null,
        event_end_at: eventRow?.end_at ?? null,
        event_location: eventRow?.location ?? null,
      }
    }),
  }
})
