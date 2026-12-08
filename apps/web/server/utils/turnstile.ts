import type { H3Event } from 'h3'

/**
 * Turnstile verification — the shared edge for every public write route
 * (AFC-1222 F4, AFC-1226 fail-closed; extracted from register.post.ts by
 * AFC-1429 F4 so speaker registration gets the same enforcement instead of
 * rate-limit + honeypot only).
 *
 * When the deploy configured `NUXT_TURNSTILE_SECRET_KEY` (runtimeConfig
 * `turnstileSecretKey`), the client must send `turnstile_token` and
 * Cloudflare must accept it before the route writes anything. When the
 * secret is absent the deploy has not enabled bot enforcement: outside
 * production the honeypot + rate limit stay the active layers and the route
 * says so; IN PRODUCTION the form closes (503) — honeypot-only in prod
 * needs a written CEO risk-acceptance, it is never a silent default.
 *
 * Per-route parity is the point of the `route` parameter: every caller names
 * itself in the rejection log so an expired token can be told apart from a
 * hostname/secret mismatch without logging the token or the visitor.
 */
export async function verifyTurnstileIfConfigured(
  event: H3Event,
  body: Record<string, unknown>,
  route: string,
): Promise<void> {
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
  const token = typeof body.turnstile_token === 'string' ? body.turnstile_token : ''
  if (!token) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Complete the human verification and submit again',
      data: { code: 'bot_verification_required' },
    })
  }
  let ok: boolean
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
      // Never log the token or the visitor's details; the Cloudflare code is
      // enough to separate an expired token from a hostname/secret mismatch.
      console.warn(
        JSON.stringify({
          event: 'turnstile_rejected',
          route,
          http: response.status,
          codes: verdict?.['error-codes'] ?? [],
        }),
      )
    }
  } catch {
    console.warn(
      JSON.stringify({
        event: 'turnstile_rejected',
        route,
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
