import type { H3Event } from 'h3'
import { directusFetch } from './directus'

/** Rapid check-out/check-in window used to flag sharp gate-bypass patterns. */
export const RAPID_SESSION_WINDOW_MS = 2 * 60 * 1000

export type SessionAttendanceAction =
  | 'check_in'
  | 'check_in_duplicate'
  | 'check_out'
  | 'check_out_duplicate'
  | 'check_in_after_checkout'

export type SessionAttendanceSource = 'staff' | 'kiosk' | 'system'

export interface SessionAttendanceEventInput {
  sessionId: string
  eventId: string
  registrationId?: string | null
  personId?: string | null
  action: SessionAttendanceAction
  occurredAt?: string
  recordedBy?: string | null
  source?: SessionAttendanceSource
  detail?: Record<string, unknown>
}

/** True when two valid timestamps are within `windowMs` of each other. */
export function isRapidSessionMovement(
  first: string | null | undefined,
  second: string | null | undefined,
  windowMs: number = RAPID_SESSION_WINDOW_MS,
): boolean {
  if (!first || !second) return false
  const a = new Date(first).getTime()
  const b = new Date(second).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false
  return Math.abs(a - b) <= windowMs
}

/**
 * Append one chronological session event. Best-effort: an audit write must
 * never fail the attendance/return write that already succeeded.
 */
export async function logSessionAttendanceEvent(
  event: H3Event,
  accessToken: string,
  input: SessionAttendanceEventInput,
): Promise<void> {
  if (!accessToken) return
  try {
    await directusFetch(event, '/items/attendance_session_events', {
      method: 'POST',
      accessToken,
      body: {
        session: input.sessionId,
        event: input.eventId,
        registration: input.registrationId ?? null,
        person: input.personId ?? null,
        action: input.action,
        occurred_at: input.occurredAt ?? new Date().toISOString(),
        recorded_by: input.recordedBy ?? null,
        source: input.source ?? 'system',
        detail: input.detail ?? {},
      },
    })
  } catch {
    /* Audit trail is best-effort; the primary register still owns the fact. */
  }
}
