/**
 * Registration identity matching (public event form).
 *
 * The event form collects surname, first name, phone and email. A stored
 * person is recognised when the surname matches plus at least one contact
 * channel (phone or email) — "at least two records match", surname-anchored,
 * because first names duplicate too much to anchor on. Pure functions only:
 * the server route fetches the candidates, these decide.
 */

export interface IdentityContact {
  surname: string
  firstName: string
  phone: string
  email: string
}

export interface IdentityCandidate {
  id: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  email: string | null
  gender?: string | null
}

export type IdentityMatch =
  | { status: 'none' }
  | { status: 'one'; person: IdentityCandidate }
  | { status: 'many'; people: IdentityCandidate[] }

/** Lowercase + trim + collapse inner space: the only surname equality used. */
export function normalizeSurname(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Digits only — phone equality ignores formatting, spaces and leading +. */
export function normalizePhoneDigits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '')
}

/** Lowercase + trim email equality. */
export function normalizeEmail(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .trim()
}

/**
 * Decide a match over pre-fetched candidates. Surname must match (exact on
 * the normalized form) plus the normalized phone or the normalized email.
 * Several surname+contact hits collapse to one only when exactly one of
 * them also matches the first name — data duplicates stay ambiguous rather
 * than linking the wrong record.
 */
export function matchIdentityPerson(
  candidates: IdentityCandidate[],
  contact: IdentityContact,
): IdentityMatch {
  const surname = normalizeSurname(contact.surname)
  const phone = normalizePhoneDigits(contact.phone)
  const email = normalizeEmail(contact.email)
  if (surname === '') return { status: 'none' }
  const hits = candidates.filter((row) => {
    if (normalizeSurname(row.last_name) !== surname) return false
    const phoneHit = phone !== '' && normalizePhoneDigits(row.phone) === phone
    const emailHit = email !== '' && normalizeEmail(row.email) === email
    return phoneHit || emailHit
  })
  if (hits.length === 0) return { status: 'none' }
  if (hits.length === 1) {
    // Sibling guard (Dec 2026): one surname+contact hit whose first name
    // is a DIFFERENT name belongs to a relative sharing the contact
    // (family email/phone) — linking it books one sibling under another's
    // record. Exact-or-contained first names still link (nicknames).
    const only = hits[0]!
    const candidateFirst = normalizeSurname(only.first_name ?? '')
    const wantedFirst = normalizeSurname(contact.firstName)
    if (
      wantedFirst !== '' &&
      candidateFirst !== '' &&
      candidateFirst !== wantedFirst &&
      !candidateFirst.includes(wantedFirst) &&
      !wantedFirst.includes(candidateFirst)
    ) {
      return { status: 'many', people: hits }
    }
    return { status: 'one', person: only }
  }
  const firstName = normalizeSurname(contact.firstName)
  const named =
    firstName === ''
      ? []
      : hits.filter((row) => normalizeSurname(row.first_name) === firstName)
  if (named.length === 1) return { status: 'one', person: named[0]! }
  return { status: 'many', people: hits }
}

/**
 * Which channels the caller supplied well enough to match on. The form
 * always requires an email, so this is only false for a surname-only
 * submission — which matches nothing by design (a partial probe learns
 * nothing).
 */
export function hasMatchableContact(contact: IdentityContact): boolean {
  return (
    normalizeSurname(contact.surname) !== '' &&
    (normalizePhoneDigits(contact.phone) !== '' || normalizeEmail(contact.email) !== '')
  )
}
