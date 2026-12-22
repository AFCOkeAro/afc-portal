/** Shared accommodation room eligibility and canonical age-band helpers (AFC-1476). */

/** Canonical church age bands shared by every portal surface. */
export const AGE_GROUP_VALUES = ['child', 'teen', 'youth', 'adult', 'unknown'] as const
export type AgeGroup = (typeof AGE_GROUP_VALUES)[number]
export const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
  child: 'Child',
  teen: 'Teen',
  youth: 'Youth',
  adult: 'Adult',
  unknown: 'Unknown',
}

/** Whole years of age at `at` from an ISO date of birth; null when invalid. */
export function ageInYearsFromDob(
  dateOfBirth: unknown,
  at: string | Date = new Date(),
): number | null {
  if (typeof dateOfBirth !== 'string' || dateOfBirth.trim() === '') return null
  const born = Date.parse(`${dateOfBirth.trim()}T00:00:00Z`)
  const when = at instanceof Date ? at : new Date(at)
  if (Number.isNaN(born) || Number.isNaN(when.getTime())) return null
  const bornDate = new Date(born)
  let age = when.getUTCFullYear() - bornDate.getUTCFullYear()
  const birthday = new Date(born)
  birthday.setUTCFullYear(when.getUTCFullYear())
  if (birthday.getTime() > when.getTime()) age -= 1
  return age >= 0 && age <= 120 ? age : null
}

/** Official church age bands: child <13, teen 13–17, youth 18–35, adult 36+. */
export function ageGroupFromAge(age: number | null | undefined): AgeGroup {
  if (age === null || age === undefined || !Number.isFinite(age)) return 'unknown'
  if (age < 13) return 'child'
  if (age < 18) return 'teen'
  if (age <= 35) return 'youth'
  return 'adult'
}

/** Age group derived from an ISO date of birth, or null when no valid DOB. */
export function ageGroupFromDob(
  dateOfBirth: unknown,
  at: string | Date = new Date(),
): AgeGroup | null {
  const age = ageInYearsFromDob(dateOfBirth, at)
  return age === null ? null : ageGroupFromAge(age)
}

/** Derived age group when DOB is present, else the stored value (fallback). */
export function effectiveAgeGroup(
  dateOfBirth: unknown,
  storedAgeGroup: unknown,
  at: string | Date = new Date(),
): string {
  const derived = ageGroupFromDob(dateOfBirth, at)
  if (derived !== null) return derived
  const stored = String(storedAgeGroup ?? 'unknown')
  return (AGE_GROUP_VALUES as readonly string[]).includes(stored) ? stored : 'unknown'
}
export const ROOM_GENDERS = ['male', 'female', 'mixed'] as const
export const ROOM_AGE_GROUPS = ['child', 'teen', 'youth', 'adult', 'mixed'] as const
export const ROOM_REGISTRATION_TYPES = [
  'participant',
  'speaker',
  'guest',
  'senior_friend',
  'volunteer',
] as const
export const ROOM_CATEGORIES = ['any', ...ROOM_REGISTRATION_TYPES] as const
export const ROOM_STATUSES = ['active', 'closed'] as const

export type RoomGender = (typeof ROOM_GENDERS)[number]
export type RoomAgeGroup = (typeof ROOM_AGE_GROUPS)[number]
export type RoomRegistrationType = (typeof ROOM_REGISTRATION_TYPES)[number]
export type RoomCategory = (typeof ROOM_CATEGORIES)[number]

export interface RoomEligibilityShape {
  gender?: string | null
  age_group?: string | null
  participant_category?: string | null
  participant_categories?: unknown
}

export interface RoomPersonShape {
  gender?: string | null
  age_group?: string | null
  date_of_birth?: string | null
  participant_category?: string | null
  extra_categories?: unknown
}

function categoryList(value: unknown): string[] {
  let source: unknown = value
  if (typeof source === 'string' && source.trim()) {
    try {
      source = JSON.parse(source)
    } catch {
      source = [source]
    }
  }
  if (!Array.isArray(source)) return []
  const out: string[] = []
  for (const entry of source) {
    const tag = typeof entry === 'string' ? entry.trim() : ''
    if (
      tag &&
      (ROOM_REGISTRATION_TYPES as readonly string[]).includes(tag) &&
      !out.includes(tag)
    ) {
      out.push(tag)
    }
  }
  return out
}

/**
 * Normalise a room's allowed registration types. Empty means "any type";
 * legacy single participant_category is honoured only when the new list is
 * absent (older clients / rows).
 */
export function normalizeRoomParticipantCategories(
  value: unknown,
  legacy?: unknown,
): RoomRegistrationType[] {
  if (value !== undefined && value !== null)
    return categoryList(value) as RoomRegistrationType[]
  const fallback = categoryList(legacy ? [legacy] : [])
  return fallback as RoomRegistrationType[]
}

export function roomRegistrationTypeLabels(value: unknown, legacy?: unknown): string {
  const list = normalizeRoomParticipantCategories(value, legacy)
  return list.length > 0 ? list.join(', ') : 'any'
}

export function roomEligibilityIssues(input: {
  room: RoomEligibilityShape
  person: RoomPersonShape
  at?: string | Date
}): string[] {
  const { room, person, at = new Date() } = input
  const issues: string[] = []
  const roomGender = String(room.gender ?? 'mixed')
  if (roomGender !== 'mixed') {
    const personGender = String(person.gender ?? '').trim()
    if (!personGender) issues.push(`Gender not recorded (room requires ${roomGender})`)
    else if (personGender !== roomGender)
      issues.push(`Gender is ${personGender} (room requires ${roomGender})`)
  }
  const roomAge = String(room.age_group ?? 'mixed')
  if (roomAge !== 'mixed') {
    const effective = effectiveAgeGroup(person.date_of_birth, person.age_group, at)
    if (effective !== roomAge)
      issues.push(`Age group is ${effective} (room requires ${roomAge})`)
  }
  const allowed = normalizeRoomParticipantCategories(
    room.participant_categories,
    room.participant_category,
  )
  if (allowed.length > 0) {
    const personCategories = new Set<string>()
    const primary = String(person.participant_category ?? '').trim()
    if (primary && primary !== 'any') personCategories.add(primary)
    for (const tag of categoryList(person.extra_categories)) personCategories.add(tag)
    const matched = allowed.some((tag) => personCategories.has(tag))
    if (!matched) {
      const personLabel =
        personCategories.size > 0 ? [...personCategories].join(', ') : 'none'
      issues.push(
        `Registration type is ${personLabel} (room allows ${allowed.join(' or ')})`,
      )
    }
  }
  return issues
}
