import type { H3Event } from 'h3'
import { toProperName, type CalendarItem } from '@afc/shared'
import { tryListDomain } from './office'
import { scopeFilter, type PortalScope } from './portal'

const MAX_RECURRENCE = 400

/**
 * Birthday ages are visible only to Pastors (branch/zone pastor or area
 * overseer) and heads of department/group. Everyone else sees the member's
 * name and weekday only (batch 171).
 */
export function canSeeBirthdayAge(scope: PortalScope): boolean {
  if (scope.roles.includes('department_leader')) return true
  const positional = scope.positionalAccess
  if (!positional) return false
  if (positional.departmentHead) return true
  return positional.ministryRoles.some((role) =>
    ['branch_pastor', 'zone_pastor', 'area_overseer'].includes(role),
  )
}

/** Project a recurring month/day into every matching date in the window. */
export function recurringDates(
  month: number,
  day: number,
  from: string,
  to: string,
): string[] {
  const out: string[] = []
  const fromYear = Number(from.slice(0, 4))
  const toYear = Number(to.slice(0, 4))
  if (!Number.isFinite(fromYear) || !Number.isFinite(toYear) || toYear < fromYear) {
    return out
  }
  const mm = String(month).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  for (let year = fromYear; year <= toYear && out.length < MAX_RECURRENCE; year += 1) {
    if (
      month === 2 &&
      day === 29 &&
      !(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))
    ) {
      continue
    }
    const iso = `${year}-${mm}-${dd}`
    if (iso >= from && iso <= to) out.push(iso)
  }
  return out
}

/** Full years elapsed at an occurrence (age / years married). */
export function turningAge(originYear: number, occurrenceIso: string): number | null {
  const atYear = Number(occurrenceIso.slice(0, 4))
  if (!Number.isFinite(originYear) || !Number.isFinite(atYear)) return null
  const age = atYear - originYear
  return age >= 0 && age <= 130 ? age : null
}

function nameOf(row: Record<string, unknown>): string {
  const preferred = toProperName(String(row.preferred_name ?? ''))
  const full = toProperName(
    `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim(),
  )
  return preferred || full || 'Member'
}

/**
 * Birthdays derived from the people register. The payload carries a greeting
 * title and a projected date only — never the birth year or the raw DOB.
 * A caller without people read gets an empty list (tryListDomain fails soft).
 */
export async function collectBirthdayItems(
  event: H3Event,
  scope: PortalScope,
  from: string,
  to: string,
): Promise<CalendarItem[]> {
  const people = await tryListDomain<Record<string, unknown>>(event, scope, 'people', {
    filter: {
      ...scopeFilter(scope),
      status: { _eq: 'active' },
      date_of_birth: { _nnull: true },
    },
    fields: [
      'id',
      'first_name',
      'last_name',
      'preferred_name',
      'date_of_birth',
      'branch',
    ],
    limit: 1000,
  })
  const items: CalendarItem[] = []
  const showBirthdayAge = canSeeBirthdayAge(scope)
  for (const row of people) {
    const raw = String(row.date_of_birth ?? '')
    const month = Number(raw.slice(5, 7))
    const day = Number(raw.slice(8, 10))
    if (!Number.isFinite(month) || !Number.isFinite(day)) continue
    const birthYear = Number(String(row.date_of_birth ?? '').slice(0, 4))
    for (const iso of recurringDates(month, day, from, to)) {
      items.push({
        id: `people-birthday:${String(row.id)}@${iso}`,
        item_type: 'birthday',
        title: `${nameOf(row)}’s birthday`,
        date: iso,
        starts_at: null,
        branch: row.branch ? String(row.branch) : null,
        zone: null,
        href: `/people/${String(row.id)}`,
        turning_age: turningAge(birthYear, iso),
      })
    }
  }
  if (!showBirthdayAge) {
    for (const item of items) item.turning_age = null
  }
  return items
}

/**
 * Wedding anniversaries derived from marriage cases. The one-off wedding date
 * stays a `marriage` item; this adds the recurring anniversary every year.
 */
export async function collectWeddingAnniversaryItems(
  event: H3Event,
  scope: PortalScope,
  from: string,
  to: string,
): Promise<CalendarItem[]> {
  const [marriages, households] = await Promise.all([
    tryListDomain<Record<string, unknown>>(event, scope, 'marriage_cases', {
      filter: { ...scopeFilter(scope), wedding_date: { _nnull: true } },
      fields: ['id', 'brother_person', 'sister_person', 'wedding_date', 'branch'],
      limit: 500,
    }),
    // Households carry the wedding date used by the family record; some
    // couples never have a marriage_case row, so both sources feed the
    // anniversary calendar.
    tryListDomain<Record<string, unknown>>(event, scope, 'households', {
      filter: { ...scopeFilter(scope), wedding_date: { _nnull: true } },
      fields: ['id', 'name', 'wedding_date', 'branch'],
      limit: 500,
    }),
  ])
  if (marriages.length === 0 && households.length === 0) return []

  const personIds = [
    ...new Set(
      marriages
        .flatMap((row) => [row.brother_person, row.sister_person])
        .filter((value): value is string => typeof value === 'string' && value !== ''),
    ),
  ]
  const people = personIds.length
    ? await tryListDomain<Record<string, unknown>>(event, scope, 'people', {
        filter: { id: { _in: personIds } },
        fields: ['id', 'first_name', 'last_name', 'preferred_name'],
        limit: personIds.length,
      })
    : []
  const names = new Map(people.map((row) => [String(row.id), nameOf(row)]))

  const items: CalendarItem[] = []
  for (const row of marriages) {
    const raw = String(row.wedding_date ?? '')
    const month = Number(raw.slice(5, 7))
    const day = Number(raw.slice(8, 10))
    if (!Number.isFinite(month) || !Number.isFinite(day)) continue
    const a =
      typeof row.brother_person === 'string'
        ? (names.get(row.brother_person) ?? null)
        : null
    const b =
      typeof row.sister_person === 'string'
        ? (names.get(row.sister_person) ?? null)
        : null
    const title = a && b ? `${a} & ${b} anniversary` : 'Wedding anniversary'
    const weddingYear = Number(String(row.wedding_date ?? '').slice(0, 4))
    for (const iso of recurringDates(month, day, from, to)) {
      items.push({
        id: `marriage-anniversary:${String(row.id)}@${iso}`,
        item_type: 'anniversary',
        title,
        date: iso,
        starts_at: null,
        branch: row.branch ? String(row.branch) : null,
        zone: null,
        href: `/marriage-cases/${String(row.id)}`,
        turning_age: turningAge(weddingYear, iso),
      })
    }
  }
  for (const row of households) {
    const raw = String(row.wedding_date ?? '')
    const month = Number(raw.slice(5, 7))
    const day = Number(raw.slice(8, 10))
    if (!Number.isFinite(month) || !Number.isFinite(day)) continue
    const householdName = String(row.name ?? '').trim() || 'Household'
    const householdWeddingYear = Number(String(row.wedding_date ?? '').slice(0, 4))
    for (const iso of recurringDates(month, day, from, to)) {
      items.push({
        id: `household-anniversary:${String(row.id)}@${iso}`,
        item_type: 'anniversary',
        title: `${householdName} wedding anniversary`,
        date: iso,
        starts_at: null,
        branch: row.branch ? String(row.branch) : null,
        zone: null,
        href: `/households/${String(row.id)}`,
        turning_age: turningAge(householdWeddingYear, iso),
      })
    }
  }
  return items
}
