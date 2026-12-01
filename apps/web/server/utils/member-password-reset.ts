import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Member password reset / account-claim helpers (AFC-1314 item 2, parent
 * AFC-1296; CTO build-vs-buy: portal-owned routes, not Directus native
 * /api/auth/password/request — production Directus mail is unconfirmed and
 * the member UX stays on the portal, ADR-0014).
 *
 * TOKEN STORAGE — the brief allowed "salted sha256 or HMAC per the
 * hashOtpCode pattern" (utils/member-otp.ts). A per-row salted sha256 is
 * impossible here, and the reason is structural: the OTP verify path looks
 * the row up by phone_hash and only then compares the salted code hash, but
 * a reset token has no second lookup key — the token IS the only thing the
 * reset page presents. A per-row salt would force an O(rows) scan to find
 * the row, which is timing-unsafe and unbounded. So the stored form is
 * HMAC-SHA256(pepper, token), the brief's stated alternative: deterministic
 * for lookup, keyed so a database read yields no usable token, and the key
 * is the existing server-only sessionSecret — no new deploy secret. A
 * rotation of sessionSecret invalidates outstanding links; their lifetime
 * is <= 60 minutes, so that is the whole exposure.
 *
 * ENUMERATION RESISTANCE — the request path (api/auth/member-password/
 * request.post.ts) answers one identical generic ack whether the email is
 * unknown, known, malformed, throttled, or the send failed — same body AND
 * same status, mirroring the fail-closed ack in api/auth/member-otp/
 * request.post.ts. Nothing here logs an email or a token.
 *
 * SESSION NOTE (accepted risk, v1): the sealed session cookie is stateless,
 * so an existing cookie stays valid up to its 8h ceiling after a reset —
 * same bound as the AFC-482 S5 session rule; no cookie-revocation machinery
 * in v1. Recorded in the reset route header too.
 */

/** 32 bytes of platform CSPRNG, base64url (43 chars, URL-safe as-is). */
export const MEMBER_PASSWORD_RESET_TOKEN_BYTES = 32

/** F1-style bound: a link is valid for at most 60 minutes after issue. */
export const MEMBER_PASSWORD_RESET_EXPIRY_MINUTES = 60

/** Password bounds, parity with the membership form schema. */
export const MEMBER_PASSWORD_MIN_LENGTH = 8
export const MEMBER_PASSWORD_MAX_LENGTH = 128

/** Enumeration-resistant request response: identical on every path. */
export const MEMBER_PASSWORD_RESET_REQUEST_ACK =
  'If this email belongs to a member you will receive a set-password link shortly'

/**
 * Availability signal, never an existence oracle: the same message and 503
 * for every input when the mail path (or its link/key config) is absent.
 */
export const MEMBER_PASSWORD_RESET_UNAVAILABLE =
  'Member password reset is not available on this deployment yet. Contact the church office.'

/**
 * The No Access role a member login carries (mirrors the literal in
 * membership.post.ts ensureMemberUser): a member's own Directus account
 * reads nothing; the member portal serves through the server token.
 */
export const MEMBER_NO_ACCESS_ROLE = 'b9f6ca03-313f-533d-9315-851744a4b21d'

/**
 * Trim + lowercase, exactly like the private normalizeEmail in
 * membership.post.ts (kept as a twin because route files do not import from
 * route files; the membership schema lowercases via this same shape).
 */
export function normalizeMemberEmail(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

/**
 * A people row that may hold a member login: person_type member, or a
 * child/youth/member membership_status. Visitors are excluded — the
 * branch-assisted guardian rows are not portal accounts.
 */
export function isMemberPersonRow(row: {
  person_type: string | null
  membership_status: string | null
}): boolean {
  if (row.person_type === 'member') return true
  return ['child', 'youth', 'member'].includes(row.membership_status ?? '')
}

/** HMAC-SHA256(pepper, token): the only form a token is ever stored in. */
export function hashMemberResetToken(token: string, pepper: string): string {
  return createHmac('sha256', pepper).update(token).digest('hex')
}

/**
 * Constant-time comparison for the presented token hash. Length is fixed by
 * the hex digest, so no length oracle is introduced (otpHashesEqual twin).
 */
export function memberResetHashesEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

/** A 32-byte token from the platform CSPRNG. Never logged, never stored. */
export function randomMemberResetToken(): string {
  return randomBytes(MEMBER_PASSWORD_RESET_TOKEN_BYTES).toString('base64url')
}
