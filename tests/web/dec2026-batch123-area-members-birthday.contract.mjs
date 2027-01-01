import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 123 — area-wide wedding/funeral member list and Birthday Celebration', () => {
  it('returns all active members in the branch area from the attendance catalogues', () => {
    const cat = read('apps/web/server/api/attendance/sheets/catalogues.get.ts')
    assert.match(cat, /area\?: string \| null/)
    assert.match(cat, /loadAreaMembers\(/)
    assert.match(cat, /filter: \{ area: \{ _eq: areaId \} \}/)
    assert.match(cat, /const areaPeople = await weeklyFetch/)
    assert.match(cat, /branch: \{ _in: branchIds \}/)
    assert.match(cat, /areaMembers,/)
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /const areaMembers = ref/)
    assert.match(weekly, /const areaMemberOptions = computed/)
    assert.match(weekly, /areaMembers\.value =/)
    assert.match(weekly, /:items="areaMemberOptions"/)
    assert.match(weekly, /:items="memberOptions"/)
    // Special wedding/funeral selects use area options while child dedications keep branch options.
    const peopleDetails = weekly.indexOf(
      '<h3 class="text-sm font-semibold">People details</h3>',
    )
    const childDed = weekly.indexOf('data-testid="child-dedications"')
    const specialSection = weekly.slice(peopleDetails, peopleDetails + 8000)
    assert.match(specialSection, /:items="areaMemberOptions"/)
    assert.ok(peopleDetails < childDed)
  })

  it('allows area members in server-side wedding/funeral link validation and report edits', () => {
    const put = read('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /allowedSpecialBranchIds/)
    assert.match(put, /listAreaBranchIds\(event, areaLookupToken, branchAreaId\)/)
    assert.match(put, /allowedBranchIds: allowedSpecialBranchIds/)
    const helper = read('apps/web/server/utils/special-programme-people.ts')
    assert.match(helper, /allowedBranchIds\?: string\[\] \| null/)
    assert.match(
      helper,
      /const allowed = new Set\(input\.allowedBranchIds\.map\(String\)\)/,
    )
    assert.match(helper, /selected branch or its area/)
    const patch = read('apps/web/server/api/reports/programmes/[id].patch.ts')
    assert.match(patch, /areaBranchIds/)
    assert.match(patch, /\[\'wedding\', \'funeral\'\]\.includes\(String\(programme\)\)/)
    assert.match(patch, /selected branch or its area/)
    const modal = read('apps/web/components/ProgrammeReportView.vue')
    assert.match(modal, /editAreaMembers/)
    assert.match(modal, /\/api\/attendance\/sheets\/catalogues/)
    assert.match(modal, /editAreaMemberOptions/)
  })

  it('adds Birthday Celebration to special programmes and migration 0294', () => {
    const shared = read('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(shared, /'birthday_celebration'/)
    assert.match(shared, /birthday_celebration: 'Birthday Celebration'/)
    const migPath =
      'services/directus/schema/migrations/20261229_0294_birthday_special_program.sql'
    assert.ok(existsSync(path.join(root, migPath)))
    const downPath =
      'services/directus/schema/migrations/rollback/20261229_0294_birthday_special_program.down.sql'
    assert.ok(existsSync(path.join(root, downPath)))
    const mig = read(migPath)
    assert.match(mig, /birthday_celebration/)
    assert.match(mig, /attendance_sheets_special_program_check/)
    assert.ok(existsSync(path.join(root, 'tests/db/87w_birthday_special_program.sql')))
  })
})
