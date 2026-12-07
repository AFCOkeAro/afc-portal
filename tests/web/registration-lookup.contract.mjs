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
})
