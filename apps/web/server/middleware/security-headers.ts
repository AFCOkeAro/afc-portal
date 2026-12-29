/**
 * Security headers for every response (AFC-1429, the 2026-12-08 security
 * review M2: before this middleware the portal shipped no CSP, no
 * frame-ancestors, no nosniff and no Referrer-Policy anywhere — grep across
 * server routes and nuxt.config returned zero hits).
 *
 * WHAT IS SET, AND WHERE:
 *
 *   - `X-Content-Type-Options: nosniff` and `Referrer-Policy:
 *     strict-origin-when-cross-origin` on EVERY response, `/api` included.
 *     nosniff next to routes that proxy attacker-influenced bytes (expense
 *     receipts, event resources) is the cheap half of the upload-hardening
 *     story; the disposition half is tracked in the review under M5.
 *
 *   - CSP + `X-Frame-Options: SAMEORIGIN` on document responses only
 *     (everything outside `/api/**`). The API returns JSON and webhooks — a
 *     CSP there protects nothing and one more header on a hot path protects
 *     less. Same-origin framing is allowed so the Telegram mini app can embed
 *     portal module pages (`?embed=telegram`); cross-origin framing stays
 *     blocked by `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN`.
 *
 * THE CSP IS DELIBERATELY CONSERVATIVE, AND 'unsafe-inline' IS A STATED
 * CHOICE, NOT AN OVERSIGHT: Nuxt hydration ships inline state payloads, the
 * register page injects the Turnstile script at submit time, and the admin
 * screens must not break on deploy because a nonce pipeline was not built.
 * Without a nonce pipeline `unsafe-inline` cannot stop inline injection; it
 * still pins script/style origins, which is the load-bearing part for the
 * third-party blast radius. Moving to nonces (per-response hashes in a Nitro
 * render hook) is the recorded follow-up, and frame-ancestors 'self' +
 * nosniff are already the parts an inline script cannot undo.
 *
 * The full policy, by source of truth in the code:
 *   - script/frame/fetch to https://challenges.cloudflare.com — Turnstile
 *     (register.vue injects the api.js tag; the widget runs in an iframe).
 *   - frame-src 'self' https://www.openstreetmap.org — self for the Telegram
 *     mini-app embedded module iframe (pages/telegram/app.vue) and the OSM
 *     export map iframe on the person profile (people/[id].vue).
 *   - img https://*.tile.openstreetmap.org — ChurchMap.vue's Leaflet tile
 *     layer ('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').
 *   - connect https://api.iconify.design — @nuxt/icon client fetches.
 *   - data: img — QR codes and inline assets; blob: img/workers — the PWA
 *     service worker and canvas exports.
 *
 * This middleware never short-circuits a request; it only sets headers.
 */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  setResponseHeader(event, 'referrer-policy', 'strict-origin-when-cross-origin')

  // `event.path` is the request path including the query string.
  if (!event.path.startsWith('/api')) {
    setResponseHeader(event, 'content-security-policy', CSP)
    setResponseHeader(event, 'x-frame-options', 'SAMEORIGIN')
  }
})

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://telegram.org",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org",
  "connect-src 'self' https://challenges.cloudflare.com https://api.iconify.design",
  "font-src 'self' data:",
  "frame-src 'self' https://challenges.cloudflare.com https://www.openstreetmap.org https://openstreetmap.org",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ')
