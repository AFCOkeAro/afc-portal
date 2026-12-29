/**
 * Member-supplied profile review — pure contract.
 *
 * A completed membership form is a claimed profile: submitted values
 * overwrite the stored row, and only keys that actually differ raise the
 * office review flag (a submit that changes nothing verifies without
 * queueing work). Empty equals empty, everything else compares trimmed.
 *
 * Run: node --test tests/web/member-profile-review.contract.mjs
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

const { diffProfileSnapshot, diffProfileUpdates, isProfileComplete } =
  await import('../../packages/shared/src/profile-completeness.ts')

describe('diffProfileUpdates', () => {
  it('returns no keys when nothing changed', () => {
    assert.deepEqual(
      diffProfileUpdates(
        { first_name: 'Ada', phone: '+2348012345678' },
        { first_name: 'Ada', phone: '+2348012345678' },
        ['first_name', 'phone'],
      ),
      [],
    )
  })

  it('treats null, undefined and blank as the same empty', () => {
    assert.deepEqual(
      diffProfileUpdates(
        { other_names: null, occupation: '   ' },
        { other_names: '', occupation: undefined },
        ['other_names', 'occupation'],
      ),
      [],
    )
  })

  it('lists keys whose trimmed text differs', () => {
    assert.deepEqual(
      diffProfileUpdates(
        { first_name: 'Ada', branch: 'old-id', marital_status: 'single' },
        { first_name: ' Ada ', branch: 'new-id', marital_status: 'single' },
        ['first_name', 'branch', 'marital_status'],
      ),
      ['branch'],
    )
  })

  it('only inspects the requested keys', () => {
    assert.deepEqual(
      diffProfileUpdates({ a: '1', b: '2' }, { a: 'CHANGED', b: '2' }, ['b']),
      [],
    )
  })

  it('flags null-to-value as a change (form filled a blank)', () => {
    assert.deepEqual(
      diffProfileUpdates({ occupation: null }, { occupation: 'Teacher' }, ['occupation']),
      ['occupation'],
    )
  })
})

describe('claimed profile completeness', () => {
  it('a fully filled form row counts as claimed', () => {
    assert.equal(
      isProfileComplete({
        first_name: 'Ada',
        last_name: 'Obi',
        gender: 'female',
        date_of_birth: '1990-01-01',
        phone: '+2348012345678',
        email: 'ada@example.com',
        address_house_number: '12',
        address_street: 'Church St',
        address_lga: 'Ifo',
        address_city: 'Ota',
        address_state: 'Ogun',
        address_country: 'Nigeria',
      }),
      true,
    )
  })
})

describe('diffProfileSnapshot', () => {
  it('captures before and after for changed keys only', () => {
    assert.deepEqual(
      diffProfileSnapshot(
        { first_name: 'Ada', phone: '+2348012345678', email: 'a@x.com' },
        { first_name: 'Adaeze', phone: '+2348012345678', email: 'a@x.com' },
        ['first_name', 'phone', 'email'],
      ),
      { first_name: { from: 'Ada', to: 'Adaeze' } },
    )
  })
  it('agrees with diffProfileUpdates on the changed set', () => {
    const existing = { a: '1', b: '2', c: null }
    const next = { a: 'CHANGED', b: '2', c: '' }
    const keys = ['a', 'b', 'c']
    assert.deepEqual(
      Object.keys(diffProfileSnapshot(existing, next, keys)),
      diffProfileUpdates(existing, next, keys),
    )
  })
  it('keeps nulls so decline can clear a newly set field', () => {
    assert.deepEqual(
      diffProfileSnapshot({ occupation: null }, { occupation: 'Teacher' }, [
        'occupation',
      ]),
      { occupation: { from: null, to: 'Teacher' } },
    )
  })
})
