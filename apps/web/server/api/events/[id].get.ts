import type { BlessingRow, EventDetail, RegistrationRow } from '../../../types/portal'
import { directusFetch } from '../../utils/directus'
import { canAccessPrivateEvent } from '../../utils/event-access'
import {
  branchNames,
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  stripHiddenMany,
  throwStoreUnavailable,
  visibleFields,
} from '../../utils/portal'

const EVENT_FIELDS = [
  'id',
  'title',
  'slug',
  'summary',
  'guidelines_url',
  'guidelines_summary',
  'event_type',
  'event_mode',
  'meeting_link',
  'branch',
  'start_at',
  'end_at',
  'location',
  'address',
  'capacity',
  'is_residential',
  'single_location',
  'waitlist_enabled',
  'registration_open',
  'registration_opens_at',
  'registration_closes_at',
  'checkin_opens_minutes_before',
  'session_checkin_cutoff_minutes_after_start',
  'session_list_hide_minutes_after_end',
  'fee_amount',
  'currency',
  'payments_enabled',
  'requires_guardian_consent',
  'collect_medical',
  'age_min',
  'age_max',
  'visibility',
  'invite_a_friend_enabled',
  'is_private',
  'private_roles',
  'status',
  'registration_visibility',
  'speakers_visibility',
  'resources_visibility',
  'schedule_visibility',
  'kiosk_session_scope',
  'speakers',
  'resources',
  'schedule',
  'series_id',
  'is_series',
  'recurrence',
  'recurrence_until',
  'registration_mode',
  'feedback_enabled',
  'feedback_whatsapp_mode',
  'feedback_questions',
  'report_fields',
]

const REGISTRATION_FIELDS = [
  'id',
  'event',
  'person',
  'registrant_first_name',
  'registrant_last_name',
  'gender',
  'email',
  'phone',
  'date_of_birth',
  'age_group',
  'branch',
  'guardian_name',
  'guardian_phone',
  'guardian_email',
  'guardian_consent',
  'consent_signed_at',
  'medical_notes',
  'allergies',
  'emergency_contact_name',
  'emergency_contact_phone',
  'amount_expected',
  'amount_paid',
  'payment_status',
  'payment_reference',
  'ticket_code',
  'registration_status',
  'checked_in_at',
  'check_in_method',
  'accommodation_needed',
  'ticket_email_sent_at',
  'ticket_whatsapp_sent_at',
  'ticket_email_sent_at',
  'ticket_whatsapp_sent_at',
  'participant_category',
  'extra_categories',
  'source',
  'created_at',
]

const BLESSING_FIELDS = [
  'id',
  'blessing_type',
  'other_label',
  'count',
  'total_count',
  'branch',
  'service_date',
  'sunday_service',
  'event',
  'created_at',
]

export default defineEventHandler(async (event): Promise<EventDetail> => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  // AFC-566: core reads hit 0021 collections — map an unreadable store
  // to the named error, never a bare 500. Deliberate 4xx (scope 404s) pass
  // through; the blessings enrichment (0011 store) stays outside the try.
  let row: Record<string, unknown>
  let registrations: RegistrationRow[] = []
  try {
    row = await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: EVENT_FIELDS,
      scope: eventScopeFilter(scope),
    })
    if (!canAccessPrivateEvent(scope.role, row)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'This private event is restricted to selected roles',
        data: { code: 'event_private_forbidden' },
      })
    }

    if (can(scope, 'event_registrations', 'read')) {
      const result = await listItems<RegistrationRow>(
        event,
        scope,
        'event_registrations',
        {
          filter: { event: { _eq: id } },
          fields: visibleFields(scope, 'event_registrations', REGISTRATION_FIELDS),
          sort: 'registrant_last_name,registrant_first_name',
          limit: -1,
        },
      )
      registrations = stripHiddenMany(
        scope,
        'event_registrations',
        result.data as unknown as Record<string, unknown>[],
      ).map((registration) => {
        const typed = registration as unknown as RegistrationRow
        return {
          ...typed,
          id: String(typed.id),
          person_name:
            [typed.registrant_first_name, typed.registrant_last_name]
              .filter(Boolean)
              .join(' ') || null,
        }
      })
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
  const names = await branchNames(event, scope)

  // Visitor tag (AFC-1355): the membership record says how the person
  // belongs; the registration row carries only the person link. Attach the
  // flag for display without adding a second event-level column.
  const personIds = [
    ...new Set(
      registrations
        .map((registration) => registration.person)
        .filter((value): value is string => typeof value === 'string' && value !== ''),
    ),
  ]
  if (personIds.length > 0 && can(scope, 'people', 'read')) {
    // Narrow derived read: only the person_type flag for people already
    // linked to a registration the caller can see. Branch-scoped people
    // filters would hide a visitor whose branch is null, so this one lookup
    // rides the server token and returns no name/contact field.
    const people = await directusFetch<{
      data: Array<{
        id: string
        person_type: string | null
        gender: 'male' | 'female' | 'unspecified' | null
      }>
    }>(event, '/items/people', {
      accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
      query: {
        filter: JSON.stringify({ id: { _in: personIds } }),
        fields: 'id,person_type,gender',
        limit: -1,
      },
    }).catch(() => null)
    const visitorIds = new Set(
      (people?.data ?? [])
        .filter((person) => person.person_type === 'visitor')
        .map((person) => String(person.id)),
    )
    const genders = new Map(
      (people?.data ?? []).map((person) => [String(person.id), person.gender]),
    )
    registrations = registrations.map((registration) => ({
      ...registration,
      visitor:
        typeof registration.person === 'string' && visitorIds.has(registration.person),
      gender:
        typeof registration.person === 'string'
          ? (genders.get(registration.person) ?? null)
          : null,
    }))
  }

  const active = registrations.filter(
    (registration) => registration.registration_status !== 'cancelled',
  )

  // US-E1 blessings surface: blessings recorded against this event appear
  // on the event page, with counts linking to the underlying records.
  // Gated on blessings:read; the event row was already scope-checked above,
  // so its blessings are read by event id. An event-wide blessing may have no
  // branch (0093), which a branch predicate here would hide.
  let blessings: BlessingRow[] = []
  if (can(scope, 'blessings', 'read')) {
    const linked = await listItems<BlessingRow>(event, scope, 'blessings', {
      filter: { event: { _eq: id } },
      fields: BLESSING_FIELDS,
      sort: 'blessing_type,service_date',
      limit: -1,
    })
    blessings = linked.data.map((row) => ({
      ...row,
      id: String(row.id),
      branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
      zone_name: null,
    }))
  }

  return {
    ...(row as unknown as EventDetail),
    id: String(row.id),
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
    registered_count: active.length,
    confirmed_count: active.filter(
      (registration) => registration.registration_status === 'confirmed',
    ).length,
    attended_count: active.filter(
      (registration) => registration.registration_status === 'attended',
    ).length,
    registrations,
    blessings,
    blessings_total: blessings.reduce(
      (sum, row) => sum + Number(row.count ?? row.total_count ?? 0),
      0,
    ),
  }
})
