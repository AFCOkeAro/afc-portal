import { isProfileVerificationDue, missingProfileFields } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import { readSession } from '../../utils/session'
import { ticketQrPngDataUrl } from '../../utils/ticket-delivery'

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  preferred_name: string | null
  other_names: string | null
  gender: string | null
  date_of_birth: string | null
  email: string | null
  phone: string | null
  alternate_phone: string | null
  branch: string | null
  membership_status: string | null
  member_since: string | null
  marital_status: string | null
  address_house_number: string | null
  address_street: string | null
  address_bus_stop: string | null
  address_landmark: string | null
  address_lga: string | null
  address_city: string | null
  address_state: string | null
  address_country: string | null
  address_latitude: number | null
  address_longitude: number | null
  profile_verified_at: string | null
  profile_review_pending: boolean | null
  profile_review_at: string | null
}

const PERSON_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'other_names',
  'gender',
  'date_of_birth',
  'email',
  'phone',
  'alternate_phone',
  'branch',
  'membership_status',
  'member_since',
  'marital_status',
  'address_house_number',
  'address_street',
  'address_bus_stop',
  'address_landmark',
  'address_lga',
  'address_city',
  'address_state',
  'address_country',
  'address_latitude',
  'address_longitude',
  'profile_verified_at',
  'profile_review_pending',
  'profile_review_at',
].join(',')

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
      query: { fields: PERSON_FIELDS },
    },
  )
  const person = personResponse.data
  if (!person) {
    throw createError({ statusCode: 404, statusMessage: 'Member record not found' })
  }

  const missingFields = missingProfileFields(person as unknown as Record<string, unknown>)
  const verificationDue = isProfileVerificationDue(person.profile_verified_at)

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

  const [youthRes, milestonesRes, previousRes] = await Promise.all([
    directusFetch<{ data: Record<string, unknown> | null }>(
      event,
      '/items/youth_profiles',
      {
        accessToken: serverToken,
        query: {
          filter: { person: { _eq: personId } },
          fields:
            'id,education_level,institution,course,study_level,employment_status,professional_status,is_entrepreneur,youth_leadership_role,secondary_class,secondary_department,candidate_status,checklist,branch,status,updated_at',
          limit: 1,
        },
      },
    ).catch(() => ({ data: null })),
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/person_milestones',
      {
        accessToken: serverToken,
        query: {
          filter: { person: { _eq: personId } },
          fields: 'id,milestone_type,milestone_date,milestone_year,church,branch,notes',
          sort: '-milestone_year,-milestone_date',
          limit: 100,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/person_previous_branches',
      {
        accessToken: serverToken,
        query: {
          filter: { person: { _eq: personId } },
          fields: 'id,branch_name,branch,role,from_year,to_year',
          sort: '-from_year',
          limit: 100,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
  ])
  const youthRow = youthRes.data
  const youthProfile = youthRow
    ? {
        id: String(youthRow.id),
        education_level: (youthRow.education_level as string | null) ?? null,
        institution: (youthRow.institution as string | null) ?? null,
        course: (youthRow.course as string | null) ?? null,
        study_level: (youthRow.study_level as string | null) ?? null,
        employment_status: (youthRow.employment_status as string | null) ?? null,
        professional_status: (youthRow.professional_status as string | null) ?? null,
        is_entrepreneur: (youthRow.is_entrepreneur as boolean | null) ?? null,
        youth_leadership_role: (youthRow.youth_leadership_role as string | null) ?? null,
        secondary_class: (youthRow.secondary_class as string | null) ?? null,
        secondary_department: (youthRow.secondary_department as string | null) ?? null,
        candidate_status: (youthRow.candidate_status as string | null) ?? null,
        checklist: youthRow.checklist ?? null,
        status: (youthRow.status as string | null) ?? null,
        updated_at: (youthRow.updated_at as string | null) ?? null,
        milestones: (milestonesRes.data ?? []).map((row) => ({
          id: String(row.id),
          milestone_type: (row.milestone_type as string | null) ?? null,
          milestone_date: (row.milestone_date as string | null) ?? null,
          milestone_year: (row.milestone_year as number | null) ?? null,
          church: (row.church as string | null) ?? null,
          notes: (row.notes as string | null) ?? null,
        })),
        previous_branches: (previousRes.data ?? []).map((row) => ({
          id: String(row.id),
          branch_name: (row.branch_name as string | null) ?? null,
          role: (row.role as string | null) ?? null,
          from_year: (row.from_year as number | null) ?? null,
          to_year: (row.to_year as number | null) ?? null,
        })),
      }
    : null

  return {
    profile: {
      id: person.id,
      first_name: person.first_name,
      last_name: person.last_name,
      preferred_name: person.preferred_name,
      other_names: person.other_names,
      gender: person.gender,
      date_of_birth: person.date_of_birth,
      email: person.email,
      phone: person.phone,
      alternate_phone: person.alternate_phone,
      membership_status: person.membership_status,
      member_since: person.member_since,
      marital_status: person.marital_status,
      branch_name: branchName,
      branch_code: branchCode,
      address_house_number: person.address_house_number,
      address_street: person.address_street,
      address_bus_stop: person.address_bus_stop,
      address_landmark: person.address_landmark,
      address_lga: person.address_lga,
      address_city: person.address_city,
      address_state: person.address_state,
      address_country: person.address_country,
      address_latitude: person.address_latitude,
      address_longitude: person.address_longitude,
      profile_verified_at: person.profile_verified_at,
      profile_review_pending: (person.profile_review_pending as boolean | null) ?? null,
    },
    profile_status: {
      complete: missingFields.length === 0,
      missing_fields: missingFields,
      verification_due: verificationDue,
      needs_update: missingFields.length > 0 || verificationDue,
    },
    open_events: openEvents.map((row) => ({
      id: row.id,
      title: row.title,
      start_at: row.start_at,
      end_at: row.end_at,
      location: row.location,
    })),
    youth_profile: youthProfile,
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
