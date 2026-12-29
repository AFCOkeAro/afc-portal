import type { H3Event } from 'h3'
import { z } from 'zod'
import {
  hasMatchableContact,
  matchIdentityPerson,
  normalizePhoneDigits,
  type IdentityCandidate,
} from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import { hasValidWpServerKey } from '../../utils/wp-server-key'
import { signMembershipToken } from '../../utils/membership-token'
import {
  checkPublicRateLimit,
  evictExpiredPublicRateLimitBuckets,
  resolveRateLimitKey,
} from '../../utils/public-rate-limit'

/**
 * POST /api/public/registration-lookup — step 0 of the public event form.
 *
 * Answers one question only: does this surname + contact already exist in
 * the people register? The answer is a tri-state with no person data —
 * `exact` (one surname+contact hit), `possible` (several), `none` — so the
 * form can route returning members to the short update-and-register path
 * and newcomers to the full membership form.
 *
 * Anti-enumeration posture mirrors the membership route: the lookup runs
 * only after human verification (or the WP server key, which substitutes
 * for the user token on this pre-check only), it is rate-limited per caller, a surname
 * plus at least one contact channel is required (a partial probe matches
 * nothing by construction), and the response never carries names, contact
 * values, or ids.
 */

const schema = z.object({
  surname: z.string().trim().min(1).max(120),
  first_name: z.string().trim().max(120).optional().default(''),
  email: z.string().trim().max(255).optional().default(''),
  phone: z.string().trim().max(32).optional().default(''),
  turnstile_token: z.string().optional().default(''),
})

let requestsSinceEviction = 0

function normalizeEmailForClaim(value: string): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

async function verifyTurnstile(event: H3Event, token: string): Promise<void> {
  // Server-to-server trust (single-Turnstile WP form): the church website
  // holds the internal key and presents it on these pre-check calls, so a
  // human solves exactly one challenge at submit. Direct browser calls still
  // need a user token — the key is never exposed to the browser.
  if (hasValidWpServerKey(event)) return
  const config = useRuntimeConfig(event)
  const secret = String(config.turnstileSecretKey ?? '')
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw createError({
        statusCode: 503,
        statusMessage:
          'Human verification is not configured for this deployment. The public registration form is closed.',
        data: { code: 'bot_verification_unavailable' },
      })
    }
    return
  }
  if (!token) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Complete the human verification and try again',
      data: { code: 'bot_verification_required' },
    })
  }
  let ok = false
  try {
    const response = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token }),
      },
    )
    const verdict = (await response.json()) as {
      success?: boolean
      'error-codes'?: string[]
    }
    ok = verdict?.success === true
    if (!ok) {
      console.warn(
        JSON.stringify({
          event: 'turnstile_rejected',
          route: 'registration-lookup',
          http: response.status,
          codes: verdict?.['error-codes'] ?? [],
        }),
      )
    }
  } catch {
    console.warn(
      JSON.stringify({
        event: 'turnstile_rejected',
        route: 'registration-lookup',
        codes: ['network_error'],
      }),
    )
    ok = false
  }
  if (!ok) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The human verification did not pass — try again',
      data: { code: 'bot_verification_failed' },
    })
  }
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The public registration form is not configured.',
      data: { code: 'registration_lookup_unavailable' },
    })
  }

  const clientKey = resolveRateLimitKey(
    event.node.req.headers as Record<string, string | string[] | undefined>,
    event.node.req.socket?.remoteAddress,
  )
  const limit = checkPublicRateLimit(clientKey)
  requestsSinceEviction += 1
  if (requestsSinceEviction >= 100) {
    requestsSinceEviction = 0
    evictExpiredPublicRateLimitBuckets()
  }
  if (!limit.allowed) {
    const retrySecs = Math.max(1, Math.ceil(limit.retryAfterMs / 1000))
    setResponseHeader(event, 'Retry-After', retrySecs)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many attempts — try again shortly',
      data: { code: 'rate_limited', retryAfterMs: limit.retryAfterMs },
    })
  }

  const rawBody = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = schema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter your surname and at least one contact channel',
      data: {
        code: 'invalid_lookup',
        fields: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            issue.path.join('.') || 'form',
            issue.message,
          ]),
        ),
      },
    })
  }

  const contact = {
    surname: parsed.data.surname,
    firstName: parsed.data.first_name ?? '',
    phone: parsed.data.phone ?? '',
    email: parsed.data.email ?? '',
  }
  if (!hasMatchableContact(contact)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter your surname plus an email address or phone number',
      data: {
        code: 'invalid_lookup',
        fields: { contact: 'Surname plus email or phone is required' },
      },
    })
  }

  await verifyTurnstile(event, parsed.data.turnstile_token ?? '')

  const clauses: Record<string, unknown>[] = []
  if (contact.email !== '') clauses.push({ email: { _icontains: contact.email } })
  const digits = normalizePhoneDigits(contact.phone)
  if (digits.length >= 7) clauses.push({ phone: { _icontains: digits.slice(-7) } })
  const candidates = await directusFetch<{ data: IdentityCandidate[] }>(
    event,
    '/items/people',
    {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          _and: [{ last_name: { _icontains: contact.surname } }, { _or: clauses }],
        }),
        fields: 'id,first_name,last_name,phone,email',
        limit: 20,
      },
    },
  )
    .then((response) => response.data ?? [])
    .catch(() => {
      throw createError({
        statusCode: 503,
        statusMessage: 'The membership check is unavailable — try again shortly.',
        data: { code: 'registration_lookup_failed' },
      })
    })

  const match = matchIdentityPerson(candidates, contact)
  // Lookup claim (Dec 2026): on an exact step-0 match, mint a short-lived
  // signed claim bound to the found record. The WP form carries it through
  // the "Skip — fill the form myself" path so edited contacts UPDATE the
  // found record instead of creating a duplicate person.
  let lookupClaim: string | undefined
  if (match.status === 'one') {
    try {
      lookupClaim = signMembershipToken(event, {
        pid: String(match.person.id),
        email: normalizeEmailForClaim(match.person.email ?? contact.email),
        phone: normalizePhoneDigits(match.person.phone ?? contact.phone),
        tv: false,
        purpose: 'lookup',
      })
    } catch {
      lookupClaim = undefined
    }
  }
  return {
    data: {
      status:
        match.status === 'one' ? 'exact' : match.status === 'many' ? 'possible' : 'none',
      ...(lookupClaim ? { lookup_claim: lookupClaim } : {}),
    },
  }
})
