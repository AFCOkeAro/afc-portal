import { timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'

/**
 * Server-to-server trust for the church website pre-checks (single-
 * Turnstile WP form).
 *
 * The WP server holds NUXT_WP_INTERNAL_KEY (runtimeConfig `wpInternalKey`)
 * and presents it as `x-afc-wp-key` on the lookup + member-profile calls,
 * which run before the visitor ever sees a challenge. A valid key
 * substitutes for a user-solved Turnstile token on those two read-only
 * pre-checks only — the membership + event writes always need the human
 * token from the submit step. Direct browser calls (no key) keep the
 * existing token requirement; an absent or wrong key never skips it, and
 * an empty presented value never matches.
 */
export function hasValidWpServerKey(event: H3Event): boolean {
  const config = useRuntimeConfig(event)
  const expected = String(config.wpInternalKey ?? '')
  const presented = String(getHeader(event, 'x-afc-wp-key') ?? '')
  if (expected === '' || presented === '') return false
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(presented, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
