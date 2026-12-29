/**
 * History resend decisions — pure contract.
 *
 * A failed row may be retried exactly where it failed: same channel, same
 * contact, never redirected. Only ticket sends are replayable; everything
 * else fails closed with a named reason instead of an invented message.
 *
 * Run: node --test tests/web/comms-resend.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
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

const { resolveResendEligibility, suppressionHashesFor, contactMatchesRegistration } =
  await import('../../apps/web/server/utils/communication-resend.ts')

describe('resolveResendEligibility', () => {
  const base = {
    status: 'failed',
    hasRegistration: true,
    registrationActive: true,
    alreadySent: false,
    suppressed: false,
  }

  it('allows a failed ticket row with a live registration', () => {
    const result = resolveResendEligibility(base)
    assert.equal(result.ok, true)
    assert.equal(result.code, null)
  })

  it('refuses non-failed rows', () => {
    assert.equal(resolveResendEligibility({ ...base, status: 'sent' }).code, 'not_failed')
    assert.equal(
      resolveResendEligibility({ ...base, status: 'failed', hasRegistration: false })
        .code,
      'resend_not_supported',
    )
  })

  it('refuses cancelled registrations, opt-outs and already-sent tickets', () => {
    assert.equal(
      resolveResendEligibility({ ...base, registrationActive: false }).code,
      'registration_cancelled',
    )
    assert.equal(
      resolveResendEligibility({ ...base, suppressed: true }).code,
      'opted_out',
    )
    assert.equal(
      resolveResendEligibility({ ...base, alreadySent: true }).code,
      'already_sent',
    )
  })
})

describe('suppressionHashesFor', () => {
  it('hashes the as-typed form like the registration consent writer', () => {
    const [a] = suppressionHashesFor('+234 801 234 5678')
    assert.ok(a.startsWith('sha256:'))
    // Same string, same hash — cosmetic spacing is ignored.
    assert.deepEqual(suppressionHashesFor('+2348012345678'), [a])
    // But national/international spellings hash differently everywhere in
    // this codebase, so no mapping is invented here.
    assert.notDeepEqual(suppressionHashesFor('08012345678'), [a])
    const [emailHash] = suppressionHashesFor('You@Example.com')
    assert.ok(emailHash.startsWith('sha256:'))
    assert.deepEqual(suppressionHashesFor('you@example.com'), [emailHash])
  })

  it('returns no hashes for junk', () => {
    assert.deepEqual(suppressionHashesFor(''), [])
    assert.deepEqual(suppressionHashesFor('abc'), [])
  })
})

describe('contactMatchesRegistration', () => {
  it('matches emails case-insensitively', () => {
    assert.equal(
      contactMatchesRegistration('You@Example.com', { email: 'you@example.com' }),
      true,
    )
    assert.equal(
      contactMatchesRegistration('other@example.com', { email: 'you@example.com' }),
      false,
    )
  })

  it('matches phones across national and international spellings', () => {
    assert.equal(
      contactMatchesRegistration('+2348012345678', { phone: '+2348012345678' }),
      true,
    )
    assert.equal(
      contactMatchesRegistration('08012345678', { phone: '+2348012345678' }),
      true,
    )
    assert.equal(
      contactMatchesRegistration('2348012345678', { phone: '08012345678' }),
      true,
    )
    assert.equal(
      contactMatchesRegistration('+15551234567', { phone: '+2348012345678' }),
      false,
    )
    assert.equal(contactMatchesRegistration('', { phone: '+2348012345678' }), false)
  })
})
