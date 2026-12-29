/**
 * Stale scope-token retry (follow-up/tasks/minutes 500s).
 *
 * Routes capture `scope.token` once per request, but an earlier Directus call
 * in the same request can refresh (rotating the pair) while a later call
 * still carries the old token. Production `GET /api/visitors → 500` came
 * from `branchNames` running after a `listItems` refresh: the sealed session
 * already held the fresh token, yet the stale call 500d instead of retrying
 * with it.
 *
 * Pins, against the real module with stubbed Nuxt globals:
 *  1. a 401 on a stale token retries once with the session's current token
 *     and succeeds — no refresh call, no 500;
 *  2. the normal expired-token path still refreshes and retries;
 *  3. an unrefreshable session becomes a clean 401 `reauthenticate`, never a 500;
 *  4. a 403 on a non-session token surfaces unchanged (never retried).
 *
 * Run: node --test tests/web/directus-stale-token.contract.mjs
 */
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

// --- Stubbed Nuxt/h3 globals (set before the module loads) -----------------
const cookieJar = { data: null }

function stubSession() {
  return {
    get data() {
      return cookieJar.data ?? {}
    },
    async update(patch) {
      const current = cookieJar.data ?? {}
      for (const key of Object.keys(current)) delete current[key]
      Object.assign(current, patch)
      cookieJar.data = current
    },
    async clear() {
      cookieJar.data = {}
    },
  }
}

globalThis.useSession = async () => stubSession()
globalThis.useRuntimeConfig = () => ({
  directusUrl: 'https://dx.test',
  directusServerToken: 'srv-token',
  sessionSecret: 'test-secret-that-is-long-enough',
})
globalThis.createError = (opts = {}) => {
  const error = new Error(opts.statusMessage ?? 'error')
  error.statusCode = opts.statusCode ?? 500
  error.statusMessage = opts.statusMessage
  error.data = opts.data
  return error
}

const calls = []
let behaviour

globalThis.$fetch = async (url, init = {}) => {
  calls.push({ url, auth: init?.headers?.Authorization ?? null, body: init?.body })
  return behaviour(url, init)
}

function err401(message = 'Token expired') {
  const error = new Error(message)
  error.statusCode = 401
  error.data = { errors: [{ message }] }
  return error
}

function err403() {
  const error = new Error('Forbidden')
  error.statusCode = 403
  error.data = { errors: [{ message: 'Forbidden' }] }
  return error
}

function seedSession(accessToken, refreshToken) {
  cookieJar.data = {
    accessToken,
    refreshToken,
    session: { user: { id: 'u1' } },
  }
}

const { directusFetch, DirectusAuthError } =
  await import('../../apps/web/server/utils/directus.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(path.join(root, 'apps/web/server/utils/directus.ts'), 'utf8')

describe('stale scope token (production visitors 500)', () => {
  beforeEach(() => {
    calls.length = 0
  })

  it('retries a stale token with the session current token and succeeds', async () => {
    // As if listItems refreshed earlier in the request: the sealed session
    // holds the fresh token while this call still carries the old one.
    seedSession('fresh-token', 'refresh-1')
    behaviour = async (url) => {
      if (url.endsWith('/items/branches')) {
        const auth = calls.at(-1).auth
        if (auth === 'Bearer old-token') throw err401()
        if (auth === 'Bearer fresh-token') return { data: [] }
        throw err401('unexpected token')
      }
      throw err401('unexpected url')
    }
    const result = await directusFetch({}, '/items/branches', {
      accessToken: 'old-token',
      query: { fields: 'id', limit: 1 },
    })
    assert.deepEqual(result, { data: [] })
    assert.ok(
      calls.every((c) => !c.url.endsWith('/auth/refresh')),
      'no refresh call needed when the session already holds the fresh token',
    )
    assert.ok(
      calls.some((c) => c.auth === 'Bearer fresh-token'),
      'the retry carries the fresh token',
    )
  })

  it('the normal expired-token path still refreshes and retries', async () => {
    seedSession('old-token', 'refresh-1')
    behaviour = async (url, init) => {
      if (url.endsWith('/auth/refresh')) {
        assert.equal(init?.body?.refresh_token, 'refresh-1')
        return { data: { access_token: 'new-token', refresh_token: 'refresh-2' } }
      }
      if (calls.at(-1).auth === 'Bearer old-token') throw err401()
      if (calls.at(-1).auth === 'Bearer new-token') return { data: [{ id: 'b1' }] }
      throw err401('unexpected token')
    }
    const result = await directusFetch({}, '/items/branches', {
      accessToken: 'old-token',
    })
    assert.deepEqual(result, { data: [{ id: 'b1' }] })
    assert.equal(cookieJar.data.accessToken, 'new-token')
    assert.equal(cookieJar.data.refreshToken, 'refresh-2')
  })

  it('unrefreshable sessions become 401 reauthenticate, never a 500', async () => {
    seedSession('old-token', null)
    behaviour = async () => {
      throw err401()
    }
    await assert.rejects(
      directusFetch({}, '/items/branches', { accessToken: 'old-token' }),
      (error) => error.statusCode === 401 && error.data?.code === 'reauthenticate',
    )
  })

  it('a 403 on a non-session token surfaces unchanged (never retried)', async () => {
    seedSession('fresh-token', 'refresh-1')
    behaviour = async () => {
      throw err403()
    }
    // Non-user-token rejections keep the existing contract: the mapped
    // DirectusAuthError surfaces (deployment fault), and only the original
    // token is ever sent — no failover, no refresh.
    await assert.rejects(
      directusFetch({}, '/items/branches', { accessToken: 'old-token' }),
      (error) => error instanceof DirectusAuthError,
    )
    assert.ok(
      calls.every((c) => c.auth === 'Bearer old-token'),
      'only the original token is ever sent on a 403',
    )
  })

  it('the source documents the visitors-500 shape it fixes', () => {
    assert.match(src, /staleRetried/)
    assert.match(src, /branchNames|visitors/)
  })
})
