/**
 * AFC-1476 Dec 2026 batch 43 contract:
 * - Guardian integrity: only active adult (18+) person records can be linked,
 *   never self, another minor, archived/missing records or circular chains.
 * - Guardian/child relationships auto-create or join a household; role is
 *   "relative" when the surnames differ, otherwise "child".
 * - Migration 0254 enforces the same guard in Postgres, repairs invalid links
 *   and reclassifies different-surname children as relatives.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('Guardian integrity and automatic guardian households', () => {
  it('validates guardian records centrally (adult, active, not self or a cycle)', () => {
    const util = codeOf('apps/web/server/utils/guardian-household.ts')
    assert.match(util, /export function isAdultGuardianRow/)
    assert.match(util, /export function isEligibleGuardianRow/)
    assert.match(util, /export async function validateGuardianForPerson/)
    assert.match(util, /A person cannot be their own guardian/)
    assert.match(util, /A guardian must be an adult \(18\+\), not another minor/)
    assert.match(util, /The guardian record must be active/)
    assert.match(util, /That guardian record was not found/)
    assert.match(util, /guardian_cycle/)
    assert.match(util, /for \(let depth = 0; nextId && depth < 32; depth \+= 1\)/)

    const shared = codeOf('packages/shared/src/schemas/person.ts')
    assert.match(shared, /Choose the guardian from an adult person record/)
    assert.match(
      shared,
      /\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}/i,
    )
  })

  it('auto-creates or joins a household with child/relative by surname', () => {
    const util = codeOf('apps/web/server/utils/guardian-household.ts')
    assert.match(util, /export async function ensureGuardianHousehold/)
    assert.match(util, /export function sameGuardianFamilyName/)
    assert.match(util, /export function guardianChildRole/)
    assert.match(
      util,
      /return sameGuardianFamilyName\(child, guardian\) \? 'child' : 'relative'/,
    )
    assert.match(util, /Auto-created from guardian\/child relationship/)
    assert.match(util, /guardian\.household && !child\.household/)
    assert.match(util, /!guardian\.household && child\.household/)
    assert.match(util, /household_role: 'head_of_household'/)
    assert.match(util, /household_role: childRole/)
  })

  it('wires validation and household creation into every guardian-write path', () => {
    for (const rel of [
      'apps/web/server/api/people/index.post.ts',
      'apps/web/server/api/people/[id].patch.ts',
      'apps/web/server/api/sunday-school/[id]/guardian.post.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /validateGuardianForPerson/, rel)
      assert.match(src, /ensureGuardianHousehold/, rel)
    }
    const create = codeOf('apps/web/server/api/people/index.post.ts')
    assert.match(create, /findScopedItem\(event, scope, 'people', form\.guardian/)
    const membership = codeOf('apps/web/server/api/public/membership.post.ts')
    assert.match(membership, /isEligibleGuardianRow\(row\)/)
    assert.match(membership, /ensureGuardianHousehold/)
    const identity = codeOf('apps/web/server/utils/registration-identity.ts')
    assert.match(identity, /isEligibleGuardianRow\(row\)/)
    assert.match(
      identity,
      /ensureGuardianHousehold\(event, serverToken, pid, guardianId\)/,
    )
    const imports = codeOf('apps/web/server/api/imports/[domain].post.ts')
    assert.match(imports, /ensureGuardianHousehold/)
    const merge = codeOf('apps/web/server/api/people/merge.post.ts')
    assert.match(merge, /validateGuardianForPerson\(event, adminToken, winnerId, null\)/)
    assert.match(merge, /ensureGuardianHousehold/)
  })

  it('limits the guardian picker to active adult people in scope', () => {
    const modal = codeOf('apps/web/components/PeopleFormModal.vue')
    assert.match(modal, /<EntitySelect/)
    assert.match(modal, /usePersonSearch\(\{ query: \{ eligible_guardian: '1' \} \}\)/)
    assert.match(modal, /option\.value !== props\.person\?\.id/)
    assert.match(modal, /active adult \(18\+\) person record/)
    const search = codeOf('apps/web/composables/usePersonSearch.ts')
    assert.match(search, /query\?: Record<string, string \| number \| undefined>/)
    assert.match(search, /\.\.\.\(options\.query \?\? \{\}\)/)
    const list = codeOf('apps/web/server/api/people/index.get.ts')
    assert.match(list, /query\.eligible_guardian === '1'/)
    assert.match(list, /eligibleGuardianFilter/)
    assert.match(list, /date_of_birth: \{ _lte: adultCutoff \}/)
    assert.match(list, /status: \{ _eq: 'active' \}/)
  })

  it('ships migration 0254 with trigger, repair, relative-role backfill and rollback', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261222_0254_people_guardian_integrity.sql',
        ),
      ),
    )
    const up = read(
      'services/directus/schema/migrations/20261222_0254_people_guardian_integrity.sql',
    )
    assert.match(up, /CREATE OR REPLACE FUNCTION people_guardian_validate/)
    assert.match(up, /CREATE TRIGGER people_guardian_integrity_check/)
    assert.match(up, /BEFORE INSERT OR UPDATE OF guardian ON people/)
    assert.match(up, /a guardian must be an adult \(18\+\), not another minor/)
    assert.match(up, /guardian chain cannot loop back to this person/)
    assert.match(up, /profile_review_pending = true/)
    assert.match(up, /SET household_role = 'relative'/)
    assert.match(up, /NOT \(pairs\.child_tokens && pairs\.guardian_tokens\)/)
    const down = read(
      'services/directus/schema/migrations/rollback/20261222_0254_people_guardian_integrity.down.sql',
    )
    assert.doesNotMatch(down, /DROP TRIGGER/)
    assert.doesNotMatch(down, /DROP FUNCTION/)
    assert.match(down, /intentionally retained/)
    assert.match(down, /reopen the invalid/)
    assert.ok(existsSync(path.join(root, 'tests/db/185_people_guardian_integrity.sql')))
  })
})
