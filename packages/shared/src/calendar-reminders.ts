/**
 * Lightweight calendar reminders (board Dec 2026).
 *
 * Reminders are placeholders on the calendar that do not create a full event
 * (no registration, schedule or check-in). A reminder can be one-off or a
 * repeating series (daily / weekly / monthly by day / monthly by nth weekday /
 * yearly), can be paused for a range and resumed, and individual occurrences
 * can be cancelled or moved without changing the series rule.
 *
 * The pure helpers here are shared by the calendar feed, the daily reminder
 * cron and the calendar management UI so every surface projects the same
 * occurrences.
 */
export const CALENDAR_REMINDER_CATEGORIES = [
  'bible_study',
  'prayer_meeting',
  'teachers_conference',
  'wedding',
  'special_program',
  'funeral',
  'other',
] as const
export type CalendarReminderCategory = (typeof CALENDAR_REMINDER_CATEGORIES)[number]

export const CALENDAR_REMINDER_CATEGORY_LABELS: Record<CalendarReminderCategory, string> =
  {
    bible_study: 'Bible Study',
    prayer_meeting: 'Prayer Meeting',
    teachers_conference: 'Teachers Conference',
    wedding: 'Wedding',
    special_program: 'Special Program',
    funeral: 'Funeral',
    other: 'Other',
  }

export const CALENDAR_REMINDER_RECURRENCES = [
  'none',
  'daily',
  'weekly',
  'monthly_day',
  'monthly_nth_weekday',
  'yearly',
  'teachers_conference',
] as const
export type CalendarReminderRecurrence = (typeof CALENDAR_REMINDER_RECURRENCES)[number]

export const CALENDAR_REMINDER_RECURRENCE_LABELS: Record<
  CalendarReminderRecurrence,
  string
> = {
  none: 'One-off',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly_day: 'Monthly (day of month)',
  monthly_nth_weekday: 'Monthly (nth weekday)',
  yearly: 'Yearly',
  teachers_conference: 'Teacher’s Conference schedule',
}

export const CALENDAR_REMINDER_WEEKDAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const

export const CALENDAR_REMINDER_NTH_OPTIONS = [
  { value: 1, label: 'First' },
  { value: 2, label: 'Second' },
  { value: 3, label: 'Third' },
  { value: 4, label: 'Fourth' },
  { value: 5, label: 'Fifth' },
  { value: -1, label: 'Last' },
] as const

export interface CalendarReminderRule {
  id?: string
  title?: string
  notes?: string | null
  category?: string
  branch?: string | null
  zone?: string | null
  area?: string | null
  start_date: string
  end_date?: string | null
  recurrence: string
  interval_count?: number | null
  weekday?: number | null
  day_of_month?: number | null
  nth?: number | null
  month?: number | null
  start_time?: string | null
  location?: string | null
  is_active?: boolean | null
  paused_from?: string | null
  paused_until?: string | null
}

export interface CalendarReminderException {
  id?: string
  occurrence_date: string
  action: 'moved' | 'cancelled'
  moved_to?: string | null
  moved_time?: string | null
  note?: string | null
}

export interface ReminderOccurrenceDetail {
  date: string
  original_date: string
  start_time: string | null
  location: string | null
  label: string | null
}

export interface ProjectedReminderOccurrence extends ReminderOccurrenceDetail {
  moved: boolean
}

const DAY_MS = 86_400_000

function isIsoDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T12:00:00Z`))
  )
}

function parseIso(value: string): Date {
  return new Date(`${value}T12:00:00Z`)
}

function formatIso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addDays(iso: string, days: number): string {
  return formatIso(new Date(parseIso(iso).getTime() + days * DAY_MS))
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function weekdayOf(iso: string): number {
  return parseIso(iso).getUTCDay()
}

function nthWeekdayOfMonth(
  year: number,
  month: number,
  weekday: number,
  nth: number,
): string | null {
  const total = daysInMonth(year, month)
  if (nth === -1) {
    const last = `${year}-${String(month).padStart(2, '0')}-${String(total).padStart(2, '0')}`
    const delta = (weekdayOf(last) - weekday + 7) % 7
    return addDays(last, -delta)
  }
  if (!Number.isInteger(nth) || nth < 1 || nth > 5) return null
  const first = `${year}-${String(month).padStart(2, '0')}-01`
  const offset = (weekday - weekdayOf(first) + 7) % 7
  const day = 1 + offset + (nth - 1) * 7
  if (day > total) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function monthDiff(startIso: string, year: number, month: number): number {
  const startYear = Number(startIso.slice(0, 4))
  const startMonth = Number(startIso.slice(5, 7))
  return (year - startYear) * 12 + (month - startMonth)
}

function isPaused(rule: CalendarReminderRule, iso: string): boolean {
  const from = isIsoDate(rule.paused_from) ? rule.paused_from : null
  const until = isIsoDate(rule.paused_until) ? rule.paused_until : null
  if (from && until) return iso >= from && iso <= until
  if (from) return iso >= from
  if (until) return iso <= until
  return false
}

/** Human-readable validation issues for a reminder rule (empty = valid). */
export function calendarReminderRuleIssues(rule: CalendarReminderRule): string[] {
  const issues: string[] = []
  if (!isIsoDate(rule.start_date)) issues.push('start_date must be YYYY-MM-DD')
  if (rule.end_date && !isIsoDate(rule.end_date)) {
    issues.push('end_date must be YYYY-MM-DD')
  }
  if (
    isIsoDate(rule.start_date) &&
    isIsoDate(rule.end_date) &&
    rule.end_date < rule.start_date
  ) {
    issues.push('end_date must be on or after start_date')
  }
  if (rule.paused_from && !isIsoDate(rule.paused_from)) {
    issues.push('paused_from must be YYYY-MM-DD')
  }
  if (rule.paused_until && !isIsoDate(rule.paused_until)) {
    issues.push('paused_until must be YYYY-MM-DD')
  }
  if (
    rule.start_time &&
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(rule.start_time).trim())
  ) {
    issues.push('start_time must be HH:MM (24-hour)')
  }
  if (
    isIsoDate(rule.paused_from) &&
    isIsoDate(rule.paused_until) &&
    rule.paused_until < rule.paused_from
  ) {
    issues.push('paused_until must be on or after paused_from')
  }
  const recurrence = String(rule.recurrence ?? 'none')
  if (!(CALENDAR_REMINDER_RECURRENCES as readonly string[]).includes(recurrence)) {
    issues.push('Unknown recurrence')
    return issues
  }
  const interval = Number(rule.interval_count ?? 1)
  if (!Number.isInteger(interval) || interval < 1 || interval > 52) {
    issues.push('interval_count must be between 1 and 52')
  }
  if (recurrence === 'weekly') {
    if (rule.weekday == null || rule.weekday < 0 || rule.weekday > 6) {
      issues.push('Weekly reminders need a weekday (0-6, Sunday=0)')
    }
  }
  if (recurrence === 'monthly_day') {
    if (rule.day_of_month == null || rule.day_of_month < 1 || rule.day_of_month > 31) {
      issues.push('Monthly reminders need a day_of_month (1-31)')
    }
  }
  if (recurrence === 'monthly_nth_weekday') {
    if (rule.weekday == null || rule.weekday < 0 || rule.weekday > 6) {
      issues.push('Monthly nth-weekday reminders need a weekday (0-6)')
    }
    if (rule.nth == null || ![-1, 1, 2, 3, 4, 5].includes(Number(rule.nth))) {
      issues.push('Monthly nth-weekday reminders need nth (-1 or 1-5)')
    }
  }
  if (recurrence === 'yearly') {
    if (rule.month == null || rule.month < 1 || rule.month > 12) {
      issues.push('Yearly reminders need a month (1-12)')
    }
    if (rule.day_of_month == null || rule.day_of_month < 1 || rule.day_of_month > 31) {
      issues.push('Yearly reminders need a day_of_month (1-31)')
    }
  }
  return issues
}

function validTime(value: unknown): string | null {
  const text = String(value ?? '').trim()
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null
}

interface TeachersConferenceOccurrence {
  date: string
  start_time: string
  location: string | null
  label: string
}

/**
 * Teacher's Conference schedule (board Dec 2026):
 * - every Saturday at 11:00 AM;
 * - the last Saturday of each month moves to Friday evening 6:00 PM;
 * - first Saturday of Jan / Apr / Jul / Oct is the quarterly Combined
 *   conference at the configured location;
 * - first Saturday of Feb / Jun / Aug / Dec is Zonal (when it does not
 *   collide with a quarterly Combined date).
 */
export function teachersConferenceOccurrence(
  saturdayIso: string,
  rule: Pick<CalendarReminderRule, 'start_time' | 'location'> = {},
): TeachersConferenceOccurrence | null {
  if (!isIsoDate(saturdayIso) || weekdayOf(saturdayIso) !== 6) return null
  const iso = saturdayIso
  const configuredTime = validTime(rule.start_time) ?? '11:00'
  const nextWeek = addDays(iso, 7)
  const isLastSaturday = nextWeek.slice(0, 7) !== iso.slice(0, 7)
  if (isLastSaturday) {
    return {
      date: addDays(iso, -1),
      start_time: '18:00',
      location: null,
      label: 'Friday evening',
    }
  }
  const day = Number(iso.slice(8, 10))
  const month = Number(iso.slice(5, 7))
  if (day <= 7 && [1, 4, 7, 10].includes(month)) {
    const location = String(rule.location ?? '').trim() || null
    return {
      date: iso,
      start_time: configuredTime,
      location,
      label: location ? `Combined · ${location}` : 'Combined',
    }
  }
  if (day <= 7 && [2, 6, 8, 12].includes(month)) {
    return {
      date: iso,
      start_time: configuredTime,
      location: null,
      label: 'Zonal',
    }
  }
  return {
    date: iso,
    start_time: configuredTime,
    location: null,
    label: '',
  }
}

/** Teacher's Conference occurrence details for one calendar date, if any. */
export function teachersConferenceInfoForDate(
  iso: string,
  rule: Pick<CalendarReminderRule, 'start_time' | 'location'> = {},
): TeachersConferenceOccurrence | null {
  if (!isIsoDate(iso)) return null
  if (weekdayOf(iso) === 6) return teachersConferenceOccurrence(iso, rule)
  if (weekdayOf(iso) === 5) {
    const info = teachersConferenceOccurrence(addDays(iso, 1), rule)
    return info?.date === iso ? info : null
  }
  return null
}

/**
 * Occurrence details for one reminder inside [from, to] (inclusive), before
 * per-occurrence exceptions are applied. Paused ranges and inactive series
 * contribute nothing. Capped at 1000 to keep a wide query bounded.
 */
export function reminderOccurrenceDetails(
  rule: CalendarReminderRule,
  from: string,
  to: string,
): ReminderOccurrenceDetail[] {
  if (rule.is_active === false) return []
  if (!isIsoDate(rule.start_date) || !isIsoDate(from) || !isIsoDate(to)) return []
  if (from > to) return []
  const effectiveFrom = rule.start_date > from ? rule.start_date : from
  const effectiveTo = rule.end_date && rule.end_date < to ? rule.end_date : to
  if (effectiveFrom > effectiveTo) return []
  const recurrence = String(rule.recurrence ?? 'none')
  const defaultTime = validTime(rule.start_time)
  const defaultLocation = String(rule.location ?? '').trim() || null
  const out: ReminderOccurrenceDetail[] = []
  const push = (
    iso: string,
    meta: Partial<Omit<ReminderOccurrenceDetail, 'date' | 'original_date'>> = {},
  ): void => {
    if (out.length >= 1000) return
    if (iso < effectiveFrom || iso > effectiveTo) return
    if (isPaused(rule, iso)) return
    out.push({
      date: iso,
      original_date: iso,
      start_time: meta.start_time ?? defaultTime,
      location: meta.location ?? defaultLocation,
      label: meta.label ?? null,
    })
  }

  if (recurrence === 'teachers_conference') {
    let cursor = rule.start_date
    const offset = (6 - weekdayOf(cursor) + 7) % 7
    cursor = addDays(cursor, offset)
    while (cursor <= addDays(effectiveTo, 1) && out.length < 1000) {
      const info = teachersConferenceOccurrence(cursor, {
        start_time: rule.start_time,
        location: rule.location,
      })
      if (info) {
        push(info.date, {
          start_time: info.start_time,
          location: info.location,
          label: info.label || null,
        })
      }
      cursor = addDays(cursor, 7)
    }
    return out.sort((a, b) => a.date.localeCompare(b.date))
  }

  const interval = Math.max(1, Number(rule.interval_count ?? 1) || 1)
  if (recurrence === 'none') {
    push(rule.start_date)
    return out
  }
  if (recurrence === 'daily') {
    let cursor = rule.start_date
    if (cursor < effectiveFrom) {
      const diff = Math.floor(
        (parseIso(effectiveFrom).getTime() - parseIso(cursor).getTime()) / DAY_MS,
      )
      const steps = Math.ceil(diff / interval)
      cursor = addDays(cursor, steps * interval)
    }
    while (cursor <= effectiveTo && out.length < 1000) {
      push(cursor)
      cursor = addDays(cursor, interval)
    }
    return out
  }
  if (recurrence === 'weekly') {
    const weekday = Number(rule.weekday)
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return []
    const startOffset = (weekday - weekdayOf(rule.start_date) + 7) % 7
    let cursor = addDays(rule.start_date, startOffset)
    if (cursor < effectiveFrom) {
      const diff = Math.floor(
        (parseIso(effectiveFrom).getTime() - parseIso(cursor).getTime()) / DAY_MS,
      )
      const weeks = Math.ceil(diff / (7 * interval))
      cursor = addDays(cursor, weeks * 7 * interval)
    }
    while (cursor <= effectiveTo && out.length < 1000) {
      push(cursor)
      cursor = addDays(cursor, 7 * interval)
    }
    return out
  }
  if (recurrence === 'monthly_day' || recurrence === 'monthly_nth_weekday') {
    const startYear = Number(effectiveFrom.slice(0, 4))
    const startMonth = Number(effectiveFrom.slice(5, 7))
    const endYear = Number(effectiveTo.slice(0, 4))
    const endMonth = Number(effectiveTo.slice(5, 7))
    let year = startYear
    let month = startMonth
    while (
      (year < endYear || (year === endYear && month <= endMonth)) &&
      out.length < 1000
    ) {
      const diff = monthDiff(rule.start_date, year, month)
      if (diff >= 0 && diff % interval === 0) {
        let candidate: string | null = null
        if (recurrence === 'monthly_day') {
          const day = Number(rule.day_of_month)
          if (day >= 1 && day <= daysInMonth(year, month)) {
            candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          }
        } else {
          const weekday = Number(rule.weekday)
          const nth = Number(rule.nth)
          if (
            Number.isInteger(weekday) &&
            weekday >= 0 &&
            weekday <= 6 &&
            Number.isInteger(nth)
          ) {
            candidate = nthWeekdayOfMonth(year, month, weekday, nth)
          }
        }
        if (candidate) push(candidate)
      }
      month += 1
      if (month > 12) {
        month = 1
        year += 1
      }
    }
    return out
  }
  if (recurrence === 'yearly') {
    const month = Number(rule.month)
    const day = Number(rule.day_of_month)
    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > 31
    ) {
      return []
    }
    const startYear = Number(rule.start_date.slice(0, 4))
    const endYear = Number(effectiveTo.slice(0, 4))
    for (let year = startYear; year <= endYear && out.length < 1000; year += interval) {
      if (day > daysInMonth(year, month)) continue
      push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
    }
    return out
  }
  return out
}

/**
 * Occurrence dates for one reminder inside [from, to] (inclusive), before
 * per-occurrence exceptions are applied. Paused ranges and inactive series
 * contribute nothing. Capped at 1000 to keep a wide query bounded.
 */
export function reminderOccurrenceDates(
  rule: CalendarReminderRule,
  from: string,
  to: string,
): string[] {
  return reminderOccurrenceDetails(rule, from, to).map((entry) => entry.date)
}

/**
 * Apply per-occurrence exceptions: cancelled occurrences disappear and moved
 * occurrences render on their replacement date. The original occurrence is
 * kept on the projection for audit/UI copy.
 */
export function projectReminderOccurrences(
  rule: CalendarReminderRule,
  exceptions: readonly CalendarReminderException[],
  from: string,
  to: string,
): ProjectedReminderOccurrence[] {
  const byOriginal = new Map<string, CalendarReminderException>()
  for (const exception of exceptions) {
    if (isIsoDate(exception.occurrence_date)) {
      byOriginal.set(exception.occurrence_date, exception)
    }
  }
  const projected: ProjectedReminderOccurrence[] = []
  for (const detail of reminderOccurrenceDetails(rule, from, to)) {
    const exception = byOriginal.get(detail.original_date)
    if (exception?.action === 'cancelled') continue
    if (exception?.action === 'moved' && isIsoDate(exception.moved_to)) {
      const movedTo = exception.moved_to
      if (movedTo >= from && movedTo <= to) {
        projected.push({
          ...detail,
          date: movedTo,
          start_time: exception.moved_time || detail.start_time,
          moved: true,
        })
      }
      continue
    }
    projected.push({ ...detail, moved: false })
  }
  // A moved occurrence can land inside the window even when its original date
  // was outside it; project the full series window around the query too.
  if (exceptions.length > 0) {
    for (const exception of exceptions) {
      if (exception.action !== 'moved' || !isIsoDate(exception.moved_to)) continue
      if (exception.moved_to < from || exception.moved_to > to) continue
      if (projected.some((entry) => entry.original_date === exception.occurrence_date)) {
        continue
      }
      const details = reminderOccurrenceDetails(
        rule,
        exception.occurrence_date,
        exception.occurrence_date,
      )
      const original = details.find(
        (entry) => entry.original_date === exception.occurrence_date,
      )
      if (original) {
        projected.push({
          ...original,
          date: exception.moved_to,
          start_time: exception.moved_time || original.start_time,
          moved: true,
        })
      }
    }
  }
  return projected.sort((a, b) => a.date.localeCompare(b.date))
}
