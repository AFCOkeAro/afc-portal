import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'

/**
 * Short-lived proof that the membership step completed.
 *
 * The public membership form is two steps: create/lookup the person first,
 * then register that person for the event. The browser never gets to name an
 * arbitrary `person` id on the event call. Step 1 returns this signed claim;
 * step 2 must present it, and the event route only links the person when the
 * signature and contact details match.
 *
 * `tv` records that Turnstile was verified during step 1, so the event step
 * does not consume a second one-use Turnstile token.
 */
export interface MembershipClaim {
  /** people.id */
  pid: string
  /** lower-cased email captured in step 1 */
  email: string
  /** canonical E.164 digits (no +) captured in step 1 */
  phone: string
  /** Turnstile was verified before this token was issued */
  tv: boolean
  /** 'lookup' = surname+contact proven at step 0 (skip-form path). */
  purpose?: string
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

export function signMembershipToken(
  event: H3Event,
  claim: Pick<MembershipClaim, 'pid' | 'email' | 'phone' | 'tv' | 'purpose'>,
): string {
  const secret = secretOf(event)
  const now = Date.now()
  const payload: MembershipClaim = { ...claim, iat: now, exp: now + TTL_MS }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${signature}`
}

export function verifyMembershipToken(
  event: H3Event,
  token: unknown,
): MembershipClaim | null {
  if (typeof token !== 'string' || token.length < 20 || !token.includes('.')) {
    return null
  }
  const [body, signature] = token.split('.')
  if (!body || !signature) return null

  const secret = secretOf(event)
  const expected = createHmac('sha256', secret).update(body).digest('base64url')
  const given = Buffer.from(signature, 'utf8')
  const wanted = Buffer.from(expected, 'utf8')
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return null
  }

  try {
    const claim = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as MembershipClaim
    if (
      !claim ||
      typeof claim.pid !== 'string' ||
      typeof claim.email !== 'string' ||
      typeof claim.phone !== 'string' ||
      typeof claim.exp !== 'number' ||
      claim.exp < Date.now()
    ) {
      return null
    }
    return claim
  } catch {
    return null
  }
}
