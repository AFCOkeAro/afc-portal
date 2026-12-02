import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Signed speaker-registration links (board direction 2026-12-02).
 *
 * Speakers register privately, without a membership form, through a link the
 * programme team shares. The link is signed with the existing server-only
 * session secret (no new deploy secret): `HMAC-SHA256(sessionSecret,
 * "speaker:<event id>")`, truncated to 32 base64url characters. The event id,
 * not the slug, is the signed key, so renaming the slug does not invalidate a
 * link that is already in a speaker's inbox.
 *
 * Verification is constant-time and fails closed when the secret is missing.
 */
export function signSpeakerLink(eventId: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`speaker:${eventId}`)
    .digest('base64url')
    .slice(0, 32)
}

export function verifySpeakerLink(
  eventId: string,
  token: string,
  secret: string,
): boolean {
  if (!secret || !token) return false
  const expected = signSpeakerLink(eventId, secret)
  const given = Buffer.from(token)
  const want = Buffer.from(expected)
  if (given.length !== want.length) return false
  return timingSafeEqual(given, want)
}
