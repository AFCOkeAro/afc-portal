import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 107 — full attendance, child dedications, print summaries and 9pm reports', () => {
  it('adds structured child dedications, Christmas Program taxonomy and migration 0289', () => {
    const schema = read('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /christmas_program: 'Christmas Program'/)
    assert.match(schema, /attendanceChildDedicationSchema/)
    assert.match(schema, /children: z\s*\.array\(attendanceChildDedicationChildSchema\)/)
    const mig =
      'services/directus/schema/migrations/20261225_0289_attendance_child_dedications.sql'
    const down =
      'services/directus/schema/migrations/rollback/20261225_0289_attendance_child_dedications.down.sql'
    assert.ok(existsSync(path.join(root, mig)))
    assert.ok(existsSync(path.join(root, down)))
    const sql = read(mig)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS child_dedications jsonb/)
    assert.match(sql, /GRANT SELECT \(child_dedications\)/)
    assert.match(sql, /christmas_program/)
    assert.match(
      read('apps/web/server/api/attendance/sheets/index.put.ts'),
      /sheetBody\.child_dedications = form\.child_dedications/,
    )
    assert.match(
      read('apps/web/server/api/attendance/sheets/index.put.ts'),
      /child_dedication_father_required/,
    )
  })

  it('adds Elementary Service and structured child dedication capture to the weekly web sheet', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    has(
      'apps/web/pages/attendance/weekly/index.vue',
      "capability('devotional_children', 'Elementary Service'",
    )
    has(
      'apps/web/pages/attendance/weekly/index.vue',
      'Child dedications — Devotional Service',
    )
    has('apps/web/pages/attendance/weekly/index.vue', 'Not a member')
    has('apps/web/pages/attendance/weekly/index.vue', 'Add twin / triplet')
    has('apps/web/server/utils/attendance-weekly.ts', "key: 'devotional_children'")
    const catalogues = read('apps/web/server/api/attendance/sheets/catalogues.get.ts')
    assert.match(
      catalogues,
      /const members = mapMemberRows\(membersRes\.data \?\? \[\]\)/,
    )
    assert.match(catalogues, /branches|people/)
  })

  it('adds Telegram special programme options, full Sunday attendance and child dedications', () => {
    const app = read('apps/web/pages/telegram/app.vue')
    assert.match(app, /attendanceSpecialProgramOptions/)
    assert.match(app, /v-model="attendanceForm.special_program"/)
    assert.match(app, /option value="full_sunday"/)
    assert.match(app, /FULL_SUNDAY_SERVICES/)
    assert.match(app, /devotional_children.*Elementary Service/s)
    assert.match(app, /Child dedications — Devotional Service/)
    assert.match(app, /Not a member/)
    assert.match(app, /TelegramDateSelect/)
    const post = read('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(post, /special_program: z\.enum\(ATTENDANCE_SPECIAL_PROGRAMS\)/)
    assert.match(post, /devotional_children/)
    assert.match(post, /child_dedications: z\.array\(attendanceChildDedicationSchema\)/)
    assert.match(post, /full_sunday: z\.boolean\(\)/)
    assert.match(post, /form\.summary_lines/)
    const options = read('apps/web/server/api/telegram/mini/attendance/options.get.ts')
    assert.match(options, /members: \(membersRes\.data \?\? \[\]\)/)
  })

  it('puts newcomers and child dedication counts on one two-column row in the printout', () => {
    const print = read('apps/web/pages/attendance/weekly/print.vue')
    assert.match(print, /<th>Newcomers<\/th>\s*<th>Child dedications<\/th>/)
    assert.match(print, /childDedicationsCount\(sheet\)/)
    assert.match(print, /class="ws-counts-row"/)
    assert.match(print, /scopeType === 'zone'/)
    assert.match(print, /scope === 'area'/)
  })

  it('builds branch, zone and area attendance summaries with image rendering and Telegram photo delivery', () => {
    for (const rel of [
      'apps/web/server/utils/attendance-summary.ts',
      'apps/web/server/api/attendance/sheets/summary.get.ts',
      'apps/web/server/utils/attendance-report-image.ts',
      'apps/web/server/utils/attendance-recipients.ts',
      'apps/web/server/api/cron/attendance-summary.post.ts',
    ]) {
      assert.ok(existsSync(path.join(root, rel)), `${rel} exists`)
    }
    const summary = read('apps/web/server/utils/attendance-summary.ts')
    assert.match(summary, /loadAttendanceSummaryReport/)
    assert.match(summary, /devotional_children/)
    const image = read('apps/web/server/utils/attendance-report-image.ts')
    assert.match(image, /@resvg\/resvg-js/)
    assert.match(image, /attendanceBranchSvg/)
    assert.match(image, /attendanceZoneSvg/)
    assert.match(image, /attendanceAreaSvg/)
    const recipients = read('apps/web/server/utils/attendance-recipients.ts')
    assert.match(recipients, /Branch Pastor/)
    assert.match(recipients, /roleName/)
    assert.match(recipients, /`Branch \$\{roleName\(key\)\}`/)
    assert.match(recipients, /`Zone \$\{roleName\(key\)\}`/)
    assert.match(recipients, /Zonal Pastor/)
    assert.match(recipients, /Area Overseer/)
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /sendPhoto/)
    const cron = read('apps/web/server/api/cron/attendance-summary.post.ts')
    assert.match(cron, /attendanceBranchSvg/)
    assert.match(cron, /attendanceZoneSvg/)
    assert.match(cron, /sunday-attendance-/)
  })
})
