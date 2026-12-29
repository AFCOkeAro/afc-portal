/**
 * Immediate team assignment — pure picker contract.
 *
 * Smallest eligible team wins; ties break randomly; gender scopes respected;
 * unknown gender prefers mixed but still lands when only gendered teams exist.
 *
 * Run: node --test tests/web/immediate-team.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  eligibleTeams,
  pickImmediateTeam,
  teamDisplayName,
} from '../../apps/web/server/utils/event-teams.ts'

const TEAMS = [
  { id: 't-jasper', name: 'Jasper', color_name: 'Red', gender_scope: 'mixed', sort: 0 },
  {
    id: 't-emerald',
    name: 'Emerald',
    color_name: 'Green',
    gender_scope: 'mixed',
    sort: 1,
  },
  { id: 't-mens', name: 'Caleb', color_name: 'Blue', gender_scope: 'male', sort: 2 },
  { id: 't-womens', name: 'Esther', color_name: 'Gold', gender_scope: 'female', sort: 3 },
]

describe('teamDisplayName', () => {
  it('renders Name – Colour', () => {
    assert.equal(teamDisplayName({ name: 'Jasper', color_name: 'Red' }), 'Jasper – Red')
    assert.equal(teamDisplayName({ name: 'Jasper', color_name: '' }), 'Jasper')
    assert.equal(teamDisplayName({ name: '', color_name: 'Red' }), '')
  })
})

describe('eligibleTeams', () => {
  it('male sees male + mixed', () => {
    const pool = eligibleTeams(TEAMS, 'male')
      .map((t) => t.id)
      .sort()
    assert.deepEqual(pool, ['t-emerald', 't-jasper', 't-mens'])
  })
  it('female sees female + mixed', () => {
    const pool = eligibleTeams(TEAMS, 'female')
      .map((t) => t.id)
      .sort()
    assert.deepEqual(pool, ['t-emerald', 't-jasper', 't-womens'])
  })
  it('unknown prefers mixed, falls back to all when no mixed exist', () => {
    assert.deepEqual(
      eligibleTeams(TEAMS, null)
        .map((t) => t.id)
        .sort(),
      ['t-emerald', 't-jasper'],
    )
    const genderedOnly = TEAMS.filter((t) => t.gender_scope !== 'mixed')
    assert.equal(eligibleTeams(genderedOnly, null).length, 2)
  })
})

describe('pickImmediateTeam', () => {
  it('picks the smallest team', () => {
    const counts = new Map([
      ['t-jasper', 5],
      ['t-emerald', 2],
      ['t-mens', 4],
    ])
    const picked = pickImmediateTeam(TEAMS, counts, 'male', () => 0)
    assert.equal(picked?.id, 't-emerald')
  })
  it('breaks ties randomly (stubbed)', () => {
    const counts = new Map()
    const first = pickImmediateTeam(TEAMS.slice(0, 2), counts, null, () => 0)
    const last = pickImmediateTeam(TEAMS.slice(0, 2), counts, null, () => 0.99)
    assert.equal(first?.id, 't-jasper')
    assert.equal(last?.id, 't-emerald')
  })
  it('returns null with no teams', () => {
    assert.equal(pickImmediateTeam([], new Map(), null), null)
  })
})
