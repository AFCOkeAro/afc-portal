import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 121 — attendance follow-ups', () => {
  it('keeps blessings alongside worship and retreats/rally capture and reorders dedications/newcomers before Bible Study', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(
      weekly,
      /const showBlessings = computed\([\s\S]{0,160}kind\.value === 'sunday'[\s\S]{0,160}kind\.value === 'special'/,
    )
    assert.match(weekly, /Record salvations, sanctification/)
    assert.match(weekly, /v-if="showBlessings"/)
    assert.match(weekly, /Draft auto-saved locally/)
    assert.match(weekly, /localStorage/)
    assert.match(weekly, /restoreDraft/)
    assert.match(weekly, /clearDraft/)
    const services = weekly.indexOf('v-for="service in services"')
    const blessings = weekly.indexOf('Record salvations, sanctification')
    const child = weekly.indexOf('data-testid="child-dedications"')
    const newcomer = weekly.indexOf('data-testid="newcomers-bio"')
    const bible = weekly.indexOf('<!-- Bible Study sections')
    assert.ok(services < blessings, 'blessings after services / alongside attendance')
    assert.ok(blessings < child && child < newcomer, 'child dedications then newcomers')
    assert.ok(newcomer < bible, 'child dedications and newcomers are before Bible Study')
    const page = read('apps/web/pages/attendance/index.vue')
    assert.doesNotMatch(page, /AttendanceBlessingsReport/)
    assert.doesNotMatch(page, /<iframe/)
  })

  it('removes iframe embedding and shows the Record submenu on the full weekly page', () => {
    const page = read('apps/web/pages/attendance/index.vue')
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.doesNotMatch(page, /<iframe/)
    assert.doesNotMatch(weekly, /<iframe/)
    assert.match(weekly, /recordNavItems/)
    for (const label of [
      'Worship',
      'Bible Study',
      'Teachers Conference',
      'Retreats & Rally',
      'Past attendance',
    ]) {
      assert.ok(weekly.includes(label))
    }
    assert.match(page, /:to="recordLink"/)
  })

  it('shows all special programme categories with blessings/newcomers and separate special report tab', () => {
    const page = read('apps/web/pages/attendance/index.vue')
    assert.match(page, /Worship report/)
    assert.match(page, /Special programmes report/)
    const report = read('apps/web/components/AttendanceReportView.vue')
    assert.match(report, /worship_only: 'true'/)
    assert.doesNotMatch(report, /specialProgramOptions/)
    const programmes = read('apps/web/components/ProgrammeReportView.vue')
    assert.match(programmes, /newcomers/)
    assert.match(programmes, /blessings_total/)
    const api = read('apps/web/server/utils/programme-report.ts')
    assert.match(api, /for \(const programme of ATTENDANCE_SPECIAL_PROGRAMS\)/)
    assert.match(api, /newcomers: value\.newcomers/)
    assert.match(api, /blessings_total: value\.blessings_total/)
    const shared = read('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(shared, /wedding: 'Weddings'/)
    assert.match(shared, /concert: 'Musical Concerts'/)
    assert.match(shared, /watch_night: 'Watch Night Service'/)
    assert.match(shared, /other: 'Others'/)
    const reportApi = read('apps/web/server/utils/attendance-report.ts')
    assert.match(reportApi, /worshipOnly/)
    assert.match(reportApi, /session_type: \{ _neq: 'special' \}/)
  })

  it('renames special programme topic/theme/names and supports person linking, married/deceased, household and date editing', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /Topic \/ theme \/ names/)
    assert.match(weekly, /People details/)
    assert.match(weekly, /specialPrimaryPerson/)
    assert.match(weekly, /specialMarkMarried/)
    assert.match(weekly, /specialCreateHousehold/)
    assert.match(weekly, /specialMarkDeceased/)
    const shared = read('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(shared, /primary_person: uuidSchema\.nullable\(\)\.optional\(\)/)
    assert.match(shared, /mark_married/)
    assert.match(shared, /create_household/)
    const ui = read('apps/web/components/ProgrammeReportView.vue')
    assert.match(ui, /Programme date/)
    assert.match(ui, /Topic \/ theme \/ names/)
    assert.match(ui, /Mark linked people as married/)
    assert.match(ui, /Create \/ update household for the married couple/)
    assert.match(ui, /Mark linked deceased person as deceased/)
    const patch = read('apps/web/server/api/reports/programmes/[id].patch.ts')
    assert.match(patch, /service_date: z/)
    assert.match(patch, /mark_married/)
    assert.match(patch, /create_household/)
    assert.match(patch, /mark_deceased/)
    assert.match(patch, /items\/households/)
    const helper = read('apps/web/server/utils/special-programme-people.ts')
    assert.match(helper, /applySpecialProgrammePeople/)
    assert.match(helper, /marital_status: 'married'/)
    assert.match(helper, /status: 'deceased'/)
    assert.match(helper, /life_status: 'deceased'/)
    const put = read('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /applySpecialProgrammePeople/)
  })

  it('uses Feeding, Transport, Publicity and Misc for retreat/rally expenses and migration 0292', () => {
    const shared = read('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(shared, /'feeding',\s*'transport',\s*'publicity',\s*'misc'/)
    assert.doesNotMatch(shared, /honorarium/)
    assert.match(shared, /publicity: 'Publicity'/)
    assert.match(shared, /misc: 'Misc'/)
    const csv = read('apps/web/server/api/reports/programmes.csv.get.ts')
    assert.match(csv, /\.\.\.ATTENDANCE_COST_BREAKDOWN_KEYS/)
    assert.doesNotMatch(csv, /honorarium/)
    const ui = read('apps/web/components/ProgrammeReportView.vue')
    assert.match(ui, /Feeding/)
    assert.match(ui, /Transport/)
    assert.match(ui, /Publicity/)
    assert.match(ui, /Misc/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261229_0292_attendance_details_cost.sql',
        ),
      ),
    )
    const mig = read(
      'services/directus/schema/migrations/20261229_0292_attendance_details_cost.sql',
    )
    assert.match(mig, /primary_person/)
    assert.match(mig, /linked_household/)
    assert.match(mig, /'publicity'/)
    assert.match(mig, /'misc'/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261229_0292_attendance_details_cost.down.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/87y_attendance_details_cost.sql')))
  })
})
