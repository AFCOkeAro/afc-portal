/**
 * Profile completeness and annual verification.
 *
 * The owner's rule (2026-12-02): a member cannot submit a membership or an
 * event registration until the record carries a complete address, and a member
 * whose record is missing a required field is asked to finish it before using
 * the member portal. The same rule drives the yearly "is this still correct?"
 * check.
 *
 * Keep the required-field list here rather than in each route: the member
 * portal, the public membership route, the public event route and the staff
 * group route must agree on what "complete" means, or a member can be blocked
 * in one place and allowed in another.
 */

export interface ProfileFieldIssue {
  key: string
  label: string
}

export interface ProfileStatus {
  complete: boolean
  missing_fields: ProfileFieldIssue[]
  verification_due: boolean
  needs_update: boolean
}

/**
 * Fields a member record must carry. Bus stop and landmark stay optional:
 * they help a driver find a house, but many members do not know them and the
 * postal address is still identifiable without them.
 */
export const REQUIRED_PROFILE_FIELDS = [
  { key: 'first_name', label: 'First name' },
  { key: 'last_name', label: 'Last name' },
  { key: 'gender', label: 'Gender' },
  { key: 'date_of_birth', label: 'Date of birth' },
  { key: 'phone', label: 'Phone number' },
  { key: 'email', label: 'Email address' },
  { key: 'address_house_number', label: 'House number' },
  { key: 'address_street', label: 'Street' },
  { key: 'address_lga', label: 'LGA' },
  { key: 'address_city', label: 'City / town' },
  { key: 'address_state', label: 'State' },
  { key: 'address_country', label: 'Country' },
] as const

/** Trimmed text; null/undefined/whitespace all count as missing. */
function present(value: unknown): boolean {
  if (value === null || value === undefined) return false
  return String(value).trim().length > 0
}

export interface ProfileCompletenessOptions {
  /** Email is optional for public event registration (phone is the identity). */
  requireEmail?: boolean
}

/** The required fields that are not filled on this row. */
export function missingProfileFields(
  row: Record<string, unknown>,
  options: ProfileCompletenessOptions = {},
): ProfileFieldIssue[] {
  const requireEmail = options.requireEmail !== false
  return REQUIRED_PROFILE_FIELDS.filter((field) => {
    if (!requireEmail && field.key === 'email') return false
    return !present(row[field.key])
  }).map((field) => ({ ...field }))
}

export function isProfileComplete(
  row: Record<string, unknown>,
  options: ProfileCompletenessOptions = {},
): boolean {
  return missingProfileFields(row, options).length === 0
}

/** One status shape for login, /api/auth/me and member self-service. */
export function profileStatusForRow(
  row: Record<string, unknown>,
  now: number = Date.now(),
): ProfileStatus {
  const missing = missingProfileFields(row)
  const verificationDue = isProfileVerificationDue(
    row.profile_verified_at as string | null | undefined,
    now,
  )
  return {
    complete: missing.length === 0,
    missing_fields: missing,
    verification_due: verificationDue,
    needs_update: missing.length > 0 || verificationDue,
  }
}

/** The two dates a registration can be read from. */
export interface JoinDateRow {
  member_since: unknown
  created_at?: unknown
}

/**
 * The date a row counts as registered: the member's own join date when the
 * record carries one, else the day the record was created. Powers the
 * dashboard "new registrations" lists and the people-directory Recent sort
 * from one rule, so both surfaces agree on what "new" means.
 */
export function joinDateOf(row: JoinDateRow): string | null {
  const memberSince =
    typeof row.member_since === 'string' ? row.member_since.trim().slice(0, 10) : ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(memberSince)) return memberSince
  const created =
    typeof row.created_at === 'string' ? row.created_at.trim().slice(0, 10) : ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(created)) return created
  return null
}

/**
 * A member confirms the record once a year. Null means "never confirmed", so
 * every existing member is asked once on the first sign-in after this ships.
 */
export function isProfileVerificationDue(
  verifiedAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!verifiedAt) return true
  const verified = Date.parse(verifiedAt)
  if (Number.isNaN(verified)) return true
  const next = new Date(verified)
  next.setUTCFullYear(next.getUTCFullYear() + 1)
  return now >= next.getTime()
}

/**
 * Keys whose next value actually differs from the stored row.
 *
 * Empty (null/undefined/whitespace-only) counts as equal to empty, so
 * clearing a field to blank and leaving it blank are the same "no change".
 * Everything else compares as trimmed text. The membership intake and the
 * member self-service routes overwrite with the submitted values and raise
 * the office review flag only for keys listed here — a submit that changes
 * nothing verifies without queueing work.
 */
export function diffProfileUpdates(
  existing: Record<string, unknown>,
  next: Record<string, unknown>,
  keys: readonly string[],
): string[] {
  return Object.keys(diffProfileSnapshot(existing, next, keys))
}

/**
 * Before/after snapshot for the changed keys: `{ field: { from, to } }`.
 * Captured BEFORE the overwrite write so the review task can render
 * was-vs-now and decline can restore the `from` side. Values ride through
 * as stored (JSONB-safe primitives); comparison follows diffProfileUpdates
 * exactly — one rule, one implementation.
 */
export function diffProfileSnapshot(
  existing: Record<string, unknown>,
  next: Record<string, unknown>,
  keys: readonly string[],
): Record<string, { from: unknown; to: unknown }> {
  const empty = (value: unknown): boolean =>
    value === null || value === undefined || String(value).trim() === ''
  const snapshot: Record<string, { from: unknown; to: unknown }> = {}
  for (const key of keys) {
    const before = existing[key] ?? null
    const after = next[key] ?? null
    if (empty(before) && empty(after)) continue
    if (String(before ?? '').trim() === String(after ?? '').trim()) continue
    snapshot[key] = { from: before, to: after }
  }
  return snapshot
}
