import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 120 — attendance/record restructure, reports, tracking, events and weekly outreach', () => {
  it('ships shared constants/schemas and migration 0291 with rollback', () => {
    const schema = read('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /easter_retreat/)
    assert.match(schema, /december_retreat/)
    assert.match(schema, /october_rally/)
    assert.match(schema, /ATTENDANCE_RETREAT_RALLY_PROGRAMS/)
    assert.match(schema, /ATTENDANCE_COST_BREAKDOWN_KEYS/)
    assert.match(schema, /teachers_secretaries/)
    assert.match(schema, /afternoon_sunday_school/)
    assert.match(schema, /young_people_service/)
    assert.match(schema, /cost_breakdown/)
    const outreach = read('packages/shared/src/schemas/outreach-weekly.ts')
    assert.match(outreach, /outreachWeeklyReportSchema/)
    assert.match(outreach, /nothing_to_report/)
    assert.match(outreach, /challenges/)
    assert.match(outreach, /victories/)
    const mig = read(
      'services/directus/schema/migrations/20261229_0291_attendance_outreach_redesign.sql',
    )
    assert.match(mig, /ADD COLUMN IF NOT EXISTS cost_breakdown/)
    assert.match(mig, /ADD COLUMN IF NOT EXISTS approval_status/)
    assert.match(mig, /young_people_service/)
    assert.match(mig, /afternoon_sunday_school/)
    assert.match(mig, /CREATE TABLE IF NOT EXISTS outreach_weekly_reports/)
    assert.match(mig, /nothing_to_report/)
    assert.match(mig, /GRANT SELECT ON outreach_weekly_reports TO directus_app/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261229_0291_attendance_outreach_redesign.down.sql',
        ),
      ),
    )
  })

  it('restructures attendance into Report and Record submenus with one capture form', () => {
    const page = read('apps/web/pages/attendance/index.vue')
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(page, /label="Report"/)
    assert.match(page, /label="Record"/)
    assert.match(page, /Special programmes report/)
    for (const label of [
      'Worship',
      'Bible Study',
      'Teachers Conference',
      'Retreats & Rally',
      'Past attendance',
    ]) {
      assert.ok(weekly.includes(label), `record submenu includes ${label}`)
    }
    for (const component of [
      'AttendanceReportView',
      'ProgrammeReportView',
      'AttendanceTrackingDashboard',
    ]) {
      assert.ok(page.includes(component), `report tab includes ${component}`)
    }
    assert.doesNotMatch(page, /AttendanceBlessingsReport/)
    assert.doesNotMatch(page, /<iframe/)
    assert.doesNotMatch(weekly, /<iframe/)
    assert.match(weekly, /recordNavItems/)
    assert.match(weekly, /past=1&locked=1/)
  })

  it('implements the weekly capture changes: retreat/rally, cost breakdown, young people, afternoon Sunday School, spillover and Bible Study dedupe', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /specialProgram = ref\(initialSpecialProgram\(\)\)/)
    assert.match(weekly, /Financial cost breakdown/)
    assert.match(weekly, /ATTENDANCE_COST_BREAKDOWN_KEYS/)
    assert.match(weekly, /Young People Service/)
    assert.match(weekly, /service_key: 'afternoon_sunday_school'/)
    assert.match(weekly, /held: false/)
    assert.match(weekly, /emptyRow\('spillover', 'Spillover'\)/)
    assert.match(weekly, /dedupeBibleCentres/)
    assert.match(weekly, /blocked\.add\(branchName\)/)
    assert.match(weekly, /ATTENDANCE_SPECIAL_BREAKDOWN_ROWS/)
    const put = read('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /young_people_service/)
    assert.match(put, /approval_status/)
    assert.match(put, /cost_breakdown/)
    assert.match(put, /blessings_updated_at/)
    const get = read('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(get, /young_people_service/)
    const summary = read('apps/web/server/utils/attendance-summary.ts')
    assert.match(summary, /afternoon_sunday_school/)
  })

  it('adds programme report cost/edit, clickable breakdown, filters and blessing edits', () => {
    const report = read('apps/web/server/utils/programme-report.ts')
    assert.match(report, /total_cost/)
    assert.match(report, /cost_breakdown/)
    assert.match(report, /attendance_breakdown/)
    assert.match(report, /search/)
    const ui = read('apps/web/components/ProgrammeReportView.vue')
    assert.match(ui, /Breakdown by programme/)
    assert.match(ui, /applyProgram/)
    assert.match(ui, /Total cost/)
    assert.match(ui, /Edit special programme/)
    assert.match(ui, /api\.patch/)
    const csv = read('apps/web/server/api/reports/programmes.csv.get.ts')
    assert.match(csv, /total_cost/)
    assert.match(csv, /ATTENDANCE_COST_BREAKDOWN_KEYS/)
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/reports/programmes/[id].patch.ts')),
    )
    const patch = read('apps/web/server/api/reports/programmes/[id].patch.ts')
    assert.match(patch, /ADMIN_ROLES/)
    assert.match(patch, /special_program/)
    assert.ok(
      existsSync(path.join(root, 'apps/web/components/AttendanceBlessingsReport.vue')),
    )
    assert.ok(existsSync(path.join(root, 'apps/web/server/api/reports/blessings.get.ts')))
    const blessings = read('apps/web/components/AttendanceBlessingsReport.vue')
    assert.match(blessings, /Edit blessings/)
    assert.match(blessings, /blessings\`/)
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/attendance/sheets/[id]/blessings.patch.ts'),
      ),
    )
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/attendance/sheets/[id]/approve.post.ts'),
      ),
    )
  })

  it('adds one-row-per-branch sum/average report and weekly tracking dashboard', () => {
    const report = read('apps/web/server/utils/attendance-report.ts')
    assert.match(report, /summaries/)
    assert.match(report, /sessionsByGroup/)
    assert.match(report, /average:/)
    const types = read('apps/web/types/portal.ts')
    assert.match(types, /AttendanceBranchSummary/)
    const view = read('apps/web/components/AttendanceReportView.vue')
    assert.match(view, /All branches — sum and average/)
    assert.match(view, /data\.value\?\.summaries/)
    assert.match(view, /Print weekly Sunday sheet/)
    assert.match(view, /search/)
    assert.match(view, /summaryTotals/)
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/attendance/tracking.get.ts')),
    )
    const tracking = read('apps/web/server/api/attendance/tracking.get.ts')
    assert.match(tracking, /sunday/)
    assert.match(tracking, /bible_study/)
    assert.match(tracking, /special_programs/)
    assert.match(tracking, /rate:/)
    assert.ok(
      existsSync(path.join(root, 'apps/web/components/AttendanceTrackingDashboard.vue')),
    )
    const dashboard = read('apps/web/components/AttendanceTrackingDashboard.vue')
    assert.match(dashboard, /submission rate by week/i)
    assert.match(dashboard, /Sunday service/)
    assert.match(dashboard, /Special programmes/)
  })

  it('adds registered-vs-attended by branch on event dashboard', () => {
    const api = read('apps/web/server/api/events/[id]/dashboard.get.ts')
    assert.match(api, /BranchAttendedRow/)
    assert.match(api, /attended: BranchAttendedRow/)
    assert.match(api, /registration_status \?\? ''\) === 'attended'/)
    assert.match(api, /row\.attended\[bucket\]/)
    const ui = read('apps/web/pages/events/[id].vue')
    assert.match(ui, /Registered vs attended by branch/)
    assert.match(ui, /reg-vs-attended-by-zone/)
    assert.match(ui, /attendedTotal/)
    assert.match(ui, /attendedSegments/)
  })

  it('adds secretary weekly school outreach reports with visited-nothing-to-report option', () => {
    const apiIndex = read('apps/web/server/api/outreach-weekly-reports/index.get.ts')
    assert.match(apiIndex, /outreach_weekly_reports/)
    const apiPost = read('apps/web/server/api/outreach-weekly-reports/index.post.ts')
    assert.match(apiPost, /outreachWeekStartKey/)
    assert.match(apiPost, /nothing_to_report/)
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/outreach-weekly-reports/[id].patch.ts'),
      ),
    )
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/outreach-weekly-reports/[id].delete.ts'),
      ),
    )
    const component = read('apps/web/components/OutreachWeeklyReports.vue')
    assert.match(component, /Challenges/)
    assert.match(component, /Victories/)
    assert.match(component, /Visited — nothing to report/)
    const avs = read('apps/web/pages/avs.vue')
    assert.match(avs, /id: 'weekly'/)
    assert.match(avs, /<OutreachWeeklyReports \/>/)
    const collections = read('packages/shared/src/collections.ts')
    assert.match(collections, /outreachWeeklyReports: 'outreach_weekly_reports'/)
  })
})
