import type { H3Event } from 'h3'
import { getRequestHeader, setHeader } from 'h3'

/**
 * CORS for the public confirmation API.
 *
 * The WordPress confirmation page is on afcokearo.org/staging.afcokearo.org;
 * the portal API is on the afc.* hosts. These two endpoints are public and
 * keyed by the ticket code, so they can safely echo a fixed allowlist. The
 * list is explicit, never a wildcard, and Vary: Origin keeps caches honest.
 */
const ALLOWED_ORIGINS = new Set([
  'https://afcokearo.org',
  'https://www.afcokearo.org',
  'https://staging.afcokearo.org',
])

export function applyPublicCors(event: H3Event): void {
  const origin = (getRequestHeader(event, 'origin') ?? '').trim()
  if (ALLOWED_ORIGINS.has(origin)) {
    setHeader(event, 'Access-Control-Allow-Origin', origin)
    setHeader(event, 'Vary', 'Origin')
  }
  setHeader(event, 'Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  setHeader(event, 'Access-Control-Allow-Headers', 'Content-Type, Accept')
  setHeader(event, 'Access-Control-Max-Age', 86400)
}
