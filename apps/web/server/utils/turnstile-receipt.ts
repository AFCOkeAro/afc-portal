import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { canonicalPhoneDigits } from '@afc/shared'

/**
 * Short-lived proof that one human Turnstile challenge already passed.
 *
 * The WordPress form submits step 1 (membership) and step 2 (event) in one
 * browser action. When step 1 finds a partial existing-member match it
 * answers 409 so the visitor can continue to the event step without linking
 * the existing record. Cloudflare tokens are single-use and were already
 * redeemed by step 1, so step 1 issues this signed receipt (bound to the same
 * email + phone, short TTL) for step 2 to skip a second verification. It does
 * not identify or link a person; the event route still resolves identity as
 * usual.
 */
export interface TurnstileReceipt {
  purpose: 'turnstile'
  email: string
  phone: string
  iat: number
  exp: number
}

const TTL_MS = 30 * 60 * 1000

function secretOf(event: H3Event): string {
  const secret = String(useRuntimeConfig(event).membershipTokenSecret ?? '')
  if (!secret) {
    throw createError({
      statusCode: 503,
      statusMessage:
        'The membership step is not configured (missing membership token secret).',
      data: { code: 'membership_token_unavailable' },
    })
  }
  return secret
}

function normalizeEmail(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

function normalizePhone(value: unknown): string {
  return canonicalPhoneDigits(String(value ?? '').trim())
}

export function signTurnstileReceipt(
  event: H3Event,
  email: unknown,
  phone: unknown,
): string {
  const secret = secretOf(event)
  const now = Date.now()
  const payload: TurnstileReceipt = {
    purpose: 'turnstile',
    email: normalizeEmail(email),
    phone: normalizePhone(phone),
    iat: now,
    exp: now + TTL_MS,
  }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${signature}`
}

export function verifyTurnstileReceipt(
  event: H3Event,
  token: unknown,
  email: unknown,
  phone: unknown,
): boolean {
  if (typeof token !== 'string' || token.length < 20 || !token.includes('.')) {
    return false
  }
  const [body, signature] = token.split('.')
  if (!body || !signature) return false
  const secret = secretOf(event)
  const expected = createHmac('sha256', secret).update(body).digest('base64url')
  const given = Buffer.from(signature, 'utf8')
  const wanted = Buffer.from(expected, 'utf8')
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return false
  }
  try {
    const claim = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as TurnstileReceipt
    if (
      !claim ||
      claim.purpose !== 'turnstile' ||
      typeof claim.email !== 'string' ||
      typeof claim.phone !== 'string' ||
      typeof claim.exp !== 'number' ||
      claim.exp < Date.now()
    ) {
      return false
    }
    return claim.email === normalizeEmail(email) && claim.phone === normalizePhone(phone)
  } catch {
    return false
  }
}
