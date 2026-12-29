import { createHash } from 'node:crypto'

/**
 * Failed-send resend decisions (comms history UI).
 *
 * A failed row may be retried exactly where it failed: the same channel, the
 * same contact, never redirected. Only ticket sends are replayable — the
 * registration row carries every input the original send needed (recipient,
 * template, ticket), so the retry is a re-run, not a reconstruction.
 * Campaign, invite, welcome and birthday rows have no stored send inputs,
 * so they fail closed with a named reason instead of an invented message.
 *
 * Suppression re-check: the row's stored contact hash plus the deterministic
 * hashes below cover every writer this repo ships (digits hash from the
 * registration consent path, lowercased-email hash for email senders). A hit
 * on the row's channel or the 'all' channel refuses the resend. Writers that
 * invent a new hash scheme must add it here, or the check silently passes.
 */

export type ResendRefusalCode =
  | 'not_failed'
  | 'resend_not_supported'
  | 'no_matching_registration'
  | 'registration_cancelled'
  | 'opted_out'
  | 'already_sent'

export interface ResendEligibility {
  ok: boolean
  code: ResendRefusalCode | null
  message: string | null
}

export function resolveResendEligibility(input: {
  /** Row status; only failed rows are retryable. */
  status: string | null
  /** Whether the row ties to an event registration (ticket path). */
  hasRegistration: boolean
  /** Registration still an active seat (not cancelled / no-show). */
  registrationActive: boolean
  /** Ticket marker already set after the failure (sent meanwhile). */
  alreadySent: boolean
  /** A suppression now covers this contact + channel. */
  suppressed: boolean
}): ResendEligibility {
  if (input.status !== 'failed') {
    return { ok: false, code: 'not_failed', message: 'Only failed sends can be retried' }
  }
  if (!input.hasRegistration) {
    return {
      ok: false,
      code: 'resend_not_supported',
      message: 'Only ticket sends can be retried from history right now',
    }
  }
  if (!input.registrationActive) {
    return {
      ok: false,
      code: 'registration_cancelled',
      message: 'The registration is no longer active',
    }
  }
  if (input.suppressed) {
    return {
      ok: false,
      code: 'opted_out',
      message: 'This contact has opted out since the send failed',
    }
  }
  if (input.alreadySent) {
    return {
      ok: false,
      code: 'already_sent',
      message: 'The ticket has been sent since the failure',
    }
  }
  return { ok: true, code: null, message: null }
}

/** Contact form with cosmetic separators stripped (same rule as the
 * registration consent writer: spaces, dashes, parens, dots). */
export function canonicalContactDigits(contact: string): string {
  return String(contact ?? '')
    .trim()
    .replace(/[\s\-().]+/g, '')
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/**
 * Candidate suppression hashes for a contact value: exactly the shapes this
 * repo's writers store (as-typed digits form from the registration consent
 * path, lowercased email form). Callers should also include the row's stored
 * contact_hash, which covers whichever scheme originally logged it. No
 * cross-spelling normalization is attempted — an 080… number and its +234…
 * twin hash differently everywhere in this codebase, and inventing a mapping
 * here would certify matches no writer could have produced.
 */
export function suppressionHashesFor(contact: string): string[] {
  const out = new Set<string>()
  const phone = canonicalContactDigits(contact)
  if (/^[+\d][\d]*$/.test(phone) && phone.replace(/\D/g, '').length >= 7) {
    out.add(`sha256:${sha256Hex(phone)}`)
  }
  const email = String(contact ?? '')
    .trim()
    .toLowerCase()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    out.add(`sha256:${sha256Hex(email)}`)
  }
  return [...out]
}

/** True when a history-row contact names the given registration contact. */
export function contactMatchesRegistration(
  contact: string,
  registration: { email?: string | null; phone?: string | null },
): boolean {
  const want = String(contact ?? '').trim()
  if (!want) return false
  if (want.includes('@')) {
    return (
      typeof registration.email === 'string' &&
      registration.email.trim().toLowerCase() === want.toLowerCase()
    )
  }
  const wantDigits = canonicalContactDigits(want)
  const haveDigits = canonicalContactDigits(registration.phone ?? '')
  if (!wantDigits || !haveDigits) return false
  if (wantDigits === haveDigits) return true
  // National vs international spellings of the same line (+234… vs 080…).
  return (
    wantDigits.length >= 10 &&
    haveDigits.length >= 10 &&
    wantDigits.slice(-10) === haveDigits.slice(-10)
  )
}
