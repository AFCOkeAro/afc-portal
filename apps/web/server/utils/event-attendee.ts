import type { H3Event } from 'h3'
import { directusFetch } from './directus'

/**
 * Event attendee access for the Telegram mini app (Dec 2026).
 *
 * A linked Telegram chat becomes an event attendee through a non-cancelled
 * registration row whose `person` is the linked person. Attendees only see
 * published/closed events they are registered for, and every attendee route
 * re-checks that relationship server-side.
 */
export interface AttendeeFeedbackQuestion {
  key: string
  label: string
  type: string
  options: string[]
  required: boolean
  allow_note: boolean
}

export interface AttendeeEventSummary {
  id: string
  title: string
  startAt: string | null
  endAt: string | null
  location: string | null
  branchId: string | null
  branchName: string | null
  ticketCode: string | null
  registrationId: string
  registrationStatus: string
  isResidential: boolean
  feedbackEnabled: boolean
  feedbackQuestions: AttendeeFeedbackQuestion[]
}

export interface AttendeeEventContext {
  event: {
    id: string
    title: string
    status: string
    branch: string | null
    start_at: string | null
    end_at: string | null
    is_residential: boolean
    visibility: string | null
    feedback_enabled: boolean
    feedback_questions: unknown
  }
  registration: {
    id: string
    event: string
    person: string | null
    ticket_code: string | null
    registration_status: string
    email: string | null
    phone: string | null
    registrant_first_name: string | null
    registrant_last_name: string | null
    participant_category: string | null
    branch: string | null
    team: string | null
  }
}

interface RegistrationRow {
  id: string
  event: string
  person?: string | null
  ticket_code?: string | null
  registration_status?: string | null
  email?: string | null
  phone?: string | null
  registrant_first_name?: string | null
  registrant_last_name?: string | null
  participant_category?: string | null
  branch?: string | null
  team?: string | null
}

interface EventRow {
  id: string
  title?: string | null
  start_at?: string | null
  end_at?: string | null
  location?: string | null
  branch?: string | null
  status?: string | null
  visibility?: string | null
  is_residential?: boolean | null
  feedback_enabled?: boolean | null
  feedback_questions?: unknown
}

export function normalizeAttendeeQuestions(value: unknown): AttendeeFeedbackQuestion[] {
  return (Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [])
    .filter((question) => question?.key)
    .map((question) => ({
      key: String(question.key),
      label: String(question.label ?? question.key),
      type: String(question.type ?? 'text'),
      options: Array.isArray(question.options)
        ? question.options.map((option) => String(option))
        : [],
      required: question.required === true,
      allow_note: question.allow_note === true,
    }))
}

function eventTimestamp(row: EventRow): number {
  const value = row.start_at ?? row.end_at
  const parsed = value ? Date.parse(String(value)) : NaN
  return Number.isFinite(parsed) ? parsed : 0
}

export async function loadAttendeeEvents(
  event: H3Event,
  token: string,
  personId: string | null | undefined,
): Promise<AttendeeEventSummary[]> {
  if (!token || !personId) return []
  const registrations = await directusFetch<{ data: RegistrationRow[] }>(
    event,
    '/items/event_registrations',
    {
      accessToken: token,
      query: {
        filter: {
          person: { _eq: personId },
          registration_status: { _in: ['confirmed', 'attended'] },
        },
        fields:
          'id,event,person,ticket_code,registration_status,email,phone,registrant_first_name,registrant_last_name,participant_category,branch,team,created_at',
        sort: '-created_at',
        limit: 100,
      },
    },
  )
    .then((res) => res.data ?? [])
    .catch(() => [] as RegistrationRow[])
  if (registrations.length === 0) return []
  const registrationByEvent = new Map<string, RegistrationRow>()
  for (const row of registrations) {
    const key = String(row.event ?? '')
    if (key && !registrationByEvent.has(key)) registrationByEvent.set(key, row)
  }
  const eventIds = [...registrationByEvent.keys()]
  const events = await directusFetch<{ data: EventRow[] }>(event, '/items/events', {
    accessToken: token,
    query: {
      filter: {
        id: { _in: eventIds },
        status: { _in: ['published', 'closed'] },
      },
      fields:
        'id,title,start_at,end_at,location,branch,status,visibility,is_residential,feedback_enabled,feedback_questions',
      limit: -1,
    },
  })
    .then((res) => res.data ?? [])
    .catch(() => [] as EventRow[])
  if (events.length === 0) return []
  const branchIds = [
    ...new Set(
      events.map((row) => (row.branch ? String(row.branch) : '')).filter(Boolean),
    ),
  ]
  const branchNames = new Map<string, string>()
  if (branchIds.length > 0) {
    const branches = await directusFetch<{
      data: Array<{ id: string; name?: string | null }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: { filter: { id: { _in: branchIds } }, fields: 'id,name', limit: 100 },
    }).catch(() => ({ data: [] as Array<{ id: string; name?: string | null }> }))
    for (const row of branches.data ?? []) {
      branchNames.set(String(row.id), String(row.name ?? 'Branch'))
    }
  }
  const now = Date.now()
  const summaries = events.map((row) => {
    const registration = registrationByEvent.get(String(row.id))
    const eventTime = eventTimestamp(row)
    return {
      upcoming: eventTime >= now - 6 * 60 * 60 * 1000,
      time: eventTime,
      summary: {
        id: String(row.id),
        title: String(row.title ?? 'Event'),
        startAt: row.start_at ? String(row.start_at) : null,
        endAt: row.end_at ? String(row.end_at) : null,
        location: row.location ? String(row.location) : null,
        branchId: row.branch ? String(row.branch) : null,
        branchName: row.branch
          ? (branchNames.get(String(row.branch)) ?? null)
          : 'All branches',
        ticketCode: registration?.ticket_code ? String(registration.ticket_code) : null,
        registrationId: String(registration?.id ?? ''),
        registrationStatus: String(registration?.registration_status ?? ''),
        isResidential: row.is_residential === true,
        feedbackEnabled: row.feedback_enabled === true,
        feedbackQuestions: normalizeAttendeeQuestions(row.feedback_questions),
      } satisfies AttendeeEventSummary,
    }
  })
  summaries.sort((a, b) => {
    if (a.upcoming !== b.upcoming) return a.upcoming ? -1 : 1
    return a.upcoming ? a.time - b.time : b.time - a.time
  })
  return summaries.map((entry) => entry.summary)
}

export async function findAttendeeEventAccess(
  event: H3Event,
  token: string,
  personId: string | null | undefined,
  eventId: string,
): Promise<AttendeeEventContext | null> {
  if (!token || !personId || !eventId) return null
  const registration = await directusFetch<{ data: RegistrationRow | null }>(
    event,
    '/items/event_registrations',
    {
      accessToken: token,
      query: {
        filter: {
          event: { _eq: eventId },
          person: { _eq: personId },
          registration_status: { _in: ['confirmed', 'attended'] },
        },
        fields:
          'id,event,person,ticket_code,registration_status,email,phone,registrant_first_name,registrant_last_name,participant_category,branch,team',
        limit: 1,
      },
    },
  )
    .then((res) => res.data)
    .catch(() => null)
  if (!registration) return null
  const eventRow = await directusFetch<{ data: EventRow | null }>(
    event,
    `/items/events/${eventId}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,title,status,branch,start_at,end_at,is_residential,visibility,feedback_enabled,feedback_questions',
      },
    },
  )
    .then((res) => res.data)
    .catch(() => null)
  if (!eventRow || !['published', 'closed'].includes(String(eventRow.status ?? ''))) {
    return null
  }
  return {
    event: {
      id: String(eventRow.id),
      title: String(eventRow.title ?? 'Event'),
      status: String(eventRow.status ?? ''),
      branch: eventRow.branch ? String(eventRow.branch) : null,
      start_at: eventRow.start_at ? String(eventRow.start_at) : null,
      end_at: eventRow.end_at ? String(eventRow.end_at) : null,
      is_residential: eventRow.is_residential === true,
      visibility: eventRow.visibility ? String(eventRow.visibility) : null,
      feedback_enabled: eventRow.feedback_enabled === true,
      feedback_questions: eventRow.feedback_questions ?? [],
    },
    registration: {
      id: String(registration.id),
      event: String(registration.event),
      person: registration.person ? String(registration.person) : null,
      ticket_code: registration.ticket_code ? String(registration.ticket_code) : null,
      registration_status: String(registration.registration_status ?? ''),
      email: registration.email ? String(registration.email) : null,
      phone: registration.phone ? String(registration.phone) : null,
      registrant_first_name: registration.registrant_first_name
        ? String(registration.registrant_first_name)
        : null,
      registrant_last_name: registration.registrant_last_name
        ? String(registration.registrant_last_name)
        : null,
      participant_category: registration.participant_category
        ? String(registration.participant_category)
        : null,
      branch: registration.branch ? String(registration.branch) : null,
      team: registration.team ? String(registration.team) : null,
    },
  }
}

export interface AttendeeContactDetails {
  event: string
  event_title: string
  registration_id: string
  ticket_code: string
  name: string
  first_name: string
  last_name: string
  email: string | null
  phone: string | null
  branch_name: string | null
  team_name: string | null
  participant_category: string | null
  is_self: boolean
}

/** Resolve one confirmed/attended participant's contact card on an event. */
export async function loadAttendeeContactDetails(
  event: H3Event,
  token: string,
  eventId: string,
  registrationId: string,
  viewerPersonId: string | null | undefined,
  eventTitle?: string | null,
): Promise<AttendeeContactDetails | null> {
  if (!token || !eventId || !registrationId) return null
  const target = await directusFetch<{ data: RegistrationRow | null }>(
    event,
    `/items/event_registrations/${registrationId}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,event,person,registrant_first_name,registrant_last_name,email,phone,ticket_code,registration_status,participant_category,branch,team',
      },
    },
  )
    .then((res) => res.data)
    .catch(() => null)
  if (
    !target ||
    String(target.event ?? '') !== eventId ||
    !['confirmed', 'attended'].includes(String(target.registration_status ?? ''))
  ) {
    return null
  }
  const personId = target.person ? String(target.person) : null
  const [eventRes, personRes, branchRes, teamRes] = await Promise.all([
    eventTitle
      ? Promise.resolve({ data: { title: eventTitle } })
      : directusFetch<{ data: { title?: string | null } | null }>(
          event,
          `/items/events/${eventId}`,
          { accessToken: token, query: { fields: 'title' } },
        ).catch(() => ({ data: null })),
    personId
      ? directusFetch<{
          data: {
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
            email?: string | null
            phone?: string | null
            alternate_phone?: string | null
          } | null
        }>(event, `/items/people/${personId}`, {
          accessToken: token,
          query: {
            fields: 'first_name,last_name,preferred_name,email,phone,alternate_phone',
          },
        }).catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
    target.branch
      ? directusFetch<{ data: { name?: string | null } | null }>(
          event,
          `/items/branches/${String(target.branch)}`,
          { accessToken: token, query: { fields: 'name' } },
        ).catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
    target.team
      ? directusFetch<{ data: { name?: string | null } | null }>(
          event,
          `/items/event_teams/${String(target.team)}`,
          { accessToken: token, query: { fields: 'name' } },
        ).catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
  ])
  const person = personRes.data
  const firstName =
    String(target.registrant_first_name ?? '').trim() ||
    String(person?.preferred_name ?? person?.first_name ?? '').trim()
  const lastName =
    String(target.registrant_last_name ?? '').trim() ||
    String(person?.last_name ?? '').trim()
  const name = `${firstName} ${lastName}`.trim() || 'Participant'
  const email =
    (target.email ? String(target.email).trim() : '') ||
    String(person?.email ?? '').trim() ||
    null
  const phone =
    (target.phone ? String(target.phone).trim() : '') ||
    String(person?.phone ?? '').trim() ||
    String(person?.alternate_phone ?? '').trim() ||
    null
  return {
    event: String(eventId),
    event_title: String(eventRes.data?.title ?? 'Event'),
    registration_id: String(target.id),
    ticket_code: target.ticket_code ? String(target.ticket_code) : '',
    name,
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
    branch_name: branchRes.data?.name ? String(branchRes.data.name) : null,
    team_name: teamRes.data?.name ? String(teamRes.data.name) : null,
    participant_category: target.participant_category
      ? String(target.participant_category)
      : null,
    is_self: String(target.person ?? '') === String(viewerPersonId ?? ''),
  }
}
