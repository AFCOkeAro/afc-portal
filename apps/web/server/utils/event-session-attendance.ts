import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import {
  logSessionAttendanceEvent,
  type SessionAttendanceSource,
} from './session-attendance-log'

export interface SessionAttendanceResult {
  recorded: boolean
  already: boolean
  recordedAt: string | null
  afterCheckout: boolean
  checkoutAt: string | null
  /** Repeat scan of a requires-checkout / outdoor session recorded the return. */
  returned: boolean
  returnedAt: string | null
}

export interface EventSessionAttendanceInput {
  eventId: string
  sessionId: string
  registration: {
    id?: string | null
    person?: string | null
    registrant_first_name?: string | null
    registrant_last_name?: string | null
  }
  recordedBy: string | null
  source?: SessionAttendanceSource
  /** Repeat scan of an outdoor / requires-checkout session records checkout. */
  autoReturn: boolean
}

/**
 * Link a check-in (from the Telegram badge scanner or any staffed surface) to
 * its session in attendance_records. Mirrors the kiosk/check-in route:
 * idempotent per person+session, repeat scans log a duplicate and an outdoor
 * (requires_checkout) repeat scan records the return. Every attempt appends
 * an attendance_session_events audit row.
 */
export async function recordEventSessionAttendance(
  event: H3Event,
  accessToken: string,
  input: EventSessionAttendanceInput,
): Promise<SessionAttendanceResult> {
  const empty: SessionAttendanceResult = {
    recorded: false,
    already: false,
    recordedAt: null,
    afterCheckout: false,
    checkoutAt: null,
    returned: false,
    returnedAt: null,
  }
  const personId = input.registration.person ? String(input.registration.person) : null
  const registrationId = input.registration.id ? String(input.registration.id) : null
  const attendeeName =
    `${String(input.registration.registrant_first_name ?? '').trim()} ${String(input.registration.registrant_last_name ?? '').trim()}`.trim()
  try {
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
      source: input.source ?? 'staff',
    }
    const existingRow = existing.data?.[0]
    if (existingRow) {
      const occurredAt = new Date().toISOString()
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
          // A concurrent return already created the row; fall through.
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
    return empty
  }
}
