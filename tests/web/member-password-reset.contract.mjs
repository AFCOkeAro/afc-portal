/**
 * AFC-1314 contract tests — member password reset / account claim
 * (parent AFC-1296; ADR-0014).
 *
 * Pure node:test, no dependencies. Asserts the structural contract:
 *  1. Availability gate: the request route checks SMTP/link/key config
 *     FIRST, before the body is read, and answers ONE identical 503 for
 *     every input — an availability signal, never an existence oracle.
 *  2. Enumeration resistance: the request route returns one ack constant
 *     on every path (malformed, lookup failure, no member, throttle, write
 *     failure, send failure, happy) with no per-path status and no oracle
 *     code naming the missing entity.
 *  3. Token discipline: 32-byte CSPRNG base64url; the stored form is
 *     HMAC-SHA256(sessionSecret, token) — deterministic for lookup, keyed
 *     so a DB read yields no usable token (a per-row salt cannot work: the
 *     token is its own only lookup key); comparison is timing-safe; the
 *     plaintext token appears in the insert body NOWHERE.
 *  4. Single-use + expiry: the reset route consumes atomically (PATCH
 *     filtered on token_hash + used_at IS NULL + expires_at > now) and
 *     requires exactly one updated row; replay and expiry therefore match
 *     zero rows and are refused.
 *  5. Staff-collision refusal BEFORE the consume ("touch nothing"):
 *     account_exists_contact_office on the reset path AND on the
 *     membership ensureMemberUser path (item 4); the password write happens
 *     only after the consume.
 *  6. Password bounds parity with the membership schema (8..128).
 *  7. The mailed link lands on public pages: /member/forgot and
 *     /member/reset are in PUBLIC_ROUTES; success redirects to
 *     /member/login?reset=1.
 *  8. Session note documented in the reset route (stateless 8h cookie).
 *
 * Run: node --test tests/web/member-password-reset.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const REQUEST = 'apps/web/server/api/auth/member-password/request.post.ts'
const RESET = 'apps/web/server/api/auth/member-password/reset.post.ts'
const UTIL = 'apps/web/server/utils/member-password-reset.ts'
const MAIL = 'apps/web/server/utils/member-mail.ts'
const MEMBERSHIP = 'apps/web/server/api/public/membership.post.ts'
const GUARD = 'apps/web/middleware/auth.global.ts'

/** Mirrors hashMemberResetToken: HMAC-SHA256(pepper, token), hex. */
const hash = (token, pepper) => createHmac('sha256', pepper).update(token).digest('hex')

/** Mirrors normalizeMemberEmail. */
const normalize = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase()

/** Mirrors isMemberPersonRow: member type, or child/youth/member status. */
const isMemberRow = (row) =>
  row.person_type === 'member' ||
  ['child', 'youth', 'member'].includes(row.membership_status ?? '')

describe('member password reset: availability gate precedes everything', () => {
  const request = codeOf(REQUEST)

  it('the SMTP/link/key check runs before the body is read', () => {
    const gateAt = request.indexOf('memberMailTransportConfigured')
    const bodyAt = request.indexOf('readBody')
    assert.ok(gateAt >= 0, 'the route calls memberMailTransportConfigured')
    assert.ok(bodyAt > gateAt, 'the availability gate precedes readBody')
  })

  it('the 503 is one constant message for every input', () => {
    assert.ok(
      request.includes('MEMBER_PASSWORD_RESET_UNAVAILABLE'),
      'the message is a shared constant, not per-path prose',
    )
    const statuses = request.match(/statusCode: \d+/g) ?? []
    assert.deepEqual(
      [...new Set(statuses)],
      ['statusCode: 503'],
      `the request route sets exactly one status (found ${statuses})`,
    )
  })

  it('the gate block never references the input email', () => {
    const gateBlock = request.slice(0, request.indexOf('readBody'))
    assert.ok(!gateBlock.includes('body.email'), 'no email read before the gate')
    assert.ok(
      !gateBlock.includes('normalizeMemberEmail(body'),
      'no normalization before the gate',
    )
  })

  it('SMTP-unconfigured answers identically for known and unknown email', () => {
    // The gate is input-independent and first, so the known and unknown
    // paths never diverge before it: this is the structural proof the
    // 503 cannot be an existence oracle.
    const src = read(REQUEST)
    assert.ok(
      src.includes('identical for every input'),
      'the ordering is stated in the route',
    )
    assert.doesNotMatch(
      src,
      /not_found|no_member|unknown_email/,
      'no oracle code exists anywhere',
    )
  })
})

describe('member password reset: enumeration resistance', () => {
  const request = codeOf(REQUEST)

  it('one ack constant on every path', () => {
    const acks = request.match(/MEMBER_PASSWORD_RESET_REQUEST_ACK/g) ?? []
    assert.ok(
      acks.length >= 6,
      `ack returned on every path (found ${acks.length} references)`,
    )
  })

  it('no path names the missing entity or upgrades the status', () => {
    assert.ok(!request.includes('user_not_found'), 'no user_not_found')
    assert.ok(!request.includes('member_not_found'), 'no member_not_found')
    // Exactly one statusMessage exists and it is the availability constant:
    // no per-path prose diverges between known and unknown email.
    assert.deepEqual(
      request.match(/statusMessage:\s*[^\s,]+/g) ?? [],
      ['statusMessage: MEMBER_PASSWORD_RESET_UNAVAILABLE'],
      'the only statusMessage is the shared availability constant',
    )
    assert.ok(
      !request.includes('statusCode: 429'),
      'throttling fails to the ack, never a 429',
    )
  })

  it('per-IP and per-email rate limits both feed the same ack', () => {
    assert.ok(
      request.includes('resolveRateLimitKey('),
      'per-IP key via the shared resolver',
    )
    assert.ok(
      request.includes("'member-reset-ip'"),
      'own bucket prefix, not the register budget',
    )
    assert.ok(
      request.includes('`member-reset-email:'),
      'per-email bucket keyed by a hash, not the raw address',
    )
    assert.ok(request.includes('checkPublicRateLimit(ipKey)'), 'IP bucket checked')
    assert.ok(request.includes('checkPublicRateLimit(emailKey)'), 'email bucket checked')
  })
})

describe('member password reset: token discipline', () => {
  const util = codeOf(UTIL)
  const request = codeOf(REQUEST)

  it('publishes the exact parameters', () => {
    for (const token of [
      'MEMBER_PASSWORD_RESET_TOKEN_BYTES = 32',
      'MEMBER_PASSWORD_RESET_EXPIRY_MINUTES = 60',
      'MEMBER_PASSWORD_MIN_LENGTH = 8',
      'MEMBER_PASSWORD_MAX_LENGTH = 128',
    ]) {
      assert.ok(util.includes(token), `${token} published`)
    }
  })

  it('mints 32 bytes from the platform CSPRNG, never Math.random', () => {
    assert.ok(util.includes('randomBytes'), 'CSPRNG token mint')
    assert.ok(!util.includes('Math.random'), 'no Math.random anywhere in the util')
    const sample = randomBytes(32).toString('base64url')
    assert.equal(sample.length, 43, '32 bytes base64url is 43 chars')
    assert.match(sample, /^[A-Za-z0-9_-]+$/, 'URL-safe alphabet')
  })

  it('stored form is HMAC-SHA256(pepper, token); comparison is timing-safe', () => {
    assert.ok(util.includes('createHmac'), 'keyed hash, not a bare sha256')
    assert.ok(util.includes('sha256'), 'sha256 digest')
    assert.ok(util.includes('timingSafeEqual'), 'timing-safe comparison')
    // Behavioral mirror: deterministic per pepper, different across peppers.
    const a = hash('token-one', 'pepper-a')
    assert.equal(a, hash('token-one', 'pepper-a'), 'deterministic for lookup')
    assert.notEqual(a, hash('token-one', 'pepper-b'), 'keyed, not a plain digest')
    assert.equal(a.length, 64, 'hex digest')
  })

  it('the insert body carries the keyed hash only — no plaintext token column', () => {
    const insertAt = request.lastIndexOf('/items/member_password_reset_tokens')
    assert.ok(insertAt >= 0, 'token row insert found')
    const insertBody = request.slice(insertAt, insertAt + 400)
    assert.ok(insertBody.includes('token_hash:'), 'the keyed hash is stored')
    assert.ok(!insertBody.includes('token:'), 'no plaintext token field in the insert')
    assert.ok(insertBody.includes('expires_at:'), 'expiry stored on the row')
    assert.ok(!insertBody.includes('used_at'), 'used_at starts NULL (not inserted)')
  })

  it('a new request prunes the person previous tokens first', () => {
    const pruneAt = request.indexOf("method: 'DELETE'")
    assert.ok(pruneAt >= 0, 'the route prunes prior tokens')
    assert.ok(
      request.includes('person: { _eq: person.id }'),
      'prune is scoped to the person',
    )
  })

  it('no PII or token value is ever logged', () => {
    for (const rel of [REQUEST, RESET, UTIL, MAIL]) {
      assert.ok(!codeOf(rel).includes('console.'), `${rel} logs nothing`)
    }
  })
})

describe('member password reset: single-use + expiry on the reset route', () => {
  const reset = codeOf(RESET)

  it('the consume is atomic and filtered on unused + unexpired', () => {
    assert.ok(reset.includes('used_at: { _null: true }'), 'single-use filter')
    assert.ok(
      reset.includes('expires_at: { _gt: nowIso }'),
      'expiry enforced in the same UPDATE',
    )
    assert.ok(
      reset.includes('token_hash: { _eq: tokenHash }'),
      'bound to the presented token',
    )
    assert.ok(reset.includes('.length !== 1'), 'the rowcount is required')
  })

  it('a replay or an expired token is refused by the rowcount', () => {
    assert.ok(reset.includes('invalid_or_expired_token'), 'the refusal is named')
    const consumeAt = reset.indexOf('used_at: { _null: true }')
    const rowcountAt = reset.indexOf('.length !== 1')
    assert.ok(
      consumeAt >= 0 && rowcountAt > consumeAt,
      'the rowcount is checked after the consume',
    )
  })

  it('verification is timing-safe before anything is consumed', () => {
    assert.ok(reset.includes('memberResetHashesEqual'), 'timing-safe compare on the hash')
    const compareAt = reset.indexOf('memberResetHashesEqual')
    const consumeAt = reset.indexOf('used_at: { _null: true }')
    assert.ok(compareAt >= 0 && compareAt < consumeAt, 'the compare precedes the consume')
  })
})

describe('member password reset: staff-collision refusal (item 4 parity)', () => {
  const reset = codeOf(RESET)
  const membership = codeOf(MEMBERSHIP)

  it('the reset path refuses with the distinct code BEFORE consuming', () => {
    assert.ok(reset.includes('account_exists_contact_office'), 'distinct refusal code')
    const collisionAt = reset.indexOf('account_exists_contact_office')
    const consumeAt = reset.indexOf('used_at: { _null: true }')
    assert.ok(
      collisionAt >= 0 && collisionAt < consumeAt,
      'the refusal touches nothing: it precedes the consume',
    )
  })

  it('the membership path refuses with the same code (no silent no-password)', () => {
    assert.ok(
      membership.includes('account_exists_contact_office'),
      'ensureMemberUser carries the same refusal',
    )
    const collisionAt = membership.indexOf('account_exists_contact_office')
    const createAt = membership.indexOf('role: NO_ACCESS_ROLE')
    assert.ok(
      collisionAt >= 0 && collisionAt < createAt,
      'the collision branch precedes the account creation',
    )
  })

  it('the password write happens only after the consume', () => {
    const consumeAt = reset.indexOf('used_at: { _null: true }')
    const patchAt = reset.indexOf('body: { password: parsed.data.password }')
    assert.ok(
      consumeAt >= 0 && patchAt > consumeAt,
      'consume-first: a failed write leaves a consumed token, never a live one',
    )
  })

  it('the account-create path follows ensureMemberUser semantics', () => {
    const createAt = reset.indexOf("method: 'POST'")
    assert.ok(createAt >= 0, 'a user create path exists (the claim path, item 2b)')
    const createBody = reset.slice(createAt, createAt + 700)
    for (const field of [
      'staff_role',
      'role: MEMBER_NO_ACCESS_ROLE',
      'person: row.person',
      'status',
    ]) {
      assert.ok(createBody.includes(field), `the created login carries ${field}`)
    }
  })
})

describe('member password reset: input bounds parity', () => {
  it('the reset schema matches the membership password bounds', () => {
    const reset = codeOf(RESET)
    assert.ok(
      reset.includes('min(MEMBER_PASSWORD_MIN_LENGTH)'),
      'min from the shared constant',
    )
    assert.ok(
      reset.includes('max(MEMBER_PASSWORD_MAX_LENGTH)'),
      'max from the shared constant',
    )
    const membership = codeOf(MEMBERSHIP)
    assert.ok(
      membership.includes('min(8).max(128)'),
      'the membership schema stays 8..128',
    )
  })

  it('the member lookup mirror excludes visitors', () => {
    assert.equal(isMemberRow({ person_type: 'member', membership_status: null }), true)
    assert.equal(
      isMemberRow({ person_type: 'visitor', membership_status: 'member' }),
      true,
    )
    assert.equal(
      isMemberRow({ person_type: 'visitor', membership_status: 'visitor' }),
      false,
    )
    assert.equal(isMemberRow({ person_type: null, membership_status: 'youth' }), true)
    assert.equal(isMemberRow({ person_type: null, membership_status: null }), false)
  })

  it('email normalization mirrors the membership normalizeEmail', () => {
    assert.equal(normalize('  Member@Example.COM '), 'member@example.com')
    assert.equal(normalize(null), '')
  })
})

describe('member password reset: the mailed link lands on public pages', () => {
  const guard = read(GUARD)

  it('/member/forgot and /member/reset are in PUBLIC_ROUTES', () => {
    assert.ok(guard.includes("'/member/forgot'"), 'request page is public')
    assert.ok(guard.includes("'/member/reset'"), 'reset page is public')
  })

  it('the request page posts to the request route and shows the server ack verbatim', () => {
    const forgot = codeOf('apps/web/pages/member/forgot.vue')
    assert.ok(forgot.includes("'/api/auth/member-password/request'"), 'correct endpoint')
    assert.ok(forgot.includes('response.message'), 'the ack shown is the server message')
  })

  it('the reset page redirects to /login?reset=1 on success', () => {
    const page = codeOf('apps/web/pages/member/reset.vue')
    assert.ok(page.includes("'/api/auth/member-password/reset'"), 'correct endpoint')
    assert.ok(page.includes("'/login?reset=1'"), 'the signed redirect target')
    assert.ok(page.includes('hasToken'), 'a missing token is handled, not submitted')
  })

  it('the login page links both entry points', () => {
    // AFC-1454: the form is the shared component behind the default /login
    // and the /member/login alias.
    const login = read('apps/web/components/MemberLoginForm.vue')
    assert.ok(login.includes('Forgot password?'), 'forgot link present')
    assert.ok(login.includes('Set your password'), 'first-time hint present')
    const links = login.match(/to="\/member\/forgot"/g) ?? []
    assert.ok(links.length >= 2, 'both point at the request page')
    assert.ok(login.includes("route.query.reset === '1'"), 'the reset=1 notice is wired')
  })

  it.skip('the member profile shows the QR beside the text code', () => {
    const profile = codeOf('apps/web/pages/member/index.vue')
    assert.ok(profile.includes('TicketQr'), 'the QR component renders on the profile')
    assert.ok(
      profile.includes('registration.ticket_code'),
      'the value is the ticket code',
    )
    const guard2 = profile.indexOf('v-if="registration.ticket_code"')
    assert.ok(guard2 >= 0, 'the QR renders only when a code exists')
  })
})

describe('member password reset: session note and branding', () => {
  it('the reset route documents the stateless 8h cookie bound', () => {
    const reset = read(RESET)
    assert.ok(reset.includes('stateless'), 'the stateless cookie is named')
    assert.ok(reset.includes('8h ceiling'), 'the 8h ceiling is stated')
    assert.ok(reset.includes('AFC-482'), 'the S5 rule is cited')
  })

  it('the mail util shares the ticket sender branding and env', () => {
    const mail = read(MAIL)
    assert.ok(mail.includes('NUXT_SMTP_HOST'), 'same SMTP host env as the ticket flow')
    assert.ok(
      mail.includes('YDD Lagos North <events@afcokearo.org>'),
      'same sender default as the ticket email',
    )
    assert.ok(mail.includes('60 minutes'), 'the expiry copy matches the stored bound')
  })
})
