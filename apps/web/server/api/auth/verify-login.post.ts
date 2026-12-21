import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'
import { z } from 'zod'
import type { AuthSession } from '@afc/shared'
import { directusSession } from './login.post'
import { verifyLoginEmailChallenge } from '../../utils/login-verification'
import { loadProfileStatusForPerson } from '../../utils/login-profile-status'
import { clearPortalSession, writeSession } from '../../utils/session'
import {
  checkPublicRateLimit,
  evictExpiredPublicRateLimitBuckets,
  resolveRateLimitKey,
} from '../../utils/public-rate-limit'

/**
 * POST /api/auth/verify-login
 *
 * Completes the required login email verification step. The account password
 * is checked again (only the hash of the email code is ever stored), the
 * one-time challenge is consumed, directus_users.email_verified_at (and the
 * linked person's email_verified_at when the address matches) is stamped,
 * and the sealed portal session is issued.
 *
 * Body: { email, password, challenge_id, code }. The code is a 6-digit
 * CSPRNG value emailed by /api/auth/login; challenges expire in 15 minutes,
 * are single-use and lock after 5 failed attempts.
 */
const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
  challenge_id: z.string().uuid('That verification code has expired'),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your email'),
})

const LOGIN_VERIFY_MAX_PER_IP = 30
const LOGIN_VERIFY_MAX_PER_EMAIL = 12

let verifyRequestsSinceEviction = 0

function rateLimited(event: H3Event, retryAfterMs: number): never {
  setResponseHeader(event, 'retry-after', Math.max(1, Math.ceil(retryAfterMs / 1000)))
  throw createError({
    statusCode: 429,
    statusMessage: 'Too many verification attempts. Try again shortly.',
    data: { code: 'login_rate_limited', retryAfterMs },
  })
}

export default defineEventHandler(async (event) => {
  const headers = event.node.req.headers as Record<string, string | string[] | undefined>
  const socket = event.node.req.socket?.remoteAddress

  verifyRequestsSinceEviction += 1
  if (verifyRequestsSinceEviction >= 100) {
    verifyRequestsSinceEviction = 0
    evictExpiredPublicRateLimitBuckets()
  }

  const ipLimit = checkPublicRateLimit(
    resolveRateLimitKey(headers, socket, 'login-verify-ip'),
    Date.now(),
    { maxRequests: LOGIN_VERIFY_MAX_PER_IP },
  )
  if (!ipLimit.allowed) rateLimited(event, ipLimit.retryAfterMs)

  await clearPortalSession(event)

  const raw = (await readBody(event).catch(() => ({}))) as Record<string, unknown>
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: parsed.error.issues[0]?.message ?? 'Check the verification code',
      data: { code: 'invalid_verification_request' },
    })
  }
  const credentials = parsed.data

  const emailLimit = checkPublicRateLimit(
    `login-verify-email:${createHash('sha256')
      .update(credentials.email.trim().toLowerCase())
      .digest('hex')}`,
    Date.now(),
    { maxRequests: LOGIN_VERIFY_MAX_PER_EMAIL },
  )
  if (!emailLimit.allowed) rateLimited(event, emailLimit.retryAfterMs)

  const { accessToken, refreshToken, user } = await directusSession(event, {
    email: credentials.email,
    password: credentials.password,
  })

  await verifyLoginEmailChallenge(event, {
    challengeId: credentials.challenge_id,
    userId: user.id,
    email: user.email,
    code: credentials.code,
    personId: user.personId,
  })

  const now = new Date()
  const session: AuthSession = {
    user,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  }
  await writeSession(event, { accessToken, refreshToken, session })
  const profileStatus = await loadProfileStatusForPerson(event, user.personId)
  return { ...session, profile_status: profileStatus }
})
