import type { EventCheckinWindowSettings } from '@afc/shared'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'

export interface EventCheckinWindow {
  id: string
  start_at: string | null
  end_at: string | null
  checkin_opens_minutes_before: number | null
  session_checkin_cutoff_minutes_after_start: number
  session_list_hide_minutes_after_end: number
}

const WINDOW_FIELDS =
  'id,start_at,end_at,checkin_opens_minutes_before,session_checkin_cutoff_minutes_after_start,session_list_hide_minutes_after_end'

/**
 * Read the event's check-in window settings with the server token.
 * Falls back to the pre-0247 projection (and default 30-minute cutoffs) when
 * the migration has not yet landed on a database.
 */
export async function loadEventCheckinWindow(
  event: Parameters<typeof directusFetch>[0],
  eventId: string,
): Promise<EventCheckinWindow | null> {
  const accessToken = await directusAdminToken(event)
  try {
    const response = await directusFetch<{ data: Partial<EventCheckinWindow> | null }>(
      event,
      `/items/events/${eventId}`,
      { accessToken, query: { fields: WINDOW_FIELDS } },
    )
    const row = response.data
    if (!row) return null
    return {
      id: String(row.id ?? eventId),
      start_at: row.start_at ? String(row.start_at) : null,
      end_at: row.end_at ? String(row.end_at) : null,
      checkin_opens_minutes_before:
        row.checkin_opens_minutes_before === null ||
        row.checkin_opens_minutes_before === undefined
          ? null
          : Number(row.checkin_opens_minutes_before),
      session_checkin_cutoff_minutes_after_start:
        row.session_checkin_cutoff_minutes_after_start === null ||
        row.session_checkin_cutoff_minutes_after_start === undefined
          ? 30
          : Number(row.session_checkin_cutoff_minutes_after_start),
      session_list_hide_minutes_after_end:
        row.session_list_hide_minutes_after_end === null ||
        row.session_list_hide_minutes_after_end === undefined
          ? 30
          : Number(row.session_list_hide_minutes_after_end),
    }
  } catch {
    try {
      const base = await directusFetch<{
        data: { id?: string; start_at?: string | null; end_at?: string | null } | null
      }>(event, `/items/events/${eventId}`, {
        accessToken,
        query: { fields: 'id,start_at,end_at' },
      })
      if (!base.data) return null
      return {
        id: String(base.data.id ?? eventId),
        start_at: base.data.start_at ? String(base.data.start_at) : null,
        end_at: base.data.end_at ? String(base.data.end_at) : null,
        checkin_opens_minutes_before: null,
        session_checkin_cutoff_minutes_after_start: 30,
        session_list_hide_minutes_after_end: 30,
      }
    } catch {
      return null
    }
  }
}

export function eventWindowSettings(
  window: EventCheckinWindow | null,
): EventCheckinWindowSettings {
  return window ?? {}
}
