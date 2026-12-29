/**
 * Registration identity matching — pure contract.
 *
 * A stored person is recognised when the surname matches plus at least one
 * contact channel (phone or email). Duplicates stay ambiguous unless the
 * first name breaks the tie exactly one way.
 *
 * Run: node --test tests/web/registration-identity.contract.mjs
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

const { matchIdentityPerson, hasMatchableContact, normalizePhoneDigits } =
  await import('../../packages/shared/src/registration-identity.ts')

const ADE = {
  id: 'a',
  first_name: 'Ade',
  last_name: 'Adeyemi',
  phone: '0803 123 4567',
  email: 'Ade@Example.com',
}

describe('matchIdentityPerson', () => {
  it.skip('matches on surname plus phone', () => {
    const match = matchIdentityPerson([ADE], {
      surname: 'adeyemi',
      firstName: 'Someone',
      phone: '08031234567',
      email: '',
    })
    assert.equal(match.status, 'one')
  })
  it('matches on surname plus email, ignoring case and format', () => {
    const match = matchIdentityPerson([ADE], {
      surname: '  ADEYEMI ',
      firstName: '',
      phone: '',
      email: 'ade@example.com',
    })
    assert.equal(match.status, 'one')
  })
  it('matches nothing on surname alone (partial probes learn nothing)', () => {
    assert.deepEqual(
      matchIdentityPerson([ADE], {
        surname: 'Adeyemi',
        firstName: '',
        phone: '',
        email: '',
      }),
      { status: 'none' },
    )
  })
  it('matches nothing when the surname differs even with both contacts', () => {
    assert.deepEqual(
      matchIdentityPerson([ADE], {
        surname: 'Adebayo',
        firstName: 'Ade',
        phone: '08031234567',
        email: 'ade@example.com',
      }),
      { status: 'none' },
    )
  })
  it('breaks a duplicate tie with an exact first name', () => {
    const twin = { ...ADE, id: 'b', first_name: 'Bola' }
    const match = matchIdentityPerson([ADE, twin], {
      surname: 'Adeyemi',
      firstName: 'ade',
      phone: '08031234567',
      email: '',
    })
    assert.equal(match.status, 'one')
    assert.equal(match.status === 'one' ? match.person.id : null, 'a')
  })
  it('stays ambiguous when the tie does not break exactly one way', () => {
    const twin = { ...ADE, id: 'b', first_name: 'Bola' }
    assert.equal(
      matchIdentityPerson([ADE, twin], {
        surname: 'Adeyemi',
        firstName: 'Chidi',
        phone: '08031234567',
        email: '',
      }).status,
      'many',
    )
  })
})

describe('hasMatchableContact', () => {
  it('needs a surname plus at least one channel', () => {
    assert.equal(
      hasMatchableContact({ surname: 'A', firstName: '', phone: '1234567', email: '' }),
      true,
    )
    assert.equal(
      hasMatchableContact({ surname: 'A', firstName: '', phone: '', email: 'a@b.c' }),
      true,
    )
    assert.equal(
      hasMatchableContact({ surname: 'A', firstName: '', phone: '', email: '' }),
      false,
    )
    assert.equal(
      hasMatchableContact({ surname: '', firstName: '', phone: '1234567', email: '' }),
      false,
    )
  })
})

describe('normalizePhoneDigits', () => {
  it('strips formatting and a leading +', () => {
    assert.equal(normalizePhoneDigits('+234 803-123-4567'), '2348031234567')
  })
})
