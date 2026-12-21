import { z } from 'zod'
import { eventCheckInGate, sessionCheckInGate } from '@afc/shared'
import { loadEventCheckinWindow } from '../../../utils/event-checkin-settings'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { canAccessPrivateEvent } from '../../../utils/event-access'
import { recordEventSessionAttendance } from '../../../utils/event-session-attendance'
import { resolveCheckIn } from '../../../utils/event-registration-completion'
import { logEventScan } from '../../../utils/event-scan-log'
import { throwStoreUnavailable } from '../../../utils/portal'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const scanSchema = z
  .object({
    event: z.string().uuid('Choose an event'),
    ticket_code: z.string().trim().max(128).optional(),
    registration_id: z.string().uuid().optional(),
    name: z.string().trim().max(160).optional(),
    session_id: z.string().uuid().optional(),
  })
  .refine(
    (value) =>
      [value.ticket_code, value.registration_id, value.name].filter(
        (entry) => typeof entry === 'string' && entry.trim() !== '',
      ).length === 1,
    { message: 'Send exactly one of ticket_code, registration_id or name' },
  )

const REGISTRATION_FIELDS =
  'id,event,person,registrant_first_name,registrant_last_name,ticket_code,registration_status,checked_in_at,branch,team'

interface EventRow {
  id: string
  title?: string | null
  branch?: string | null
  status?: string | null
  is_private?: unknown
  private_roles?: unknown
}

interface RegistrationRow {
  id: string
  person?: string | null
  registrant_first_name?: string | null
  registrant_last_name?: string | null
  ticket_code?: string | null
  registration_status?: string | null
  checked_in_at?: string | null
  branch?: string | null
  team?: string | null
}

function attendeeNameOf(row: RegistrationRow | undefined): string {
  if (!row) return ''
  return (
    `${String(row.registrant_first_name ?? '').trim()} ${String(row.registrant_last_name ?? '').trim()}`.trim() ||
    String(row.ticket_code ?? '').trim() ||
    'Guest'
  )
}

/**
 * POST /api/telegram/mini/badge-scanner — check in an attendee by badge QR
 * from the Telegram mini app, using the linked staff account's permissions.
 *
 * No kiosk/device is created: the Telegram identity resolves to the same
 * event_registrations update grant and branch scope as the staffed check-in
 * route. Every attempt (success, duplicate, refusal) is appended to
 * event_scan_events with the scanner's name/role and timestamp.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canScanBadges) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot scan badges for check-in',
      data: { code: 'forbidden' },
    })
  }
  const parsed = scanSchema.safeParse(await readBody(event).catch(() => ({})))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage:
        parsed.error.issues[0]?.message ?? 'Send a badge ticket code to check in',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  const token = await directusAdminToken(event)

  const eventRow = await directusFetch<{ data: EventRow | null }>(
    event,
    `/items/events/${form.event}`,
    {
      accessToken: token,
      query: { fields: 'id,title,branch,status,is_private,private_roles' },
    },
  )
    .then((res) => res.data)
    .catch(() => null)
  if (!eventRow) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That event was not found',
      data: { code: 'event_not_found' },
    })
  }
  const organiserAssigned = access.organiserRegistrationEventIds.includes(form.event)
  if (!access.staffScanBadges && !organiserAssigned) {
    throw createError({
      statusCode: 403,
      statusMessage: 'You are not a registration organiser for this event',
      data: { code: 'organiser_area_forbidden' },
    })
  }
  if (!organiserAssigned) {
    if (!access.roles.some((role) => canAccessPrivateEvent(role, eventRow))) {
      throw createError({
        statusCode: 403,
        statusMessage: 'This private event is restricted to selected roles',
        data: { code: 'event_private_forbidden' },
      })
    }
    const branchId = eventRow.branch ? String(eventRow.branch) : null
    if (
      !access.allBranches &&
      branchId !== null &&
      !access.scope.branchIds.includes(branchId)
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That event is outside your branch scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
  }
  if (!['published', 'closed'].includes(String(eventRow.status ?? ''))) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Check-in is only available for published or closed events',
      data: { code: 'event_not_open' },
    })
  }
  const checkinWindow = await loadEventCheckinWindow(event, form.event)
  const eventGate = eventCheckInGate(checkinWindow ?? {}, new Date())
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
  let sessionRow: {
    id: string
    session_name?: string | null
    session_date?: string | null
    start_time?: string | null
    end_time?: string | null
    requires_checkout?: boolean | null
  } | null = null
  if (form.session_id) {
    const found = await directusFetch<{
      data: {
        id: string
        event?: string | null
        session_name?: string | null
        session_date?: string | null
        start_time?: string | null
        end_time?: string | null
        requires_checkout?: boolean | null
      } | null
    }>(event, `/items/attendance_sessions/${form.session_id}`, {
      accessToken: token,
      query: {
        fields:
          'id,event,session_name,session_date,start_time,end_time,requires_checkout',
      },
    }).catch(() => ({ data: null }))
    if (!found.data || String(found.data.event ?? '') !== form.event) {
      throw createError({
        statusCode: 422,
        statusMessage: 'That session is not part of this event',
        data: { code: 'session_refused' },
      })
    }
    const sessionGate = sessionCheckInGate(checkinWindow ?? {}, found.data, new Date())
    if (!sessionGate.allowed) {
      throw createError({
        statusCode: 409,
        statusMessage: sessionGate.message ?? 'Check-in for this session has closed',
        data: {
          code: sessionGate.code ?? 'session_checkin_closed',
          session_id: form.session_id,
          closes_at: sessionGate.closes_at ?? null,
        },
      })
    }
    sessionRow = {
      id: String(found.data.id),
      session_name: found.data.session_name ?? null,
      session_date: found.data.session_date ?? null,
      start_time: found.data.start_time ?? null,
      end_time: found.data.end_time ?? null,
      requires_checkout: found.data.requires_checkout === true,
    }
  }

  const scannedBy = access.userId
  const scannedByName = access.recipient.name || access.roleLabel || 'Telegram user'
  const scannedByRole = access.roleLabel
  const log = (
    result:
      | 'checked_in'
      | 'already_checked_in'
      | 'not_found'
      | 'ambiguous'
      | 'cancelled'
      | 'error',
    row: RegistrationRow | undefined,
    detail: Record<string, unknown> = {},
  ) =>
    logEventScan(event, token, {
      eventId: form.event,
      registrationId: row?.id ?? null,
      personId: row?.person ?? null,
      ticketCode: row?.ticket_code ?? form.ticket_code ?? null,
      attendeeName: row ? attendeeNameOf(row) : null,
      result,
      detail: {
        query: {
          ticket_code: form.ticket_code ?? null,
          name: form.name ?? null,
          registration_id: form.registration_id ?? null,
        },
        ...detail,
      },
      scannedBy,
      scannedByName,
      scannedByRole,
      source: 'telegram',
    })
  const recordSession = async (row: RegistrationRow) => {
    if (!sessionRow) return null
    const result = await recordEventSessionAttendance(event, token, {
      eventId: form.event,
      sessionId: sessionRow.id,
      registration: row,
      recordedBy: scannedBy,
      source: 'staff',
      autoReturn: sessionRow.requires_checkout === true,
    })
    return {
      id: sessionRow.id,
      name: String(sessionRow.session_name ?? 'Session'),
      recorded: result.recorded,
      already: result.already,
      recorded_at: result.recordedAt,
      after_checkout: result.afterCheckout,
      returned: result.returned,
      returned_at: result.returnedAt,
    }
  }

  let rows: RegistrationRow[]
  try {
    const res = await directusFetch<{ data: RegistrationRow[] }>(
      event,
      '/items/event_registrations',
      {
        accessToken: token,
        query: {
          filter: { event: { _eq: form.event } },
          fields: REGISTRATION_FIELDS,
          limit: -1,
        },
      },
    )
    rows = res.data ?? []
  } catch (error) {
    throwStoreUnavailable(error, 'event_store', '0021')
  }

  const byId = form.registration_id
    ? rows.find((row) => String(row.id) === form.registration_id)
    : undefined
  const resolution = form.registration_id
    ? byId
      ? ({ kind: 'match', row: byId } as const)
      : ({ kind: 'not_found' } as const)
    : resolveCheckIn(rows as unknown as Array<Record<string, unknown>>, {
        ticket_code: form.ticket_code,
        name: form.name,
      })
  if (resolution.kind === 'not_found') {
    await log('not_found', undefined)
    throw createError({
      statusCode: 404,
      statusMessage: 'No registration matches that badge for this event',
      data: { code: 'checkin_not_found' },
    })
  }
  if (resolution.kind === 'ambiguous') {
    await log('ambiguous', undefined, { count: resolution.count })
    throw createError({
      statusCode: 409,
      statusMessage: `${resolution.count} registrations match that name — scan the badge QR or refine the name`,
      data: { code: 'checkin_ambiguous', count: resolution.count },
    })
  }
  const row = resolution.row as RegistrationRow
  const attendeeName = attendeeNameOf(row)
  if (row.registration_status === 'cancelled') {
    await log('cancelled', row)
    throw createError({
      statusCode: 409,
      statusMessage:
        'That registration was cancelled — re-register instead of checking in',
      data: { code: 'checkin_cancelled' },
    })
  }
  if (row.registration_status === 'attended') {
    const scannedAt = new Date().toISOString()
    const session = await recordSession(row)
    await log('already_checked_in', row, {
      checked_in_at: row.checked_in_at ?? null,
      session,
    })
    return {
      data: {
        event: form.event,
        event_title: String(eventRow.title ?? 'Event'),
        registration: String(row.id),
        person: row.person ?? null,
        attendee_name: attendeeName,
        ticket_code: row.ticket_code ?? form.ticket_code ?? null,
        result: 'already_checked_in',
        already: true,
        checked_in_at: row.checked_in_at ?? null,
        scanned_at: scannedAt,
        scanned_by_name: scannedByName,
        session,
      },
    }
  }
  const checkedInAt = new Date().toISOString()
  try {
    await directusFetch(event, `/items/event_registrations/${row.id}`, {
      method: 'PATCH',
      accessToken: token,
      body: {
        registration_status: 'attended',
        checked_in_at: checkedInAt,
        check_in_method: 'staff',
        check_in_device: null,
        checked_in_by: scannedBy,
      },
    })
  } catch (error) {
    await log('error', row, { message: String((error as Error)?.message ?? '') })
    throwStoreUnavailable(error, 'event_store', '0021')
  }
  const session = await recordSession(row)
  await log('checked_in', row, { checked_in_at: checkedInAt, session })
  return {
    data: {
      event: form.event,
      event_title: String(eventRow.title ?? 'Event'),
      registration: String(row.id),
      person: row.person ?? null,
      attendee_name: attendeeName,
      ticket_code: row.ticket_code ?? form.ticket_code ?? null,
      result: 'checked_in',
      already: false,
      checked_in_at: checkedInAt,
      scanned_at: checkedInAt,
      scanned_by_name: scannedByName,
      session,
    },
  }
})
