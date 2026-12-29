import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('member profile fetch (verified prefill for step 1b)', () => {
  const src = codeOf('apps/web/server/api/public/member-profile.post.ts')

  it('validates identity plus a password and an intent', () => {
    assert.match(src, /surname: z\.string\(\)\.trim\(\)\.min\(1\)/)
    assert.match(src, /password: z\.string\(\)\.min\(8\)/)
    assert.match(src, /intent: z\.enum\(\['verify', 'create'\]\)/)
  })

  it('verifies humanity and throttles callers', () => {
    assert.match(src, /verifyTurnstile/)
    assert.match(src, /checkPublicRateLimit/)
  })

  it('only serves an exact single-person match', () => {
    assert.match(src, /matchIdentityPerson\(candidates, contact\)/)
    assert.match(src, /match\.status !== 'one'/)
    assert.match(src, /member_profile_ambiguous/)
  })

  it('verify needs the password of an existing member login', () => {
    assert.match(src, /\/auth\/login/)
    assert.match(src, /invalid_login/)
    assert.match(src, /no_login/)
  })

  it('create mints a first login only when none exists', () => {
    assert.match(src, /has_login/)
    assert.match(src, /MEMBER_NO_ACCESS_ROLE/)
    assert.match(src, /staff_role: 'none'/)
  })

  it('refuses staff accounts instead of handing out member access', () => {
    assert.match(src, /account_exists_contact_office/)
  })

  it('answers an explicit profile shape — never the raw row', () => {
    assert.match(src, /first_name: text\(stored\.first_name\)/)
    assert.match(src, /branch_code: branchCode/)
    assert.match(src, /has_login: true/)
    assert.doesNotMatch(src, /\.\.\.stored/)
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
