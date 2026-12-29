import { eventCheckInGate, sessionCheckInGate } from '@afc/shared'
import {
  kioskCheckInRefusal,
  resolveCheckIn,
  type CheckInResolution,
} from '../../../utils/event-registration-completion'
import {
  eventWindowSettings,
  loadEventCheckinWindow,
} from '../../../utils/event-checkin-settings'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  updateItem,
  type PortalScope,
} from '../../../utils/portal'
import { requireEventArea } from '../../../utils/event-access'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { resolveDeviceForEvent, touchDevice } from '../../../utils/device-auth'
import {
  autoAllocateRoomForRegistration,
  roomForRegistration,
} from '../../../utils/accommodation'
import {
  logSessionAttendanceEvent,
  type SessionAttendanceSource,
} from '../../../utils/session-attendance-log'

const CHECKIN_FIELDS = [
  'id',
  'event',
  'person',
  'registrant_first_name',
  'registrant_last_name',
  'ticket_code',
  'registration_status',
  // AFC-985 kiosk gate: the kiosk-mode refusal (child / missing guardian
  // consent) is decided from these three columns on the single matched row.
  // They are returned only on that one row — never as a list — so the
  // no-roster guarantee below is unchanged.
  'age_group',
  'branch',
  'team',
  'date_of_birth',
  'guardian_consent',
  'checked_in_at',
  'check_in_method',
  'check_in_device',
  'checked_in_by',
  'accommodation_needed',
]

/** Read one session of this event (server token: works for kiosk + staff). */
async function readEventSession(
  event: Parameters<typeof directusFetch>[0],
  eventId: string,
  sessionId: string,
): Promise<{
  id: string
  session_name: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  requires_checkout: boolean
} | null> {
  try {
    const response = await directusFetch<{
      data: Array<{
        id: string
        session_name: string | null
        session_date: string | null
        start_time: string | null
        end_time: string | null
        requires_checkout: boolean
      }>
    }>(event, '/items/attendance_sessions', {
      accessToken: await directusAdminToken(event),
      query: {
        filter: { id: { _eq: sessionId }, event: { _eq: eventId } },
        fields: 'id,session_name,session_date,start_time,end_time,requires_checkout',
        limit: 1,
      },
    })
    return response.data?.[0] ?? null
  } catch {
    return null
  }
}

interface SessionAttendanceResult {
  recorded: boolean
  already: boolean
  recordedAt: string | null
  afterCheckout: boolean
  checkoutAt: string | null
  /** Repeat scan auto-recorded the return for an outdoor session. */
  returned: boolean
  returnedAt: string | null
}

/**
 * Link this check-in to its session in attendance_records. Idempotent:
 * the same person+session writes one attendance row and reports `already`
 * so the kiosk can tell them they are already in that session. Every attempt
 * (including repeated scans and post-return re-scans) appends a timestamped
 * attendance_session_events row for the gate audit trail.
 */
async function recordSessionAttendance(
  event: Parameters<typeof directusFetch>[0],
  input: {
    eventId: string
    sessionId: string
    registration: Record<string, unknown>
    recordedBy: string | null
    source: SessionAttendanceSource
    /** Repeat scan of an outdoor session records the return. */
    autoReturn: boolean
  },
): Promise<SessionAttendanceResult> {
  const personId = input.registration.person ? String(input.registration.person) : null
  const registrationId = input.registration.id ? String(input.registration.id) : null
  const attendeeName =
    `${String(input.registration.registrant_first_name ?? '').trim()} ${String(input.registration.registrant_last_name ?? '').trim()}`.trim()
  try {
    const accessToken = await directusAdminToken(event)
    const existing = await directusFetch<{
      data: Array<{ id: string; recorded_at: string | null }>
    }>(event, '/items/attendance_records', {
      accessToken,
      query: {
        filter: personId
          ? { session: { _eq: input.sessionId }, person: { _eq: personId } }
          : { session: { _eq: input.sessionId }, attendee_name: { _eq: attendeeName } },
        fields: 'id,recorded_at',
        limit: 1,
      },
    })
    let checkoutAt: string | null = null
    if (registrationId) {
      const checkout = await directusFetch<{
        data: Array<{ checked_out_at: string | null }>
      }>(event, '/items/attendance_session_checkouts', {
        accessToken,
        query: {
          filter: {
            session: { _eq: input.sessionId },
            registration: { _eq: registrationId },
          },
          fields: 'checked_out_at',
          sort: ['-checked_out_at'],
          limit: 1,
        },
      }).catch(() => ({ data: [] as Array<{ checked_out_at: string | null }> }))
      checkoutAt = checkout.data?.[0]?.checked_out_at ?? null
    }
    const logBase = {
      sessionId: input.sessionId,
      eventId: input.eventId,
      registrationId,
      personId,
      recordedBy: input.recordedBy,
      source: input.source,
    }
    const existingRow = existing.data?.[0]
    if (existingRow) {
      const occurredAt = new Date().toISOString()
      // Outdoor/off-site session: a repeat scan of someone already in that
      // session is the return action, from both the staffed desk and the kiosk.
      if (input.autoReturn && !checkoutAt && registrationId) {
        try {
          await directusFetch(event, '/items/attendance_session_checkouts', {
            method: 'POST',
            accessToken,
            body: {
              session: input.sessionId,
              registration: registrationId,
              checked_out_at: occurredAt,
              recorded_by: input.recordedBy,
            },
          })
          await logSessionAttendanceEvent(event, accessToken, {
            ...logBase,
            action: 'check_out',
            occurredAt,
            detail: {
              trigger: 'repeat_scan_return',
              session_checked_in_at: existingRow.recorded_at,
            },
          })
          return {
            recorded: true,
            already: true,
            recordedAt: existingRow.recorded_at ?? null,
            afterCheckout: true,
            checkoutAt: occurredAt,
            returned: true,
            returnedAt: occurredAt,
          }
        } catch {
          // A concurrent return already created the row; fall through to the
          // normal duplicate-scan disposition below.
        }
      }
      await logSessionAttendanceEvent(event, accessToken, {
        ...logBase,
        action: checkoutAt ? 'check_in_after_checkout' : 'check_in_duplicate',
        occurredAt,
        detail: {
          recorded_at: existingRow.recorded_at,
          checked_out_at: checkoutAt,
        },
      })
      return {
        recorded: true,
        already: true,
        recordedAt: existingRow.recorded_at ?? null,
        afterCheckout: Boolean(checkoutAt),
        checkoutAt,
        returned: false,
        returnedAt: null,
      }
    }
    const recordedAt = new Date().toISOString()
    await directusFetch(event, '/items/attendance_records', {
      method: 'POST',
      accessToken,
      body: {
        session: input.sessionId,
        person: personId,
        attendee_name: attendeeName || null,
        attendance_category: 'member',
        recorded_by: input.recordedBy,
        recorded_at: recordedAt,
      },
    })
    await logSessionAttendanceEvent(event, accessToken, {
      ...logBase,
      action: checkoutAt ? 'check_in_after_checkout' : 'check_in',
      occurredAt: recordedAt,
      detail: { checked_out_at: checkoutAt },
    })
    return {
      recorded: true,
      already: false,
      recordedAt,
      afterCheckout: Boolean(checkoutAt),
      checkoutAt,
      returned: false,
      returnedAt: null,
    }
  } catch {
    return {
      recorded: false,
      already: false,
      recordedAt: null,
      afterCheckout: false,
      checkoutAt: null,
      returned: false,
      returnedAt: null,
    }
  }
}

/**
 * Staff check-in by ticket code or name (AFC-470 §2).
 *
 * Needs the `event_registrations` update grant, which volunteers hold on
 * check-in fields — so ushers can check in without the read grant. The
 * route therefore never returns a list: an exact ticket resolves to one
 * row; a name must narrow to exactly one live row or the route answers
 * 409 with the match count and asks staff to refine, rather than leaking
 * a roster (these rows include minors) or checking in the wrong person.
 * Checking in an already-attended row is idempotent, not an error.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  // Two ways in: a staff session, or an enrolled device credential. The
  // device path is resolved BEFORE any registrant is looked up, so a retired
  // or foreign device learns nothing about who is attending. A valid device
  // still goes through the same kiosk (child/consent) gate below.
  const deviceToken = String(getHeader(event, 'x-afc-device-token') ?? '').trim()
  const device = deviceToken ? await resolveDeviceForEvent(event, id, deviceToken) : null

  let scope: PortalScope
  if (device) {
    // Closed tablets are staff-only: the credential alone is not enough, and
    // the kiosk maps device_closed to its staff-sign-in copy. The staff
    // session path below still works on the same tablet.
    if (device.open_access === false) {
      throw createError({
        statusCode: 403,
        statusMessage: 'This kiosk needs staff sign-in — please ask an usher',
        data: { code: 'device_closed' },
      })
    }
    // The device is the authorization. All reads/writes below run with the
    // server administrator token, scoped explicitly to this event.
    scope = { token: await directusAdminToken(event) } as PortalScope
    await touchDevice(event, device.id)
  } else {
    scope = await getPortalScope(event)
    await requireEventArea(event, scope, id, 'registration', {
      collection: 'event_registrations',
      action: 'update',
    })
    // AFC-566: scope-gate + roster read below hit 0021 registers.
    // Unreadable store → named error, never a bare 500; the deliberate
    // check-in 400/404/409s below pass through untouched.
    try {
      await findScopedItem(event, scope, 'events', id, {
        fields: ['id'],
        scope: eventScopeFilter(scope),
      })
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error
      throwStoreUnavailable(error, 'event_store', '0021')
    }
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const hasTicket = String(body.ticket_code ?? '').trim() !== ''
  const hasName = String(body.name ?? '').trim() !== ''
  const registrationId =
    typeof body.registration_id === 'string' ? body.registration_id.trim() : ''
  if (hasTicket === hasName && registrationId === '') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send exactly one of ticket_code or name',
      data: { code: 'checkin_needs_one_query' },
    })
  }
  if (registrationId !== '' && (hasTicket || hasName)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send either registration_id or a ticket code or name, not both',
      data: { code: 'checkin_needs_one_query' },
    })
  }

  const eventWindow = await loadEventCheckinWindow(event, id)
  const eventGate = eventCheckInGate(eventWindowSettings(eventWindow), new Date())
  if (!eventGate.allowed) {
    throw createError({
      statusCode: 409,
      statusMessage: eventGate.message ?? 'Check-in for this event is not open yet',
      data: {
        code: eventGate.code ?? 'checkin_not_open_yet',
        opens_at: eventGate.opens_at ?? null,
      },
    })
  }

  let result: { data: Record<string, unknown>[] }
  try {
    result = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_registrations',
      {
        filter: { event: { _eq: id } },
        fields: CHECKIN_FIELDS,
        limit: -1,
      },
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
  // Kiosk candidate pick: the candidates route already scoped the id to this
  // event's live rows, and this list is the same event scope — an exact id
  // either matches here or 404s. No roster leaks: one row in, one row out.
  const byId = (rows: Record<string, unknown>[], wanted: string): CheckInResolution => {
    const row = rows.find((candidate) => String(candidate.id) === wanted)
    return row ? { kind: 'match', row } : { kind: 'not_found' }
  }
  const resolution =
    registrationId !== ''
      ? byId(result.data, registrationId)
      : resolveCheckIn(result.data, {
          ticket_code: body.ticket_code,
          name: body.name,
        })
  if (resolution.kind === 'not_found') {
    throw createError({
      statusCode: 404,
      statusMessage: 'No registration matches that ticket or name for this event',
      data: { code: 'checkin_not_found' },
    })
  }
  if (resolution.kind === 'ambiguous') {
    throw createError({
      statusCode: 409,
      statusMessage: `${resolution.count} registrations match that name — ask for the ticket code or the full name`,
      data: { code: 'checkin_ambiguous', count: resolution.count },
    })
  }

  const row = resolution.row as Record<string, unknown>
  // Optional session assignment (kiosk session picker): the self check-in
  // also drops an attendance row on the chosen session. The session must
  // belong to this event; the write happens only alongside a successful
  // check-in (or an already-attended replay), never for a refused one.
  const sessionId = typeof body.session_id === 'string' ? body.session_id.trim() : ''
  let sessionName: string | null = null
  let sessionRequiresCheckout = false
  if (sessionId !== '') {
    const sessionRow = await readEventSession(event, id, sessionId)
    if (!sessionRow) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That session is not part of this event',
        data: { code: 'session_refused' },
      })
    }
    const sessionGate = sessionCheckInGate(
      eventWindowSettings(eventWindow),
      sessionRow,
      new Date(),
    )
    if (!sessionGate.allowed) {
      throw createError({
        statusCode: 409,
        statusMessage: sessionGate.message ?? 'Check-in for this session has closed',
        data: {
          code: sessionGate.code ?? 'session_checkin_closed',
          session_id: sessionId,
          closes_at: sessionGate.closes_at ?? null,
        },
      })
    }
    sessionName = sessionRow.session_name
    sessionRequiresCheckout = sessionRow.requires_checkout === true
  }
  const recordSession = async (): Promise<SessionAttendanceResult> => {
    if (sessionId === '') {
      return {
        recorded: false,
        already: false,
        recordedAt: null,
        afterCheckout: false,
        checkoutAt: null,
        returned: false,
        returnedAt: null,
      }
    }
    const kioskMode = Boolean(device) || String(body.mode ?? '') === 'kiosk'
    return recordSessionAttendance(event, {
      eventId: id,
      sessionId,
      registration: row,
      recordedBy: device
        ? null
        : ((scope as { session?: { user?: { id?: string } } }).session?.user?.id ?? null),
      source: kioskMode ? 'kiosk' : 'staff',
      autoReturn: sessionRequiresCheckout,
    })
  }
  // Residential events: the room travels with the check-in result so the
  // kiosk, the desk and the badge can tell the attendee where to go.
  // Dec 2026: the first check-in records whether accommodation was needed;
  // a repeat scan reuses that stored answer instead of asking again.
  const providedAccommodation =
    typeof body.accommodation_needed === 'boolean' ? body.accommodation_needed : null
  let storedAccommodation =
    typeof row.accommodation_needed === 'boolean' ? row.accommodation_needed : null
  const alreadyAttended = row.registration_status === 'attended'
  // Kiosks never override a recorded answer after first check-in. A staffed
  // desk may explicitly change it; if the first check-in selected no
  // accommodation, later changes must come through the desk officers.
  const staffAccommodationOverride =
    !device &&
    String(body.mode ?? '') !== 'kiosk' &&
    body.accommodation_override === true &&
    providedAccommodation !== null
  if (
    alreadyAttended &&
    staffAccommodationOverride &&
    providedAccommodation !== storedAccommodation
  ) {
    try {
      await updateItem<Record<string, unknown>>(
        event,
        scope,
        'event_registrations',
        String(row.id),
        { accommodation_needed: providedAccommodation },
      )
      storedAccommodation = providedAccommodation
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error
      throwStoreUnavailable(error, 'event_store', '0021')
    }
  }
  const effectiveAccommodation = alreadyAttended
    ? storedAccommodation === true
    : (providedAccommodation ?? storedAccommodation)
  if (body.preview === true || body.preview === 'true') {
    const previewRoom =
      effectiveAccommodation === true
        ? await roomForRegistration(event, String(row.id))
        : null
    return {
      data: { ...row, id: String(row.id), room: previewRoom },
      meta: {
        preview: true,
        already: alreadyAttended,
        accommodation_needed: storedAccommodation,
        room: previewRoom,
      },
    }
  }
  if (alreadyAttended) {
    let room = null
    let autoAllocated = false
    let roomAllocationMessage: string | null = null
    if (effectiveAccommodation === true) {
      const auto = await autoAllocateRoomForRegistration(event, id, String(row.id), {
        allocatedBy: device ? null : scope.session.user.id,
      })
      autoAllocated = auto.allocated
      roomAllocationMessage = auto.message ?? null
      room = await roomForRegistration(event, String(row.id))
    }
    const session =
      sessionId !== ''
        ? { ...(await recordSession()), id: sessionId, name: sessionName }
        : null
    return {
      data: {
        ...row,
        id: String(row.id),
        room,
        accommodation_needed: storedAccommodation,
      },
      meta: {
        already: true,
        accommodation_needed: storedAccommodation,
        method: device ? 'kiosk' : 'staff',
        device: device?.label ?? null,
        room,
        auto_allocated: autoAllocated,
        room_allocation_message: roomAllocationMessage,
        session,
      },
    }
  }
  if (row.registration_status === 'cancelled') {
    throw createError({
      statusCode: 409,
      statusMessage:
        'That registration was cancelled — re-register instead of checking in',
      data: { code: 'checkin_cancelled' },
    })
  }
  // AFC-985 kiosk mode: the refusal runs BEFORE any write, so a blocked
  // kiosk check-in records nothing (wireframe S3 K5/K6). Staffed desks send
  // no mode and are unaffected — an usher may still check in a child or take
  // consent at the desk. This narrows the kiosk path only; it grants nothing.
  if (device || String(body.mode ?? '') === 'kiosk') {
    const refusal = kioskCheckInRefusal(row)
    if (refusal === 'child') {
      throw createError({
        statusCode: 409,
        statusMessage:
          'This code is for a child — please go to the welcome desk for a supervised sign-in',
        data: { code: 'checkin_child' },
      })
    }
    if (refusal === 'needs_guardian') {
      const name =
        `${String(row.registrant_first_name ?? '').trim()} ${String(row.registrant_last_name ?? '').trim()}`.trim()
      throw createError({
        statusCode: 409,
        statusMessage: 'Guardian consent is not recorded — please go to the welcome desk',
        data: {
          code: 'checkin_needs_guardian',
          // The single matched name only: the kiosk already holds the ticket
          // the attendee typed, so naming that one row leaks no roster.
          name,
        },
      })
    }
  }
  // A staff check-in may name the station it was performed at. The station is
  // validated as an active Station for this event before the write, so a stale
  // or foreign id cannot be attributed to the row.
  let station: { id: string; label: string } | null = null
  if (!device && String(body.station ?? '').trim() !== '') {
    const accessToken = await directusAdminToken(event)
    const rows = await directusFetch<{ data: Array<{ id: string; label: string }> }>(
      event,
      '/items/event_devices',
      {
        accessToken,
        query: {
          filter: {
            id: { _eq: String(body.station).trim() },
            event: { _eq: id },
            kind: { _eq: 'station' },
            status: { _eq: 'active' },
          },
          fields: 'id,label',
          limit: 1,
        },
      },
    )
    station = rows.data[0] ?? null
    if (!station) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That check-in station is not active for this event',
        data: { code: 'station_refused' },
      })
    }
  }
  try {
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_registrations',
      String(row.id),
      {
        registration_status: 'attended',
        checked_in_at: new Date().toISOString(),
        check_in_method: device ? 'kiosk' : 'staff',
        check_in_device: device ? device.id : (station?.id ?? null),
        checked_in_by: device ? null : scope.session.user.id,
        ...(providedAccommodation !== null
          ? { accommodation_needed: providedAccommodation }
          : {}),
      },
    )
    if (station) await touchDevice(event, station.id)
    // Badge facts (Dec 2026): branch + team names for the printed badge.
    // Fail-soft — a name lookup must never fail a completed check-in.
    let branchName: string | null = null
    let teamName: string | null = null
    try {
      const adminToken = await directusAdminToken(event)
      if (row.branch) {
        const branches = await directusFetch<{ data: Array<{ name: string }> }>(
          event,
          '/items/branches',
          {
            accessToken: adminToken,
            query: {
              filter: { id: { _eq: String(row.branch) } },
              fields: 'name',
              limit: 1,
            },
          },
        )
        branchName = branches.data?.[0]?.name ?? null
      }
      if (row.team) {
        const teams = await directusFetch<{ data: Array<{ name: string }> }>(
          event,
          '/items/event_teams',
          {
            accessToken: adminToken,
            query: {
              filter: { id: { _eq: String(row.team) } },
              fields: 'name',
              limit: 1,
            },
          },
        )
        teamName = teams.data?.[0]?.name ?? null
      }
    } catch {
      branchName = null
      teamName = null
    }
    const session =
      sessionId !== ''
        ? { ...(await recordSession()), id: sessionId, name: sessionName }
        : null
    let room = null
    let autoAllocated = false
    let roomAllocationMessage: string | null = null
    if (effectiveAccommodation === true) {
      const auto = await autoAllocateRoomForRegistration(event, id, String(row.id), {
        allocatedBy: device ? null : scope.session.user.id,
      })
      autoAllocated = auto.allocated
      roomAllocationMessage = auto.message ?? null
      room = await roomForRegistration(event, String(row.id))
    }
    return {
      data: {
        ...updated,
        id: String(updated.id),
        room,
        branch_name: branchName,
        team_name: teamName,
      },
      meta: {
        already: false,
        method: device ? 'kiosk' : 'staff',
        device: device?.label ?? station?.label ?? null,
        room,
        auto_allocated: autoAllocated,
        room_allocation_message: roomAllocationMessage,
        session,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
