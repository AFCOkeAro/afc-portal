/**
 * Worker claim matching — pure contract.
 *
 * Surname + DOB is the whole proof at intake (no OTP channel is universal),
 * so the exact pass must be strict: normalised surname AND exact date, or
 * no link. Near-misses stay for manual review, never auto-linked.
 *
 * Run: node --test tests/web/worker-claim-match.contract.mjs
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

const { decideClaimReuse, exactClaimMatches, normalizeSurname } =
  await import('../../apps/web/server/utils/worker-claims.ts')

describe('normalizeSurname', () => {
  it('trims, lowercases and collapses whitespace', () => {
    assert.equal(normalizeSurname("  O'Neil  "), "o'neil")
    assert.equal(normalizeSurname('ALABI-ADE'), 'alabi-ade')
    assert.equal(normalizeSurname('O  Brien'), 'o brien')
    assert.equal(normalizeSurname('Adaeze123!'), 'adaeze')
    assert.equal(normalizeSurname(''), '')
    assert.equal(normalizeSurname(null), '')
  })
})

describe('decideClaimReuse', () => {
  it('returns the live claim instead of filing a duplicate', () => {
    assert.deepEqual(
      decideClaimReuse({
        existingClaim: { id: 'c1', status: 'pending' },
        linkedUser: false,
      }),
      { action: 'duplicate', claimId: 'c1', status: 'pending' },
    )
    assert.deepEqual(
      decideClaimReuse({
        existingClaim: { id: 'c2', status: 'approved' },
        linkedUser: true,
      }),
      { action: 'duplicate', claimId: 'c2', status: 'approved' },
    )
  })

  it('points linked workers at sign-in instead of re-queuing', () => {
    assert.deepEqual(decideClaimReuse({ existingClaim: null, linkedUser: true }), {
      action: 'already_linked',
    })
  })

  it('proceeds when nothing is on file', () => {
    assert.deepEqual(decideClaimReuse({ existingClaim: null, linkedUser: false }), {
      action: 'proceed',
    })
  })
})
describe('exactClaimMatches', () => {
  const rows = [
    {
      id: 'p1',
      first_name: 'Tanimowo',
      last_name: 'Onilude',
      date_of_birth: '1999-08-11',
      photo_file: null,
      branch: 'b1',
    },
    {
      id: 'p2',
      first_name: 'Tani',
      last_name: 'Onilude-Ade',
      date_of_birth: '1999-08-11',
      photo_file: null,
      branch: 'b1',
    },
    {
      id: 'p3',
      first_name: 'Tanimowo',
      last_name: 'Onilude',
      date_of_birth: '2000-01-01',
      photo_file: null,
      branch: 'b1',
    },
  ]

  it('matches exact surname + DOB only', () => {
    assert.deepEqual(
      exactClaimMatches(rows, 'Onilude', '1999-08-11').map((r) => r.id),
      ['p1'],
    )
  })

  it('is case- and space-insensitive', () => {
    assert.deepEqual(
      exactClaimMatches(rows, '  ONILUDE ', '1999-08-11').map((r) => r.id),
      ['p1'],
    )
  })

  it('never links on DOB alone or surname alone', () => {
    assert.deepEqual(exactClaimMatches(rows, 'Onilude', '2001-05-05'), [])
    assert.deepEqual(exactClaimMatches(rows, 'Adeyemi', '1999-08-11'), [])
  })

  it('needs both fields', () => {
    assert.deepEqual(exactClaimMatches(rows, '', '1999-08-11'), [])
    assert.deepEqual(exactClaimMatches(rows, 'Onilude', ''), [])
  })
})
