/**
 * AFC-842 contract — Annual Leave under Church Office + leave requests.
 *
 * One register (requester, inclusive day count stamped server-side,
 * closed type/status sets, decisions ride the same row). The menu lives
 * under Church Office; capabilities travel with the entry.
 * AFC-896: surfaces merged — the page now lives as the Requests tab of
 * the Time Off section; /annual-leave redirects there. Registers, math
 * and flow unchanged.
 *
 * Run: node --test tests/web/annual-leave.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const sqlOf = (rel) => codeOf(rel).replace(/--[^\n]*/g, '')

const MIGRATION = 'services/directus/schema/migrations/20261028_0052_leave_requests.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261028_0052_leave_requests.down.sql'
const NAV = 'apps/web/utils/navigation.ts'
const PAGE = 'apps/web/pages/leave.vue'

function groupOf(src, to) {
  const needle = `to: '${to}',`
  let from = 0
  for (;;) {
    const at = src.indexOf(needle, from)
    assert.ok(at !== -1, `${to} is still a nav target`)
    const slice = src.slice(at, at + 400)
    const m = slice.match(/group: '([a-z]+)'/)
    if (m) return m[1]
    from = at + needle.length
  }
}

describe('AFC-842 leave register', () => {
  it('creates the requests table with closed type and status sets', () => {
    const src = sqlOf(MIGRATION)
    assert.match(src, /CREATE TABLE IF NOT EXISTS leave_requests/)
    assert.match(src, /compassionate/)
    assert.match(src, /cancelled/)
    assert.match(src, /end_date >= start_date/, 'end never precedes start')
  })

  it('grants the file/decide verbs and revokes PUBLIC', () => {
    const src = sqlOf(MIGRATION)
    assert.match(src, /GRANT SELECT ON leave_requests TO directus_app/)
    assert.match(src, /GRANT INSERT \(branch, zone, person, start_date/)
    assert.match(src, /GRANT DELETE ON leave_requests TO directus_app/)
    assert.match(src, /REVOKE ALL ON leave_requests FROM PUBLIC/)
  })

  it('the rollback refuses with rows and drops the table when empty', () => {
    const src = sqlOf(DOWN)
    assert.match(src, /refusing to roll back leave requests/)
    assert.match(src, /DROP TABLE IF EXISTS leave_requests/)
  })
})

describe('AFC-842 leave page and nav (AFC-896 merged tabs)', () => {
  it('Time Off is the single Church Office entry; Annual Leave is gone', () => {
    const src = codeOf(NAV)
    assert.equal(groupOf(src, '/leave'), 'office')
    assert.match(src, /requires: \['leave_balances', 'read'\]/)
    assert.doesNotMatch(src, /label: 'Annual Leave'/)
  })

  it('the old /annual-leave route redirects to the Requests tab', () => {
    const src = codeOf('apps/web/pages/annual-leave.vue')
    assert.match(src, /\/leave/)
    assert.match(src, /requests/)
    assert.match(src, /navigateTo/)
  })

  it('the page files, edits pending rows and decides approve/reject', () => {
    const src = codeOf(PAGE)
    assert.match(src, /createRequest/)
    assert.match(src, /decide\(row\.id, 'approved'\)/)
    assert.match(src, /decide\(row\.id, 'rejected'\)/)
    assert.match(src, /openEdit\(row\)/)
    assert.doesNotMatch(src, /withdraw\(row\.id\)/)
    assert.doesNotMatch(src, /'declined'/)
  })

  it('decisions stamp the decider on pending-only rows (no transition table)', () => {
    const src = codeOf('apps/web/server/api/leave-requests/[id].patch.ts')
    const workflow = codeOf('apps/web/server/utils/leave-workflow.ts')
    assert.match(workflow, /decided_by: actor/)
    assert.match(workflow, /decided_at: now/)
    assert.match(src, /not_pending/)
    assert.match(src, /not_requester/)
    assert.match(src, /not_own_decision/)
    assert.doesNotMatch(src, /TERMINAL/)
    assert.doesNotMatch(src, /invalid_transition/)
  })
})
