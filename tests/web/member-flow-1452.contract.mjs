/**
 * AFC-1452 — member flow fixes.
 *
 * Part 1 is a REAL behavior test: `toApiRequestError` in useApi.ts is the
 * module-level error normalizer behind every portal API call. Its 401 branch
 * used to rewrite EVERY unauthorized response — including the login route's
 * own "Email address or password is incorrect" — into "Your session has
 * ended. Sign in again.", so a first-time sign-in failure read as an expired
 * session. This suite drives the real function with Nitro-shaped error
 * causes ({ response: { status, _data } }) and asserts the server's message
 * survives.
 *
 * Part 2 pins the membership password-verified continuation wiring (the
 * route runs behind Nitro, so the ordering and guards are source-level in
 * the repo's established style; the runtime half — wrong password keeps the
 * 409, right password continues to the event step — stays with QA
 * re-validation against staging).
 *
 * Run: node --test tests/web/member-flow-1452.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { toApiRequestError } from '../../apps/web/composables/useApi.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const membership = read('apps/web/server/api/public/membership.post.ts')

/** Shape a Nitro error the way useApi's caller receives it. */
function serverError(status, payload) {
  return { response: { status, _data: payload } }
}

describe('AFC-1452: 401 normalization keeps the server answer', () => {
  it('a login failure keeps "Email address or password is incorrect"', () => {
    const error = toApiRequestError(
      serverError(401, {
        statusCode: 401,
        statusMessage: 'Email address or password is incorrect',
        data: { code: 'invalid_credentials' },
      }),
      'POST',
      '/api/auth/login',
    )
    assert.equal(error.status, 401)
    assert.equal(error.code, 'invalid_credentials')
    assert.equal(error.message, 'Email address or password is incorrect')
    assert.doesNotMatch(error.message, /session has ended/)
  })

  it('an unauthenticated staff call keeps "Sign in to continue"', () => {
    const error = toApiRequestError(
      serverError(401, {
        statusCode: 401,
        statusMessage: 'Sign in to continue',
        data: { code: 'unauthenticated' },
      }),
      'GET',
      '/api/people',
    )
    assert.equal(error.code, 'unauthenticated')
    assert.equal(error.message, 'Sign in to continue')
  })

  it('a member OTP failure keeps its own message and code', () => {
    const error = toApiRequestError(
      serverError(401, {
        statusCode: 401,
        statusMessage: 'That code is not valid or has expired',
        data: { code: 'member_otp_invalid' },
      }),
      'POST',
      '/api/auth/member-otp/verify',
    )
    assert.equal(error.code, 'member_otp_invalid')
    assert.equal(error.message, 'That code is not valid or has expired')
  })

  it('a message-less 401 still falls back to the session-expired blanket', () => {
    const error = toApiRequestError(
      serverError(401, { statusCode: 401 }),
      'GET',
      '/api/auth/me',
    )
    assert.equal(error.code, 'unauthenticated')
    assert.equal(error.message, 'Your session has ended. Sign in again.')
  })

  it('non-401 statuses are untouched', () => {
    const error = toApiRequestError(
      serverError(403, {
        statusCode: 403,
        data: { code: 'forbidden', message: 'You do not have access to that.' },
      }),
      'GET',
      '/api/finance',
    )
    assert.equal(error.status, 403)
    assert.equal(error.code, 'forbidden')
    assert.equal(error.message, 'You do not have access to that.')
  })
})

describe('AFC-1452: membership password-verified continuation', () => {
  it('the verifier exists with member-only and staff-refusal guards', () => {
    assert.match(membership, /async function verifyPasswordClaim/)
    assert.match(
      membership,
      /String\(user\.staff_role \?\? 'none'\) !== 'none' \|\|\s*String\(user\.role \?\? ''\) !== NO_ACCESS_ROLE/,
      'only a No-Access member login may prove identity',
    )
  })

  it('wrong-password answers stay a 409; infrastructure errors surface as 5xx', () => {
    assert.match(
      membership,
      /if \(error instanceof DirectusAuthError\) return undefined/,
      'credentials failure -> no claim, unchanged 409',
    )
    assert.match(
      membership,
      /throw error\s*\n\s*}\n\s*const personId/,
      'non-auth failure re-throws (a Directus outage must not read as membership_exists)',
    )
  })

  it('the handler only tries the password proof on a partial match, after the exact match misses', () => {
    const fallback = membership.indexOf('if (!exact && existing.length > 0)')
    const deadEnd = membership.indexOf("'membership_exists'")
    const exactBlock = membership.indexOf('if (exact) {')
    assert.ok(fallback > -1 && exactBlock > -1)
    assert.ok(fallback < exactBlock, 'the proof runs before the claim block')
    assert.ok(deadEnd > -1)
    assert.ok(fallback < deadEnd, 'the unchanged 409 still stands behind the proof')
  })

  it('the claim response carries both evidence flags for the office audit trail', () => {
    assert.match(membership, /password_verified: passwordVerified/)
    assert.match(membership, /identity_token_verified: tokenVerified/)
  })

  it('the exact-match behaviour is untouched: same supersede comment, same token shape', () => {
    assert.match(membership, /A completed form is a claimed profile/)
    assert.match(
      membership,
      /membership_token: signMembershipToken\(event, \{\s*pid: exact\.id/,
    )
  })
})

describe('AFC-1452: the membership_token claim channel', () => {
  it('membership.post honours a signed claim only at the submitted contact', () => {
    assert.match(membership, /verifyMembershipToken\(event, form\.membership_token\)/)
    assert.match(
      membership,
      /claimEmail === email && claimPhone === canonicalPhoneDigits\(phone\)/,
      'the proof must travel with THIS submission, not just any valid claim',
    )
    assert.match(
      membership,
      /membership_token: z\s*\n?\s*\.string\(\)/,
      'the schema accepts the claim',
    )
  })

  it('member-profile mints the claim AFTER the password proof, for verify and create both', () => {
    const profile = read('apps/web/server/api/public/member-profile.post.ts')
    assert.match(
      profile,
      /import \{ signMembershipToken \} from '\.\.\/\.\.\/utils\/membership-token'/,
    )
    const verifyBranch = profile.indexOf("if (form.intent === 'verify')")
    const mint = profile.indexOf('membership_token: signMembershipToken(event, {')
    assert.ok(verifyBranch > -1 && mint > -1)
    assert.ok(
      mint > verifyBranch,
      'the claim is minted after both proof branches, never before',
    )
    assert.match(profile, /tv: true/, 'the claim records the Turnstile proof')
  })

  it('the WP layer carries the claim end to end', () => {
    const functionsPhp = read('services/wp/theme/afc-pathway-child/functions.php')
    assert.match(
      functionsPhp,
      /\$membership_token = isset\( \$_POST\['membership_token'\] \)/,
    )
    assert.match(functionsPhp, /'membership_token'\s+=> \$membership_token/)
    const profileJs = read(
      'services/wp/theme/afc-pathway-child/assets/registration-profile.js',
    )
    assert.match(profileJs, /tokenInput\.name = 'membership_token'/)
    assert.match(profileJs, /payload\.data\.membership_token/)
  })
})
