import type { H3Event } from 'h3'
import { directusFetch } from './directus'

export type EventScanResult =
  | 'checked_in'
  | 'already_checked_in'
  | 'not_found'
  | 'ambiguous'
  | 'cancelled'
  | 'refused'
  | 'error'

export interface EventScanInput {
  eventId: string
  registrationId?: string | null
  personId?: string | null
  ticketCode?: string | null
  attendeeName?: string | null
  result: EventScanResult
  detail?: Record<string, unknown>
  scannedBy?: string | null
  scannedByName?: string | null
  scannedByRole?: string | null
  source?: 'telegram' | 'staff' | 'kiosk' | 'system'
  scannedAt?: string
}

/**
 * Append one badge-scanner scan event (0240). Best-effort like the session
 * attendance trail: an audit write must never turn a completed check-in into
 * an error, and a failed attempt still leaves its own timestamped row.
 */
export async function logEventScan(
  event: H3Event,
  accessToken: string,
  input: EventScanInput,
): Promise<void> {
  if (!accessToken) return
  try {
    await directusFetch(event, '/items/event_scan_events', {
      method: 'POST',
      accessToken,
      body: {
        event: input.eventId,
        registration: input.registrationId ?? null,
        person: input.personId ?? null,
        ticket_code: input.ticketCode ?? null,
        attendee_name: input.attendeeName ?? null,
        result: input.result,
        detail: input.detail ?? {},
        scanned_by: input.scannedBy ?? null,
        scanned_by_name: input.scannedByName ?? null,
        scanned_by_role: input.scannedByRole ?? null,
        source: input.source ?? 'telegram',
        scanned_at: input.scannedAt ?? new Date().toISOString(),
      },
    })
  } catch {
    /* Audit trail is best-effort; the registration row still owns the fact. */
  }
}
