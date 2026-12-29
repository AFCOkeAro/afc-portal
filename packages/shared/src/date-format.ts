/**
 * Friendly dates (board Dec 2026): day/month/year with the month written in
 * full, e.g. 2026-07-26 -> "July 26 2026". Used in Telegram messages and the
 * mini app so nobody has to read raw ISO dates.
 */
const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

export function formatFriendlyDate(value: string | null | undefined): string {
  if (!value) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value))
  if (!match) return String(value)
  const year = match[1] ?? ''
  const monthIndex = Number(match[2] ?? '1') - 1
  const day = Number(match[3] ?? '1')
  const month = LONG_MONTHS[monthIndex]
  if (!month || !Number.isFinite(day)) return String(value)
  return `${month} ${day} ${year}`
}

export function formatFriendlyMonth(value: string | null | undefined): string {
  if (!value) return ''
  const match = /^(\d{4})-(\d{2})/.exec(String(value))
  if (!match) return String(value)
  const year = match[1] ?? ''
  const month = LONG_MONTHS[Number(match[2] ?? '1') - 1]
  if (!month) return String(value)
  return `${month} ${year}`
}

export function formatFriendlyDateTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return formatFriendlyDate(value)
  const datePart = date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Africa/Lagos',
  })
  const timePart = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Africa/Lagos',
  })
  return `${datePart.replace(',', '')}, ${timePart}`
}

/** Calendar-day key in Africa/Lagos (UTC+1) for an ISO timestamp. */
export function lagosDateKey(value: string | Date | null | undefined): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10)
  return date.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
}

export function lagosDayStartUtc(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00+01:00`).toISOString()
}

export function lagosDayEndUtc(isoDate: string): string {
  const next = new Date(`${isoDate}T00:00:00+01:00`)
  next.setUTCDate(next.getUTCDate() + 1)
  return new Date(next.getTime() - 1).toISOString()
}

/** Today's calendar day in Africa/Lagos as YYYY-MM-DD. */
export function lagosTodayKey(now: Date = new Date()): string {
  return lagosDateKey(now)
}

function shiftDateKey(isoDate: string, deltaDays: number): string {
  const date = new Date(`${isoDate}T12:00:00+01:00`)
  date.setUTCDate(date.getUTCDate() + deltaDays)
  return date.toISOString().slice(0, 10)
}

/** Weekday (0=Sunday … 6=Saturday) for a YYYY-MM-DD calendar day. */
export function weekdayOfDateKey(isoDate: string): number {
  const date = new Date(`${String(isoDate).slice(0, 10)}T12:00:00+01:00`)
  return Number.isNaN(date.getTime()) ? -1 : date.getUTCDay()
}

export function isSundayDateKey(isoDate: string | null | undefined): boolean {
  return Boolean(isoDate) && weekdayOfDateKey(String(isoDate)) === 0
}

/** Most recent Sunday on/before today in Lagos (YYYY-MM-DD). */
export function lastSundayKey(now: Date = new Date()): string {
  const today = lagosTodayKey(now)
  const weekday = weekdayOfDateKey(today)
  return shiftDateKey(today, -((weekday + 7) % 7))
}

/** Most recent Wednesday on/before today in Lagos (YYYY-MM-DD). */
export function lastWednesdayKey(now: Date = new Date()): string {
  const today = lagosTodayKey(now)
  const weekday = weekdayOfDateKey(today)
  const delta = (weekday - 3 + 7) % 7
  return shiftDateKey(today, -delta)
}
