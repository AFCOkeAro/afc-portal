import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'
import { sendLoginVerificationCodeEmail } from './member-mail'

/**
 * Login email verification (board request Dec 2026).
 *
 * Both member and staff sign-ins must prove control of the account email
 * address on the next login. The password check authenticates the account
 * first; when directus_users.email_verified_at is empty a one-time 6-digit
 * code is emailed and the session is issued only after that code is verified.
 * Challenges store salted hashes only, expire in 15 minutes, are single-use
 * and lock after 5 attempts.
 */
export const LOGIN_VERIFICATION_CODE_DIGITS = 6
export const LOGIN_VERIFICATION_EXPIRY_MINUTES = 15
export const LOGIN_VERIFICATION_MAX_ATTEMPTS = 5

export interface LoginVerificationChallenge {
  id: string
  email: string
  expiresAt: string
}

interface VerificationRow {
  id: string
  user_id: string
  email: string
  code_hash: string
  code_salt: string
  requested_at: string
  expires_at: string
  attempt_count: number
  consumed_at: string | null
}

async function adminToken(event: H3Event): Promise<string> {
  const server = String(useRuntimeConfig(event).directusServerToken ?? '')
  try {
    return await directusAdminToken(event)
  } catch {
    if (!server) {
      throw createError({
        statusCode: 503,
        statusMessage: 'Login email verification is not configured',
        data: { code: 'login_verification_unavailable' },
      })
    }
    return server
  }
}

function normalizeEmail(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

export function hashLoginVerificationCode(
  code: string,
  salt: string,
  pepper: string,
): string {
  return createHash('sha256').update(`${pepper}:${salt}:${code}`).digest('hex')
}

function throwInvalidCode(): never {
  throw createError({
    statusCode: 401,
    statusMessage: 'That verification code is not valid or has expired',
    data: { code: 'invalid_verification_code' },
  })
}

export async function isUserEmailVerified(
  event: H3Event,
  userId: string,
): Promise<boolean> {
  const token = await adminToken(event)
  const res = await directusFetch<{
    data: { id: string; email_verified_at?: string | null } | null
  }>(event, `/users/${encodeURIComponent(userId)}`, {
    accessToken: token,
    query: { fields: 'id,email_verified_at' },
  }).catch(() => ({ data: null }))
  const value = res.data?.email_verified_at
  return typeof value === 'string' && value.trim() !== ''
}

export async function issueLoginEmailChallenge(
  event: H3Event,
  input: {
    userId: string
    email: string
    firstName?: string | null
    requestIpHash?: string | null
  },
): Promise<LoginVerificationChallenge> {
  const config = useRuntimeConfig(event)
  const pepper = String(config.sessionSecret ?? '')
  if (!pepper) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Login email verification is not configured',
      data: { code: 'login_verification_unavailable' },
    })
  }
  const email = normalizeEmail(input.email)
  if (!email) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This account has no email address to verify',
      data: { code: 'login_email_missing' },
    })
  }
  const token = await adminToken(event)
  const code = String(randomInt(0, 10 ** LOGIN_VERIFICATION_CODE_DIGITS)).padStart(
    LOGIN_VERIFICATION_CODE_DIGITS,
    '0',
  )
  const salt = randomBytes(16).toString('hex')
  const requestedAt = new Date()
  const expiresAt = new Date(
    requestedAt.getTime() + LOGIN_VERIFICATION_EXPIRY_MINUTES * 60 * 1000,
  )
  const created = await directusFetch<{ data: { id: string } }>(
    event,
    '/items/login_email_verifications',
    {
      method: 'POST',
      accessToken: token,
      body: {
        user_id: input.userId,
        email,
        code_hash: hashLoginVerificationCode(code, salt, pepper),
        code_salt: salt,
        requested_at: requestedAt.toISOString(),
        expires_at: expiresAt.toISOString(),
        request_ip_hash: input.requestIpHash ?? null,
      },
    },
  )
  const id = String(created.data.id)
  try {
    await sendLoginVerificationCodeEmail(event, {
      to: email,
      firstName: String(input.firstName ?? ''),
      code,
    })
  } catch {
    await directusFetch(event, `/items/login_email_verifications/${id}`, {
      method: 'PATCH',
      accessToken: token,
      body: { consumed_at: new Date().toISOString() },
    }).catch(() => null)
    throw createError({
      statusCode: 503,
      statusMessage:
        'We could not send the verification email right now. Try again shortly or ask the church office.',
      data: { code: 'login_verification_mail_unavailable' },
    })
  }
  return { id, email, expiresAt: expiresAt.toISOString() }
}

export async function verifyLoginEmailChallenge(
  event: H3Event,
  input: {
    challengeId: string
    userId: string
    email: string
    code: string
    personId?: string | null
  },
): Promise<{ verifiedAt: string }> {
  const config = useRuntimeConfig(event)
  const pepper = String(config.sessionSecret ?? '')
  if (!pepper) throwInvalidCode()
  const token = await adminToken(event)
  const row = await directusFetch<{ data: VerificationRow | null }>(
    event,
    `/items/login_email_verifications/${encodeURIComponent(input.challengeId)}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,user_id,email,code_hash,code_salt,requested_at,expires_at,attempt_count,consumed_at',
      },
    },
  )
    .then((res) => res.data ?? null)
    .catch(() => null)
  if (
    !row ||
    String(row.user_id) !== String(input.userId) ||
    normalizeEmail(row.email) !== normalizeEmail(input.email) ||
    row.consumed_at !== null ||
    Date.parse(row.expires_at) <= Date.now() ||
    Number(row.attempt_count ?? 0) >= LOGIN_VERIFICATION_MAX_ATTEMPTS
  ) {
    throwInvalidCode()
  }
  const expected = String(row.code_hash ?? '')
  const actual = hashLoginVerificationCode(
    input.code,
    String(row.code_salt ?? ''),
    pepper,
  )
  const actualBuffer = Buffer.from(actual, 'hex')
  const expectedBuffer = Buffer.from(expected, 'hex')
  const matches =
    actualBuffer.length > 0 &&
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  if (!matches) {
    await directusFetch(event, `/items/login_email_verifications/${row.id}`, {
      method: 'PATCH',
      accessToken: token,
      body: { attempt_count: Number(row.attempt_count ?? 0) + 1 },
    }).catch(() => null)
    throwInvalidCode()
  }
  const verifiedAt = new Date().toISOString()
  await directusFetch(event, `/items/login_email_verifications/${row.id}`, {
    method: 'PATCH',
    accessToken: token,
    body: {
      attempt_count: Number(row.attempt_count ?? 0) + 1,
      consumed_at: verifiedAt,
    },
  }).catch(() => {
    throwInvalidCode()
  })
  await directusFetch(event, `/users/${encodeURIComponent(input.userId)}`, {
    method: 'PATCH',
    accessToken: token,
    body: { email_verified_at: verifiedAt },
  }).catch(() => null)
  if (input.personId) {
    const person = await directusFetch<{
      data: { id: string; email?: string | null } | null
    }>(event, `/items/people/${encodeURIComponent(input.personId)}`, {
      accessToken: token,
      query: { fields: 'id,email' },
    }).catch(() => ({ data: null }))
    if (
      person.data &&
      normalizeEmail(person.data.email) === normalizeEmail(input.email)
    ) {
      await directusFetch(event, `/items/people/${encodeURIComponent(input.personId)}`, {
        method: 'PATCH',
        accessToken: token,
        body: { email_verified_at: verifiedAt },
      }).catch(() => null)
    }
  }
  return { verifiedAt }
}
