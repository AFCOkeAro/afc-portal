/**
 * Batch 170 contract — attendance rules, Retreat/Rally + special programme
 * capture, youth service metadata, inactive Bible Study centres, unified
 * Church growth/comparison page, and fixed-date validation.
 *
 * Run: node --test tests/web/20270102-batch170-attendance-programme-growth.contract.mjs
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
    .replace(/\/\/.*/g, '')

describe('batch 170 — attendance taxonomy and validation', () => {
  it('splits special programme options from Retreat & Rally options and fixes named dates', () => {
    const shared = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    for (const text of [
      'ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS',
      'ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS',
      'specialProgrammeDateError',
      "watch_night: '12-31'",
      "new_year_service: '01-01'",
      "christmas_service: '12-25'",
    ]) {
      assert.ok(shared.includes(text), `shared schema includes ${text}`)
    }
    const optionsBlock = shared.slice(
      shared.indexOf('ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS'),
      shared.indexOf('ATTENDANCE_SPECIAL_FIXED_DATES'),
    )
    for (const removed of [
      'easter_retreat',
      'december_retreat',
      'october_rally',
      "'retreat'",
      "'rally'",
    ]) {
      assert.ok(!optionsBlock.includes(removed), `special form excludes ${removed}`)
    }
    const specialRows = shared.slice(
      shared.indexOf('ATTENDANCE_SPECIAL_BREAKDOWN_ROWS'),
      shared.indexOf('ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS'),
    )
    assert.match(specialRows, /category: 'adults'/)
    assert.match(specialRows, /category: 'children'/)
    assert.match(specialRows, /category: 'visitors'/)
    assert.doesNotMatch(specialRows, /teachers_secretaries|teens|youth/)
    const retreatRows = shared.slice(
      shared.indexOf('ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS'),
      shared.indexOf('export type AttendanceSpecialProgram'),
    )
    for (const category of [
      'teachers_secretaries',
      'intermediate',
      'children',
      'afternoon_adults',
      'afternoon_children',
    ]) {
      assert.ok(retreatRows.includes(`category: '${category}'`), category)
    }
  })

  it('ships migration 0317 with rollback for feedback template, youth fields and categories', () => {
    const rel =
      'services/directus/schema/migrations/20270102_0317_attendance_retreat_feedback_youth.sql'
    assert.ok(existsSync(path.join(root, rel)))
    const sql = read(rel)
    for (const text of [
      'feedback_template_id',
      'youth_theme',
      'youth_anchor',
      "'intermediate'",
      "'afternoon_adults'",
      "'afternoon_children'",
      'GRANT SELECT (feedback_template_id)',
      'directus_fields',
    ]) {
      assert.ok(sql.includes(text), `migration includes ${text}`)
    }
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20270102_0317_attendance_retreat_feedback_youth.down.sql',
        ),
      ),
    )
  })
})

describe('batch 170 — weekly capture, programme report and Telegram', () => {
  it('requires retreat/rally cost breakdown + feedback template and updates weekly rows', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    for (const text of [
      'ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS',
      'ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS',
      'specialDateError',
      'costBreakdownComplete',
      'feedbackTemplateId',
      'feedbackTemplates',
      'Required for Retreats and Rally',
      'Feedback form template',
      'youth_theme',
      'youth_anchor',
      'Anchor scripture / text',
      'showInactiveBibleCentres',
      'setShowInactiveBibleCentres',
      'Show inactive centres',
      'serviceCategoryTotal',
    ]) {
      assert.ok(weekly.includes(text), `weekly page includes ${text}`)
    }
    const put = read('apps/web/server/api/attendance/sheets/index.put.ts')
    for (const text of [
      'specialProgrammeDateError',
      'ATTENDANCE_RETREAT_RALLY_PROGRAMS',
      'retreat_cost_required',
      'retreat_feedback_template_required',
      'feedback_templates',
      'feedback_template_id',
      'youth_theme',
      'youth_anchor',
    ]) {
      assert.ok(put.includes(text), `attendance PUT includes ${text}`)
    }
    const get = read('apps/web/server/api/attendance/sheets/index.get.ts')
    for (const text of [
      'normalizeSpecialRows',
      'youth_theme',
      'youth_anchor',
      'bible_study_centres',
      "fields: 'id,name,status'",
    ]) {
      assert.ok(get.includes(text), `attendance GET includes ${text}`)
    }
    const cat = read('apps/web/server/api/attendance/sheets/catalogues.get.ts')
    assert.match(cat, /feedbackTemplatesRes/)
    assert.match(cat, /feedbackTemplates:/)
    assert.match(cat, /fields: 'id,name,status'/)
    assert.doesNotMatch(
      cat,
      /bible_study_centres[\s\S]{0,260}\{ status: \{ _eq: 'active' \} \}/,
    )
  })

  it('updates programme report breakdown and validation', () => {
    const report = read('apps/web/server/utils/programme-report.ts')
    for (const text of [
      'feedback_template_id',
      'feedback_template_name',
      'ATTENDANCE_RETREAT_RALLY_PROGRAMS',
      'afternoon_adults',
      'afternoon_children',
      'intermediate',
      'teens',
    ]) {
      assert.ok(report.includes(text), `programme report includes ${text}`)
    }
    const view = read('apps/web/components/ProgrammeReportView.vue')
    assert.doesNotMatch(view, /programmeColumnVisible\('teens'\)/)
    assert.doesNotMatch(view, /programmeColumnVisible\('youth'\)/)
    assert.match(view, /programmeColumnVisible\('intermediate'\)/)
    assert.match(view, /programmeColumnVisible\('feedback'\)/)
    assert.match(view, /editFeedbackOptions/)
    assert.match(view, /Attach a feedback form template/)
    const patch = read('apps/web/server/api/reports/programmes/[id].patch.ts')
    assert.match(patch, /specialProgrammeDateError/)
    assert.match(patch, /retreat_cost_required/)
    assert.match(patch, /feedback_template_id/)
    const csv = read('apps/web/server/api/reports/programmes.csv.get.ts')
    assert.match(csv, /feedback_template/)
  })

  it('mirrors youth fields, date validation and inactive centres in Telegram attendance', () => {
    const post = read('apps/web/server/api/telegram/mini/attendance.post.ts')
    for (const text of [
      'specialProgrammeDateError',
      'youth_theme',
      'youth_anchor',
      'special_program_date',
    ]) {
      assert.ok(post.includes(text), `Telegram attendance POST includes ${text}`)
    }
    const existing = read('apps/web/server/api/telegram/mini/attendance/existing.get.ts')
    assert.match(existing, /youth_theme/)
    assert.match(existing, /youth_anchor/)
    const options = read('apps/web/server/api/telegram/mini/attendance/options.get.ts')
    assert.match(options, /fields: 'id,name,status'/)
    assert.doesNotMatch(
      options,
      /bible_study_centres[\s\S]{0,220}\{ status: \{ _eq: 'active' \} \}/,
    )
    const page = read('apps/web/pages/telegram/app.vue')
    for (const text of [
      'ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS',
      'attendanceSpecialDateError',
      'attendanceBibleCentreOptions',
      'Show inactive Bible Study centres',
      'youth_theme',
      'youth_anchor',
    ]) {
      assert.ok(page.includes(text), `Telegram page includes ${text}`)
    }
  })
})

describe('batch 170 — merged Church growth & 2023–2026 comparison', () => {
  it('keeps one Church growth route with comparison content and a legacy redirect', () => {
    const nav = read('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Church growth 2023–2026'/)
    assert.doesNotMatch(nav, /label: '2023–2026 comparison'/)
    assert.doesNotMatch(nav, /to: '\/reports\/multi-year'/)
    const multi = read('apps/web/pages/reports/multi-year.vue')
    assert.match(multi, /navigateTo/)
    assert.match(multi, /\/reports\/church-growth/)
    const hub = read('apps/web/pages/reports/index.vue')
    assert.match(hub, /key: 'church-growth'/)
    assert.doesNotMatch(hub, /to: '\/reports\/multi-year'/)
    const growth = read('apps/web/pages/reports/church-growth.vue')
    assert.match(growth, /All Bible Study centres/)
    assert.match(growth, /programmeMetric\(programme, year, 'cost'\)/)
  })
})
