/**
 * Email confirm links (stateless HMAC tokens, 30 days).
 *
 * The welcome email carries a one-click confirm link; clicking it stamps
 * `people.email_verified_at`. No table: the token is
 * base64url(payload).base64url(signature) where the payload is
 * `personId.email.expiresAt` and the signature is HMAC(sessionSecret).
 * A sessionSecret rotation invalidates outstanding links — the owner
 * simply sends the welcome mail again.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const CONFIRM_TTL_MS = 30 * 24 * 3600 * 1000

function b64urlEncode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url')
}

function b64urlDecode(value: string): string | null {
  try {
    return Buffer.from(value, 'base64url').toString('utf8')
  } catch {
    return null
  }
}

/** Mint a confirm token for this person + email address. */
export function signEmailConfirmToken(
  secret: string,
  personId: string,
  email: string,
): string {
  // JSON payload: the email itself may contain dots, so no delimiter split.
  const payload = JSON.stringify([
    personId,
    email.toLowerCase().trim(),
    Date.now() + CONFIRM_TTL_MS,
  ])
  const sig = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${b64urlEncode(payload)}.${sig}`
}

/** Verify a confirm token. Returns the person + email, or null. */
export function verifyEmailConfirmToken(
  secret: string,
  token: string,
): { personId: string; email: string } | null {
  const dot = token.lastIndexOf('.')
  if (dot < 1) return null
  const payload = b64urlDecode(token.slice(0, dot))
  const sig = token.slice(dot + 1)
  if (!payload || !sig) return null
  const expected = createHmac('sha256', secret).update(payload).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return null
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) return null
  const [personId, email, expiresAt] = parsed as [unknown, unknown, unknown]
  if (typeof personId !== 'string' || personId === '') return null
  if (typeof email !== 'string' || email === '') return null
  if (typeof expiresAt !== 'number' || Date.now() > expiresAt) return null
  return { personId, email }
}

export const EMAIL_CONFIRM_TTL_MS = CONFIRM_TTL_MS
