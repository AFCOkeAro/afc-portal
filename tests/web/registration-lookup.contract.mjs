import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('registration identity check (step 0 of the public form)', () => {
  const src = codeOf('apps/web/server/api/public/registration-lookup.post.ts')

  it('validates surname plus at least one contact channel', () => {
    assert.match(src, /surname: z\.string\(\)\.trim\(\)\.min\(1\)/)
    assert.match(src, /hasMatchableContact\(contact\)/)
  })

  it('verifies humanity and throttles callers like the membership route', () => {
    assert.match(src, /verifyTurnstile/)
    assert.match(src, /checkPublicRateLimit/)
  })

  it('answers a tri-state with no person data', () => {
    assert.match(src, /matchIdentityPerson\(candidates, contact\)/)
    assert.match(src, /status:\s+match\.status === 'one' \? 'exact'/)
    assert.match(src, /'possible'/)
    assert.match(src, /'none'/)
  })

  it('answers with the status only — no person payload', () => {
    assert.match(src, /return \{\s+data: \{\s+status:/)
    assert.doesNotMatch(src, /person_id/)
    assert.doesNotMatch(src, /membership_token/)
  })

  it('reads through the server token, never a visitor session', () => {
    assert.match(src, /directusServerToken/)
    assert.doesNotMatch(src, /getPortalScope/)
    assert.doesNotMatch(src, /requireSession/)
  })

  it('accepts the WP server key instead of a user token (single submit challenge)', () => {
    const at = src.indexOf('hasValidWpServerKey(event)')
    assert.ok(at !== -1, 'consults the server key')
    assert.ok(
      at < src.indexOf('bot_verification_required'),
      'key short-circuits before token enforcement'
    )
  })
})

describe('wp server key (pre-check trust for the single-challenge form)', () => {
  const src = codeOf('apps/web/server/utils/wp-server-key.ts')

  it('reads a dedicated header, never the body', () => {
    assert.match(src, /x-afc-wp-key/)
    assert.doesNotMatch(src, /turnstile_token/)
  })

  it('compares in constant time and never matches an empty key', () => {
    assert.match(src, /timingSafeEqual/)
    assert.match(src, /expected === '' \|\| presented === ''/)
  })

  it('reads the key from server-only runtime config', () => {
    assert.match(src, /wpInternalKey/)
    assert.doesNotMatch(src, /NUXT_PUBLIC_/)
  })
})
