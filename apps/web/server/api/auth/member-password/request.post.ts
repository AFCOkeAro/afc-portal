import { createHash } from 'node:crypto'
import {
  MEMBER_PASSWORD_RESET_EXPIRY_MINUTES,
  MEMBER_PASSWORD_RESET_REQUEST_ACK,
  MEMBER_PASSWORD_RESET_UNAVAILABLE,
  hashMemberResetToken,
  isMemberPersonRow,
  normalizeMemberEmail,
  randomMemberResetToken,
} from '../../../utils/member-password-reset'
import {
  memberMailTransportConfigured,
  sendMemberPasswordResetEmail,
} from '../../../utils/member-mail'
import {
  checkPublicRateLimit,
  resolveRateLimitKey,
} from '../../../utils/public-rate-limit'
import { directusFetch } from '../../../utils/directus'

/**
 * POST /api/auth/member-password/request — ask for a member set-password
 * link (AFC-1314 item 2, parent AFC-1296; ADR-0014). Portal-owned by CTO
 * decision, NOT Directus native /api/auth/password/request.
 *
 * ORDER OF OPERATIONS (load-bearing, mirrored by
 * tests/web/member-password-reset.contract.mjs):
 *   (i)   Availability gate FIRST, before the body is read: when SMTP (or
 *         the link/key config) is absent, every input — known or unknown —
 *         gets the SAME 503 and message. An availability signal, never an
 *         existence oracle. siteUrl and sessionSecret (the HMAC key) are
 *         folded into the same gate: without them no link can be built or
 *         verified, and a missing knob is a deployment fault, not an
 *         input-dependent outcome.
 *   (ii)  Normalize the email like membership.post.ts. Malformed input
 *         returns the ack, not a 400 (the member-otp request mirror).
 *   (iii) Rate-limit per IP and per email through public-rate-limit (the
 *         per-IP key keeps the CDN-attested discipline, its own bucket
 *         prefix). Over the limit returns the ack — a distinct 429 would
 *         tell an attacker which address is real once throttling begins.
 *   (iv)  Look up a people row by email that is a real member
 *         (person_type member or membership_status child/youth/member;
 *         visitors excluded). Lookup failure fails closed to the ack.
 *   (v)   ALWAYS the identical generic ack — same body, same status —
 *         whether the email is unknown, known, throttled, or the send
 *         failed. When a member row exists: mint a 32-byte CSPRNG
 *         base64url token, store ONLY HMAC-sha256(sessionSecret, token) +
 *         person + expires_at (<= 60 min) + used_at NULL, then send the
 *         email (utils/member-mail.ts, link ${siteUrl}/member/reset?token=…).
 *
 * No PII is logged, and the token value exists only in this request's
 * memory and the emailed link — never in a log, never in the table.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  const siteUrl = String(config.siteUrl ?? '').replace(/\/+$/, '')
  const pepper = String(config.sessionSecret ?? '')

  // (i) Availability gate: identical for every input, before any body read.
  if (!serverToken || !memberMailTransportConfigured() || !siteUrl || !pepper) {
    throw createError({
      statusCode: 503,
      statusMessage: MEMBER_PASSWORD_RESET_UNAVAILABLE,
      data: { code: 'member_reset_unavailable' },
    })
  }

  // (ii) Email only. Malformed input gets the ack, like member-otp.
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const email = normalizeMemberEmail(body.email)
  if (!email || !email.includes('@') || email.length > 255) {
    return { message: MEMBER_PASSWORD_RESET_REQUEST_ACK }
  }

  // (iii) Per-IP + per-email buckets. Both count the attempt; either cap
  // fails to the ack, never a distinguishable throttle response.
  const ipKey = resolveRateLimitKey(
    event.node.req.headers as Record<string, string | string[] | undefined>,
    event.node.req.socket?.remoteAddress,
    'member-reset-ip',
  )
  const emailKey = `member-reset-email:${createHash('sha256').update(email).digest('hex')}`
  const ipLimit = checkPublicRateLimit(ipKey)
  const emailLimit = checkPublicRateLimit(emailKey)
  if (!ipLimit.allowed || !emailLimit.allowed) {
    return { message: MEMBER_PASSWORD_RESET_REQUEST_ACK }
  }

  // (iv) Member lookup. _icontains to catch stored case variants, then an
  // exact normalized match in code (membership.post.ts findPeople mirror);
  // a substring match without the exact match sends nothing.
  interface MemberPersonRow {
    id: string
    first_name: string | null
    last_name: string | null
    email: string | null
    person_type: string | null
    membership_status: string | null
  }
  let person: MemberPersonRow | null
  try {
    const rows = await directusFetch<{ data: MemberPersonRow[] }>(
      event,
      '/items/people',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ email: { _icontains: email } }),
          fields: 'id,first_name,last_name,email,person_type,membership_status',
          limit: 20,
        },
      },
    )
    person =
      (rows.data ?? []).find(
        (row) => normalizeMemberEmail(row.email) === email && isMemberPersonRow(row),
      ) ?? null
  } catch {
    return { message: MEMBER_PASSWORD_RESET_REQUEST_ACK }
  }
  if (!person) {
    return { message: MEMBER_PASSWORD_RESET_REQUEST_ACK }
  }

  // One live token per person. Prune this person's prior rows before minting
  // so the table cannot grow without bound and an older link cannot be replayed
  // after a newer request. A prune failure is not an existence oracle: the
  // insert below still fails closed to the generic ack if the table is down.
  try {
    await directusFetch(event, '/items/member_password_reset_tokens', {
      method: 'DELETE',
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({ person: { _eq: person.id } }),
      },
    })
  } catch {
    // Ignore: the insert is the authoritative availability signal.
  }

  // (v) Mint, store the keyed hash only, then send. Every failure below
  // still answers the ack — delivery state is not observable from outside.
  const token = randomMemberResetToken()
  const tokenHash = hashMemberResetToken(token, pepper)
  const requestedAt = new Date()
  const expiresAt = new Date(
    requestedAt.getTime() + MEMBER_PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000,
  )
  try {
    await directusFetch(event, '/items/member_password_reset_tokens', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        person: person.id,
        token_hash: tokenHash,
        requested_at: requestedAt.toISOString(),
        expires_at: expiresAt.toISOString(),
      },
    })
  } catch {
    return { message: MEMBER_PASSWORD_RESET_REQUEST_ACK }
  }

  try {
    await sendMemberPasswordResetEmail(event, {
      to: email,
      firstName: person.first_name ?? '',
      resetUrl: `${siteUrl}/member/reset?token=${token}`,
    })
  } catch {
    return { message: MEMBER_PASSWORD_RESET_REQUEST_ACK }
  }

  return { message: MEMBER_PASSWORD_RESET_REQUEST_ACK }
})
