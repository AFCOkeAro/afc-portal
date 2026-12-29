/**
 * Event / session check-in windows (board Dec 2026).
 *
 * Three operational guards, all configurable per event:
 *
 *  - `checkin_opens_minutes_before`: event check-in (and kiosk lookup) stays
 *    closed until this many minutes before `events.start_at`. Null/blank keeps
 *    the historical always-open behaviour.
 *  - `session_checkin_cutoff_minutes_after_start`: check-in for a scheduled
 *    session closes this many minutes after the session starts (default 30).
 *    Sessions without a start time are not cut off.
 *  - `session_list_hide_minutes_after_end`: a session drops out of check-in
 *    session pickers this many minutes after it ends (default 30), EXCEPT
 *    sessions with `requires_checkout` (return logging scans stay available).
 *
 * Session dates/times are Lagos wall-clock (`Africa/Lagos`, UTC+1, no DST);
 * event timestamps are UTC ISO instants. Pure helpers so the server routes,
 * kiosk, event desk and Telegram scanner all agree.
 */

export const DEFAULT_SESSION_CHECKIN_CUTOFF_MINUTES = 30
export const DEFAULT_SESSION_HIDE_AFTER_END_MINUTES = 30

export interface EventCheckinWindowSettings {
  start_at?: string | null
  end_at?: string | null
  checkin_opens_minutes_before?: number | string | null
  session_checkin_cutoff_minutes_after_start?: number | string | null
  session_list_hide_minutes_after_end?: number | string | null
}

export interface CheckinSessionTimes {
  session_date?: string | null
  start_time?: string | null
  end_time?: string | null
  requires_checkout?: boolean | null
}

export interface CheckinGate {
  allowed: boolean
  code?: 'checkin_not_open_yet' | 'session_checkin_closed'
  opens_at?: string
  closes_at?: string
  message?: string
}

function minutesValue(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

function cutoffMinutes(settings: EventCheckinWindowSettings): number {
  return (
    minutesValue(settings.session_checkin_cutoff_minutes_after_start) ??
    DEFAULT_SESSION_CHECKIN_CUTOFF_MINUTES
  )
}

function hideMinutes(settings: EventCheckinWindowSettings): number {
  return (
    minutesValue(settings.session_list_hide_minutes_after_end) ??
    DEFAULT_SESSION_HIDE_AFTER_END_MINUTES
  )
}

/** Lagos wall-clock date + time (`HH:MM[:SS]`) -> UTC instant. */
export function lagosDateTimeToUtc(
  date: string | null | undefined,
  time: string | null | undefined,
): Date | null {
  const day = String(date ?? '').trim()
  const clock = String(time ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(clock)
  if (!match) return null
  const hour = match[1] ?? '00'
  const minute = match[2] ?? '00'
  const second = match[3] ?? '00'
  const parsed = Date.parse(`${day}T${hour}:${minute}:${second}+01:00`)
  return Number.isFinite(parsed) ? new Date(parsed) : null
}

export function eventCheckInOpensAt(settings: EventCheckinWindowSettings): Date | null {
  const minutes = minutesValue(settings.checkin_opens_minutes_before)
  if (minutes === null) return null
  if (!settings.start_at) return null
  const start = Date.parse(String(settings.start_at))
  if (!Number.isFinite(start)) return null
  return new Date(start - minutes * 60_000)
}

export function eventCheckInGate(
  settings: EventCheckinWindowSettings,
  now: Date = new Date(),
): CheckinGate {
  const opensAt = eventCheckInOpensAt(settings)
  if (opensAt && now.getTime() < opensAt.getTime()) {
    return {
      allowed: false,
      code: 'checkin_not_open_yet',
      opens_at: opensAt.toISOString(),
      message: `Check-in for this event opens at ${opensAt.toISOString()}`,
    }
  }
  return { allowed: true }
}

export function sessionCheckInClosesAt(
  settings: EventCheckinWindowSettings,
  session: CheckinSessionTimes,
): Date | null {
  const start = lagosDateTimeToUtc(session.session_date, session.start_time)
  if (!start) return null
  return new Date(start.getTime() + cutoffMinutes(settings) * 60_000)
}

export function sessionListHideAt(
  settings: EventCheckinWindowSettings,
  session: CheckinSessionTimes,
): Date | null {
  const end = lagosDateTimeToUtc(session.session_date, session.end_time)
  if (!end) return null
  return new Date(end.getTime() + hideMinutes(settings) * 60_000)
}

export function sessionCheckInGate(
  settings: EventCheckinWindowSettings,
  session: CheckinSessionTimes,
  now: Date = new Date(),
): CheckinGate {
  // Outdoor / off-site sessions keep the return-logging scan open all day.
  if (session.requires_checkout === true) return { allowed: true }
  const closesAt = sessionCheckInClosesAt(settings, session)
  if (closesAt && now.getTime() >= closesAt.getTime()) {
    return {
      allowed: false,
      code: 'session_checkin_closed',
      closes_at: closesAt.toISOString(),
      message: 'Check-in for this session has closed',
    }
  }
  return { allowed: true }
}

/**
 * Should a session still appear in a check-in picker / scanner list?
 * Return-logging sessions (`requires_checkout`) never age out of the list.
 */
export function shouldListSession(
  settings: EventCheckinWindowSettings,
  session: CheckinSessionTimes,
  now: Date = new Date(),
): boolean {
  if (session.requires_checkout === true) return true
  const hideAt = sessionListHideAt(settings, session)
  if (!hideAt) return true
  return now.getTime() < hideAt.getTime()
}
