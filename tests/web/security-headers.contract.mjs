/**
 * AFC-1429 — security headers middleware.
 *
 * server/middleware/security-headers.ts is a header-setting Nitro middleware:
 * Nitro auto-registers `server/middleware/*`, so the wiring test is a
 * presence-and-content check on the file (the middleware cannot run without
 * a Nitro runtime). The assertions pin the parts an unknowing edit is most
 * likely to lose: nosniff everywhere, the document-only CSP split, the
 * same-origin frame-ancestors policy that blocks cross-origin clickjacking
 * while allowing the Telegram mini app to embed portal modules, and the
 * Turnstile / OpenStreetMap / iconify origins the app actually loads.
 *
 * Run: node --test tests/web/security-headers.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const MW = 'apps/web/server/middleware/security-headers.ts'
const src = existsSync(path.join(root, MW))
  ? readFileSync(path.join(root, MW), 'utf8')
  : null

describe('AFC-1429 security headers middleware', () => {
  it('exists and is registered as a Nitro server middleware', () => {
    assert.ok(src, `${MW} exists (Nitro auto-registers server/middleware/*)`)
  })

  it('sets nosniff and referrer-policy on every response', () => {
    assert.ok(src)
    assert.match(src, /x-content-type-options['"]*,\s*['"]nosniff/)
    assert.match(src, /referrer-policy['"]*,\s*['"]strict-origin-when-cross-origin/)
  })

  it('applies CSP and frame protection to documents only, not /api', () => {
    assert.ok(src)
    assert.match(src, /startsWith\(['"]\/api['"]\)/)
    assert.match(src, /content-security-policy/)
    assert.match(src, /x-frame-options['"]*,\s*['"]SAMEORIGIN/)
  })

  it('the CSP allows same-origin module framing and closes objects/form/base hijacking', () => {
    assert.ok(src)
    assert.match(src, /frame-ancestors 'self'/)
    assert.match(src, /frame-src 'self' https:\/\/challenges\.cloudflare\.com/)
    assert.match(src, /object-src 'none'/)
    assert.match(src, /base-uri 'self'/)
    assert.match(src, /form-action 'self'/)
  })

  it("documents the 'unsafe-inline' choice instead of shipping it silently", () => {
    assert.ok(src)
    assert.match(src, /unsafe-inline/)
    assert.match(src, /STATED[\s\S]{0,80}CHOICE/)
    assert.match(src, /NOT AN OVERSIGHT/)
  })

  it('allows exactly the third-party origins the app loads', () => {
    assert.ok(src)
    assert.match(
      src,
      /https:\/\/challenges\.cloudflare\.com/,
      'Turnstile script/frame/connect',
    )
    assert.match(src, /https:\/\/telegram\.org/, 'Telegram WebApp SDK script')
    assert.match(src, /tile\.openstreetmap\.org/, 'Leaflet map tiles')
    assert.match(src, /api\.iconify\.design/, '@nuxt/icon client fetches')
    // No wildcard script sources beyond self + Turnstile.
    const script = src.match(/"script-src ([^"]*)"/)?.[1] ?? ''
    assert.ok(script.includes("'self'"), 'script-src pins self')
    assert.doesNotMatch(script, /\*/, 'script-src has no wildcard origin')
  })
})
