/**
 * Batch 62 contract — Reports Phase 1 Attendance + Programme reports.
 *
 * Run: node --test tests/web/programme-reports.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

describe('batch 62: expanded special programme taxonomy', () => {
  it('shared list includes all named special programmes + Retreat and Rally', () => {
    const src = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    for (const key of [
      'wedding',
      'concert',
      'youth_program',
      'christmas_service',
      'christmas_program',
      'watch_night',
      'new_year_service',
      'funeral',
      'retreat',
      'rally',
      'other',
    ]) {
      assert.match(src, new RegExp(`'${key}'`), `${key} is a known special programme`)
    }
    assert.match(src, /ATTENDANCE_SPECIAL_PROGRAM_LABELS/)
    assert.match(src, /attendanceSpecialProgramLabel/)
  })

  it('migration 0264 widens the check constraint and rollback restores it', () => {
    const mig =
      'services/directus/schema/migrations/20261223_0264_special_programme_taxonomy.sql'
    const down =
      'services/directus/schema/migrations/rollback/20261223_0264_special_programme_taxonomy.down.sql'
    assert.ok(exists(mig))
    assert.ok(exists(down))
    const sql = codeOf(mig)
    assert.match(sql, /DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check/)
    assert.match(sql, /'retreat'/)
    assert.match(sql, /'rally'/)
    const rollback = codeOf(down)
    assert.match(rollback, /refusing to roll back special_program taxonomy/)
    assert.match(rollback, /'wedding', 'funeral', 'concert', 'other'/)
  })

  it('weekly attendance form uses the shared programme options and labels', () => {
    const src = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(src, /ATTENDANCE_SPECIAL_PROGRAMS/)
    assert.match(src, /specialProgramOptions/)
    assert.match(src, /ATTENDANCE_SPECIAL_PROGRAM_LABELS\[row\.special_program\]/)
  })
})

describe('batch 62: programme report API', () => {
  it('builds a scoped report from special sheets, sessions and counts', () => {
    const src = codeOf('apps/web/server/utils/programme-report.ts')
    assert.match(src, /export async function buildProgrammeReport/)
    assert.match(src, /requireCan\(scope, 'attendance_sheets', 'read'\)/)
    assert.match(src, /kind: \{ _eq: 'special' \}/)
    assert.match(src, /attendance_sessions/)
    assert.match(src, /attendance_counts/)
    assert.match(src, /branch_out_of_scope/)
    assert.match(src, /area_out_of_scope/)
    assert.match(src, /programme_label/)
    assert.match(src, /by_programme/)
    assert.match(src, /blessings_total/)
  })

  it('has JSON and CSV routes sharing the builder', () => {
    assert.ok(exists('apps/web/server/api/reports/programmes.get.ts'))
    assert.ok(exists('apps/web/server/api/reports/programmes.csv.get.ts'))
    const get = codeOf('apps/web/server/api/reports/programmes.get.ts')
    assert.match(get, /buildProgrammeReport/)
    const csv = codeOf('apps/web/server/api/reports/programmes.csv.get.ts')
    assert.match(csv, /buildProgrammeReport/)
    assert.match(csv, /csvResponse/)
    assert.match(csv, /date.*branch.*programme.*title/s)
  })
})

describe('batch 62: Reports hub attendance + programme surfaces', () => {
  it('has dedicated Attendance and Programme report pages under Reports tabs', () => {
    assert.ok(exists('apps/web/pages/reports/attendance.vue'))
    assert.ok(exists('apps/web/pages/reports/programmes.vue'))
    const attendance = codeOf('apps/web/pages/reports/attendance.vue')
    assert.match(attendance, /AttendanceReportView/)
    assert.match(
      attendance,
      /SectionHubTabs group="reports" active="\/reports\/attendance"/,
    )
    const programmes = codeOf('apps/web/pages/reports/programmes.vue')
    assert.match(
      programmes,
      /SectionHubTabs group="reports" active="\/reports\/programmes"/,
    )
    assert.match(programmes, /ProgrammeReportView/)
    assert.match(programmes, /Programme reports/)
    assert.match(programmes, /Retreat[\s\S]{0,80}Rally/)
    assert.match(codeOf('apps/web/components/ProgrammeReportView.vue'), /Export CSV/)
  })

  it('AttendanceReportView supports report hub tabs without changing its old route', () => {
    const src = codeOf('apps/web/components/AttendanceReportView.vue')
    assert.match(src, /<slot name="tabs" \/>/)
    assert.match(src, /\/api\/attendance\/report/)
  })

  it('sidebar and hub link the new reports', () => {
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Attendance report'[\s\S]*?to: '\/reports\/attendance'/)
    assert.match(nav, /label: 'Programme reports'[\s\S]*?to: '\/reports\/programmes'/)
    assert.match(nav, /requires: \['attendance_sheets', 'read'\]/)
    const hub = codeOf('apps/web/pages/reports/index.vue')
    assert.match(hub, /to: '\/reports\/attendance'/)
    assert.match(hub, /to: '\/reports\/programmes'/)
    assert.match(hub, /key: 'programmes'/)
  })
})
