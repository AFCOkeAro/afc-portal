/**
 * AFC-1428 — login rate limit.
 *
 * The behavioral half of the 2026-12-08 security review P0: /api/auth/login
 * was the one identity edge with no throttle. This suite exercises the REAL
 * limiter module (server/utils/public-rate-limit.ts — pure, no Nitro) with
 * the same budgets the login route now passes, plus a wiring check that the
 * route actually sends both buckets.
 *
 * Run: node --test tests/web/login-rate-limit.contract.mjs
 */
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  checkPublicRateLimit,
  resolveRateLimitKey,
  resetPublicRateLimitForTest,
} from '../../apps/web/server/utils/public-rate-limit.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const login = readFileSync(
  path.join(root, 'apps/web/server/api/auth/login.post.ts'),
  'utf8',
)

const T0 = 1_000_000

describe('AFC-1428 login per-call budgets', () => {
  beforeEach(() => resetPublicRateLimitForTest())

  it('the per-IP budget is 20 and the per-email budget is 8, read from the route', () => {
    const ip = login.match(
      /LOGIN_MAX_PER_IP = positiveIntEnv\('AFC_LOGIN_RATE_MAX_IP', (\d+)\)/,
    )
    const email = login.match(
      /LOGIN_MAX_PER_EMAIL = positiveIntEnv\('AFC_LOGIN_RATE_MAX_EMAIL', (\d+)\)/,
    )
    assert.ok(ip, 'route declares LOGIN_MAX_PER_IP with an env override')
    assert.ok(email, 'route declares LOGIN_MAX_PER_EMAIL with an env override')
    assert.equal(Number(ip[1]), 20)
    assert.equal(Number(email[1]), 8)
    assert.match(
      login,
      /maxRequests: LOGIN_MAX_PER_IP/,
      'per-IP bucket uses the route budget',
    )
    assert.match(
      login,
      /maxRequests: LOGIN_MAX_PER_EMAIL/,
      'per-email bucket uses the route budget',
    )
  })

  it('a per-call budget overrides the module default for that key only', () => {
    const first = checkPublicRateLimit('login-ip:1.2.3.4', T0, { maxRequests: 2 })
    assert.equal(first.allowed, true)
    assert.equal(first.remaining, 1)
    assert.equal(
      checkPublicRateLimit('login-ip:1.2.3.4', T0 + 1, { maxRequests: 2 }).allowed,
      true,
    )
    // 3rd hit inside the window is over the per-call budget even though the
    // module default (60) would allow it.
    const third = checkPublicRateLimit('login-ip:1.2.3.4', T0 + 2, { maxRequests: 2 })
    assert.equal(third.allowed, false)
    assert.ok(third.retryAfterMs > 0)
    // An unrelated key is unaffected and gets the module default budget.
    const other = checkPublicRateLimit('login-ip:5.6.7.8', T0)
    assert.equal(other.allowed, true)
    assert.equal(other.remaining, 59)
  })

  it('an invalid per-call budget falls back to the module default', () => {
    const r = checkPublicRateLimit('login-email:x', T0, { maxRequests: 0 })
    assert.equal(r.allowed, true)
    assert.equal(r.remaining, 59)
  })

  it('the window resets: after expiry the same key is allowed again', () => {
    for (let i = 0; i < 8; i++) {
      assert.equal(
        checkPublicRateLimit('login-email:e1', T0 + i, { maxRequests: 8 }).allowed,
        true,
      )
    }
    assert.equal(
      checkPublicRateLimit('login-email:e1', T0 + 8, { maxRequests: 8 }).allowed,
      false,
    )
    // default window is 60_000ms
    const later = checkPublicRateLimit('login-email:e1', T0 + 60_000, { maxRequests: 8 })
    assert.equal(later.allowed, true)
    assert.equal(later.remaining, 7)
  })

  it('per-IP and per-email buckets are independent: a shared office IP does not lock one email', () => {
    for (let i = 0; i < 20; i++) {
      checkPublicRateLimit('login-ip:10.0.0.1', T0 + i, { maxRequests: 20 })
    }
    // IP is over budget...
    assert.equal(
      checkPublicRateLimit('login-ip:10.0.0.1', T0 + 20, { maxRequests: 20 }).allowed,
      false,
    )
    // ...but a different email behind the same NAT is throttled only by its own bucket.
    assert.equal(
      checkPublicRateLimit('login-email:hash-a', T0 + 21, { maxRequests: 8 }).allowed,
      true,
    )
  })

  it('email keys are hashed, not raw addresses', () => {
    assert.ok(
      !login.includes('`login-email:${credentials.email'),
      'raw email must never be a bucket key',
    )
    assert.match(login, /login-email:\$\{createHash\('sha256'\)/)
  })

  it('the route answers 429 with retry-after and a stable code', () => {
    assert.match(login, /statusCode: 429/)
    assert.match(login, /login_rate_limited/)
    assert.match(login, /retry-after/i, 'Retry-After header set on the 429 path')
  })

  it('the limiter runs BEFORE session clearing and body reads for the IP bucket', () => {
    const checkIdx = login.indexOf('const ipLimit')
    const clearIdx = login.indexOf('await clearPortalSession(event)')
    assert.ok(checkIdx > -1 && clearIdx > -1)
    assert.ok(checkIdx < clearIdx, 'IP bucket is checked before clearPortalSession')
  })

  it('the register edge keeps its budget: the module default is unchanged', () => {
    const r = checkPublicRateLimit('register:edge', T0)
    assert.equal(r.allowed, true)
    assert.equal(r.remaining, 59)
  })
})

describe('AFC-1429 kiosk throttle wiring', () => {
  const getRoute = readFileSync(
    path.join(root, 'apps/web/server/api/public/branch-attendance.get.ts'),
    'utf8',
  )
  const postRoute = readFileSync(
    path.join(root, 'apps/web/server/api/public/branch-attendance.post.ts'),
    'utf8',
  )

  it('both branch-attendance routes use the shared limiter with the kiosk prefix', () => {
    for (const [name, src] of [
      ['GET', getRoute],
      ['POST', postRoute],
    ]) {
      assert.match(src, /resolveRateLimitKey\(/, `${name} resolves a limiter key`)
      assert.match(src, /'kiosk'/, `${name} uses the kiosk bucket prefix`)
      assert.match(src, /checkPublicRateLimit\(/, `${name} checks the limiter`)
      assert.match(src, /statusCode: 429/, `${name} answers 429`)
    }
  })

  it('the GET budget is looser than the POST budget', () => {
    const get = getRoute.match(/maxRequests: (\d+)/)
    const post = postRoute.match(/maxRequests: (\d+)/)
    assert.ok(get && post)
    assert.ok(
      Number(get[1]) > Number(post[1]),
      'lookups may be more frequent than submissions',
    )
  })
})
