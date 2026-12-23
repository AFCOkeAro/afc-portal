/**
 * Restructure Phase 3 contract — remaining report additions.
 *
 * Covers child dedications (Sunday sheet count), Extended Sunday School and
 * combined class markers in the Attendance report, and the Outreach & AVS
 * report family with scoped JSON/CSV routes and page.
 *
 * Run: node --test tests/web/phase3-reports.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => existsSync(path.join(root, rel))
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

describe('Phase 3 attendance report additions', () => {
  it('ships migration 0266 with a guarded rollback and DB suite 197', () => {
    const mig =
      'services/directus/schema/migrations/20261223_0266_attendance_child_dedication.sql'
    const down =
      'services/directus/schema/migrations/rollback/20261223_0266_attendance_child_dedication.down.sql'
    assert.ok(exists(mig))
    assert.ok(exists(down))
    assert.ok(exists('tests/db/197_attendance_child_dedication.sql'))
    const sql = codeOf(mig)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS child_dedication_count integer/)
    assert.match(sql, /child_dedication_count >= 0/)
    assert.match(sql, /GRANT SELECT \(child_dedication_count\)/)
    assert.match(sql, /directus_fields/)
    const rollback = codeOf(down)
    assert.match(rollback, /refusing to roll back child dedication counts/)
    assert.match(rollback, /DROP COLUMN IF EXISTS child_dedication_count/)
  })

  it('captures child dedications on the weekly Sunday sheet and printout', () => {
    const schema = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /child_dedication_count: z\.number\(\)\.int\(\)\.min\(0\)/)
    const page = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(page, /const childDedications = ref\(''\)/)
    assert.match(page, /sheet\.child_dedication_count/)
    assert.match(
      page,
      /child_dedication_count: numOrNull\(childDedications\.value\) \?\? 0/,
    )
    assert.match(page, /data-testid="child-dedications"/)
    assert.match(page, /Children dedicated this Sunday/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /sheetBody\.child_dedication_count = form\.child_dedication_count/)
    const print = codeOf('apps/web/pages/attendance/weekly/print.vue')
    assert.match(print, /Child dedications:/)
  })

  it('adds child dedications, Extended Sunday School and combined classes to the Attendance report', () => {
    const builder = codeOf('apps/web/server/utils/attendance-report.ts')
    assert.match(builder, /async function collectReportAdditions/)
    assert.match(builder, /'attendance_sheets', 'read'/)
    assert.match(builder, /child_dedication_count/)
    assert.match(builder, /special_note: \{ _eq: 'Extended Sunday School' \}/)
    assert.match(builder, /extended_into_devotional: \{ _eq: true \}/)
    assert.match(builder, /combined_class: \{ _eq: true \}/)
    assert.match(builder, /category_other_label: \{ _eq: 'Combined class' \}/)
    assert.match(builder, /additions,/)
    const types = codeOf('apps/web/types/portal.ts')
    assert.match(types, /interface AttendanceReportAdditions/)
    assert.match(types, /extended_sunday_school_sessions/)
    assert.match(types, /combined_class_sessions/)
    const view = codeOf('apps/web/components/AttendanceReportView.vue')
    assert.match(view, /data\.additions\?\.child_dedications/)
    assert.match(view, /data\.additions\?\.extended_sunday_school_sessions/)
    assert.match(view, /data\.additions\?\.combined_class_sessions/)
    assert.match(view, /Extended Sunday School/)
    assert.match(view, /Combined classes/)
  })
})

describe('Phase 3 Outreach & AVS report', () => {
  const util = codeOf('apps/web/server/utils/outreach-reports.ts')
  const get = codeOf('apps/web/server/api/reports/outreach.get.ts')
  const csv = codeOf('apps/web/server/api/reports/outreach.csv.get.ts')
  const page = codeOf('apps/web/pages/reports/outreach.vue')
  const nav = codeOf('apps/web/utils/navigation.ts')
  const hub = codeOf('apps/web/pages/reports/index.vue')

  it('builds a scoped report with category, ownership and secretary coverage', () => {
    assert.match(util, /export async function buildOutreachReport/)
    assert.match(util, /requireCan\(scope, 'outreach_locations', 'read'\)/)
    assert.match(util, /scopeFilter\(scope\)/)
    assert.match(util, /branch_out_of_scope/)
    assert.match(util, /requireZoneInScope/)
    assert.match(util, /outreach_location_secretaries/)
    assert.match(util, /secretary_count/)
    assert.match(util, /by_category/)
    assert.match(util, /by_ownership/)
    assert.match(util, /throwStoreUnavailable\(error, 'outreach_store', '0051'\)/)
  })

  it('exposes JSON and CSV routes sharing the builder', () => {
    assert.match(get, /buildOutreachReport\(event, getQuery\(event\)\)/)
    assert.match(csv, /buildOutreachReport\(event, getQuery\(event\)\)/)
    assert.match(csv, /csvResponse/)
    for (const column of [
      'name',
      'category',
      'branch',
      'zone',
      'ownership',
      'visiting_days',
      'secretary_count',
      'secretary_names',
    ]) {
      assert.match(csv, new RegExp(`'${column}'`))
    }
  })

  it('ships the report page with filters, column visibility and CSV export', () => {
    assert.ok(exists('apps/web/pages/reports/outreach.vue'))
    assert.match(page, /SectionHubTabs group="reports" active="\/reports\/outreach"/)
    assert.match(page, /PageFilterBar/)
    assert.match(page, /\/api\/reports\/outreach/)
    assert.match(page, /\/api\/reports\/outreach\.csv/)
    assert.match(page, /useColumnVisibility\('reports-outreach', columns\)/)
    assert.match(page, /ColumnVisibilityMenu/)
    assert.match(page, /Export CSV/)
    assert.match(page, /Locations without secretary/)
  })

  it('adds the report to the Reports hub and navigation and links AVS to it', () => {
    assert.match(
      nav,
      /label: 'Outreach & AVS reports',\s*\n\s*to: '\/reports\/outreach',[\s\S]*?group: 'reports'/,
    )
    assert.match(hub, /key: 'outreach'[\s\S]*?to: '\/reports\/outreach'/)
    assert.match(codeOf('apps/web/pages/avs.vue'), /to="\/reports\/outreach"/)
  })
})
