/**
 * Teacher's Conference eligibility — discipline / transfer lock contract.
 *
 * A worker on discipline or an approved outbound transfer must appear in the
 * lower unavailable list, cannot be marked in the UI, and is rejected by the
 * attendance/assignment APIs until the restriction is lifted. Applies to both
 * the Sunday School Teacher's Conference page and the weekly conference-centre
 * attendance roster.
 *
 * Run: node --test tests/web/teacher-conference-eligibility.contract.mjs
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

const helper = codeOf('apps/web/server/utils/worker-availability.ts')
const util = codeOf('apps/web/server/utils/teaching-workers.ts')
const get = codeOf('apps/web/server/api/sunday-school/teacher-conferences/[id].get.ts')
const post = codeOf(
  'apps/web/server/api/sunday-school/teacher-conferences/[id]/attendance.post.ts',
)
const page = codeOf('apps/web/pages/sunday-school/teachers-conference.vue')
const rosterGet = codeOf(
  'apps/web/server/api/attendance/sheets/conference-roster/index.get.ts',
)
const rosterPeople = codeOf(
  'apps/web/server/api/attendance/sheets/conference-roster/people.get.ts',
)
const sheetPut = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
const weekly = codeOf('apps/web/pages/attendance/weekly/index.vue')

describe('Teacher Conference discipline/transfer eligibility', () => {
  it('detects approved outbound transfers from the current home branch', () => {
    assert.match(helper, /export async function fetchTransferredOutIds/)
    assert.match(helper, /'\/items\/transfers'/)
    assert.match(helper, /'approved', 'completed'/)
    assert.match(helper, /other_branch/)
    assert.match(helper, /String\(current\.branch \?\? ''\) !== from/)
    assert.match(helper, /\(to && to !== from\) \|\| \(!to && outside !== ''\)/)
  })

  it('marks disciplined and externally transferred workers unavailable in the loader', () => {
    assert.match(util, /includeUnavailable\?: boolean/)
    assert.match(util, /personStatus === 'disciplined'/)
    assert.match(util, /fetchTransferredOutIds\(event, base\)/)
    assert.match(util, /'transferred'/)
    assert.match(util, /attendance_blocked: unavailableReason !== null/)
    assert.match(
      util,
      /options\.includeUnavailable === true \|\| !row\.attendance_blocked/,
    )
  })

  it('refuses to assign a disciplined or transferred worker to teaching attendance/roster', () => {
    assert.match(util, /person\.status \?\? 'active'\) === 'disciplined'/)
    assert.match(util, /worker_unavailable/)
    assert.match(util, /Worker is on discipline/)
    assert.match(util, /fetchTransferredOutIds\(event, \[person\]\)/)
    assert.match(util, /Worker has been transferred out/)
  })

  it('loads all teachers for the conference detail but keeps unavailable metadata', () => {
    assert.match(get, /includeUnavailable: true/)
  })

  it('server attendance API rejects marks for blocked workers and never writes them', () => {
    assert.match(post, /includeUnavailable: true/)
    assert.match(post, /attendance_blocked/)
    assert.match(post, /worker_unavailable/)
    assert.match(post, /on discipline cannot be marked/)
    assert.match(post, /transferred worker cannot be marked/)
    assert.match(post, /markableStatusMap/)
    assert.match(post, /if \(blocked\.has\(personId\)\) continue/)
    assert.match(post, /markableTeachers/)
    assert.match(post, /for \(const teacher of markableTeachers\)/)
  })

  it('UI shows unavailable workers in the lower list with no controls', () => {
    assert.match(page, /unavailable_reason\?: 'disciplined' \| 'transferred' \| null/)
    assert.match(page, /const unavailableTeachers = computed/)
    assert.match(page, /const markableTeachers = computed/)
    assert.match(page, /Unavailable — no attendance marking/)
    assert.match(page, /On discipline — attendance disabled until lifted by authority/)
    assert.match(page, /Transferred out — attendance disabled for this branch/)
    assert.match(page, /for \(const teacher of markableTeachers\.value\)/)
    assert.match(page, /if \(teacher\.unavailable_reason\) continue/)
  })
})

describe('Weekly conference-centre roster discipline/transfer lock', () => {
  it('marks unavailable workers and sorts them into the lower group', () => {
    assert.match(rosterGet, /fetchTransferredOutIds\(event, \[/)
    assert.match(rosterGet, /unavailableReason =/)
    assert.match(rosterGet, /transferredOut\.has\(personId\)/)
    assert.match(rosterGet, /transferred: unavailableReason === 'transferred'/)
    assert.match(rosterGet, /unavailable_reason: unavailableReason/)
    assert.match(rosterGet, /mark_status: unavailableReason \? 'absent'/)
    assert.match(rosterGet, /aUnavailable !== bUnavailable/)
    assert.match(rosterGet, /aUnavailable - bUnavailable/)
  })

  it('excludes blocked workers from conference guest search', () => {
    assert.match(rosterPeople, /fetchTransferredOutIds\(event, candidates\)/)
    assert.match(rosterPeople, /row\.status !== 'disciplined'/)
    assert.match(rosterPeople, /!transferredOut\.has\(String\(row\.id\)\)/)
  })

  it('server rejects blocked marks and skips writing them', () => {
    assert.match(sheetPut, /fetchTransferredOutIds\(event, \[/)
    assert.match(sheetPut, /mark\.status !== 'absent'/)
    assert.match(sheetPut, /disciplined_cannot_attend/)
    assert.match(sheetPut, /transferred_cannot_attend/)
    assert.match(sheetPut, /const markableMarks = marks\.filter/)
    assert.match(sheetPut, /for \(const mark of markableMarks\)/)
  })

  it('weekly roster UI puts unavailable rows lower with no attendance controls', () => {
    assert.match(weekly, /transferred\?: boolean/)
    assert.match(weekly, /function rosterUnavailableReason/)
    assert.match(weekly, /function isRosterUnavailable/)
    assert.match(weekly, /const sortedRosterRows = computed/)
    assert.match(weekly, /v-for="row in sortedRosterRows"/)
    assert.match(weekly, /v-else-if="rosterUnavailableReason\(row\) === 'transferred'"/)
    assert.match(weekly, /Transferred out/)
    assert.match(weekly, /:disabled="isRosterUnavailable\(row\)"/)
    assert.match(
      weekly,
      /v-if="!isRosterUnavailable\(row\) && row\.mark_status !== 'present'"/,
    )
    assert.match(weekly, /On discipline — no attendance/)
    assert.match(weekly, /Transferred out — no attendance/)
    assert.match(weekly, /filter\(\(row: RosterPerson\) => !isRosterUnavailable\(row\)\)/)
  })
})
