import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 124 — Sunday School lessons, restored attendance, report tools, AVS weekly and feedback manager', () => {
  it('adds Sunday School lesson number/title through capture, print, summary, image, notification and migration', () => {
    const shared = read('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(shared, /lesson_number: z\.string/)
    assert.match(shared, /lesson_title: z\.string/)
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /Lesson number/)
    assert.match(weekly, /Lesson title/)
    assert.match(weekly, /service\.lesson_number/)
    assert.match(weekly, /service\.lesson_title/)
    assert.match(weekly, /\['sunday_school', 'elementary', 'afternoon_sunday_school'\]/)
    const getApi = read('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(getApi, /lesson_number/)
    assert.match(getApi, /lesson_title/)
    const putApi = read('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(putApi, /lesson_number: service\.lesson_number/)
    assert.match(putApi, /lessonLines/)
    assert.match(putApi, /'Adult Sunday School'/)
    assert.match(putApi, /\$\{label\}: \$\{number\}/)
    const print = read('apps/web/pages/attendance/weekly/print.vue')
    assert.match(print, /lesson_number/)
    assert.match(print, /lesson_title/)
    assert.match(print, /Lesson:/)
    const summary = read('apps/web/server/utils/attendance-summary.ts')
    assert.match(summary, /lesson_number/)
    assert.match(summary, /lessonNumber/)
    const image = read('apps/web/server/utils/attendance-report-image.ts')
    assert.match(image, /lessonNumber/)
    assert.match(image, /Lesson:/)
    const mig = 'services/directus/schema/migrations/20261229_0295_attendance_lesson.sql'
    assert.ok(existsSync(path.join(root, mig)))
    assert.match(read(mig), /lesson_number/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261229_0295_attendance_lesson.down.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/87_sunday_school_lesson.sql')))
  })

  it('restores fully expanded attendance service sections', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.doesNotMatch(weekly, /expandedServices/)
    assert.doesNotMatch(weekly, /isServiceExpanded/)
    assert.doesNotMatch(weekly, /toggleService/)
    assert.doesNotMatch(weekly, /Click the arrow to open/)
  })

  it('adds sortable, persisted column controls to every attendance report tab', () => {
    const attendanceReport = read('apps/web/components/AttendanceReportView.vue')
    assert.match(attendanceReport, /useColumnVisibility\('attendance-report-summary'/)
    assert.match(attendanceReport, /useColumnVisibility\('attendance-report-breakdown'/)
    assert.match(attendanceReport, /ColumnVisibilityMenu/)
    assert.match(attendanceReport, /SortableTh/)
    assert.match(attendanceReport, /toggleSummarySort/)
    assert.match(attendanceReport, /toggleBreakdownSort/)
    const programmes = read('apps/web/components/ProgrammeReportView.vue')
    assert.match(programmes, /useColumnVisibility\('attendance-programme-report'/)
    assert.match(programmes, /ColumnVisibilityMenu/)
    assert.match(programmes, /aria-label="Sort special programmes"/)
    const programmeServer = read('apps/web/server/utils/programme-report.ts')
    assert.match(programmeServer, /sortRaw/)
    assert.match(programmeServer, /date_desc/)
    const special = read('apps/web/components/AttendanceSpecialTrackingDashboard.vue')
    assert.match(special, /useColumnVisibility\('attendance-special-tracking'/)
    assert.match(special, /ColumnVisibilityMenu/)
    assert.match(special, /toggleSort/)
    const tracking = read('apps/web/components/AttendanceTrackingDashboard.vue')
    assert.match(tracking, /useColumnVisibility\('attendance-tracking-weekly'/)
    assert.match(tracking, /ColumnVisibilityMenu/)
    assert.match(tracking, /orderedWeeks/)
    const services = read('apps/web/pages/attendance/index.vue')
    assert.match(services, /useColumnVisibility\('attendance-sessions'/)
    assert.match(services, /toggleSessionSort/)
    assert.match(services, /SortableTh/)
    const newcomers = read('apps/web/components/VisitorsListView.vue')
    assert.match(newcomers, /useColumnVisibility\('attendance-newcomers'/)
    assert.match(newcomers, /ColumnVisibilityMenu/)
    assert.match(newcomers, /SortableTh/)
  })

  it('makes AVS weekly reports public, role-profile reachable and available in Telegram', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/pages/avs-weekly-report.vue')))
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/public/outreach-locations.get.ts')),
    )
    assert.ok(
      existsSync(
        path.join(
          root,
          'apps/web/server/api/public/outreach-weekly-reports.post.ts',
        ),
      ),
    )
    const post = read('apps/web/server/api/public/outreach-weekly-reports.post.ts')
    assert.match(post, /outreachWeeklyReportSchema/)
    assert.match(post, /secretary_name/)
    assert.match(post, /notifyOutreachWeeklyReport/)
    const page = read('apps/web/pages/avs-weekly-report.vue')
    assert.match(page, /layout: 'public'/)
    assert.match(page, /AVS weekly report/)
    assert.match(page, /\/api\/public\/outreach-weekly-reports/)
    const avs = read('apps/web/pages/avs.vue')
    assert.match(avs, /\/avs-weekly-report/)
    const roles = read('packages/shared/src/role-profiles.ts')
    assert.match(roles, /'outreach_weekly_reports'/)
    const sections = read('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /key: 'avs'/)
    assert.match(sections, /tab: 'avs_weekly'/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'apps/web/server/api/telegram/mini/avs-weekly-report.get.ts',
        ),
      ),
    )
    assert.ok(
      existsSync(
        path.join(
          root,
          'apps/web/server/api/telegram/mini/avs-weekly-report.post.ts',
        ),
      ),
    )
    const app = read('apps/web/pages/telegram/app.vue')
    assert.match(app, /activeTab === 'avs_weekly'/)
    assert.match(app, /submitAvsWeeklyReport/)
    const mig = 'services/directus/schema/migrations/20261229_0296_avs_weekly_public.sql'
    assert.ok(existsSync(path.join(root, mig)))
    assert.match(read(mig), /secretary_name/)
    assert.ok(existsSync(path.join(root, 'tests/db/87_avs_weekly_public.sql')))
  })

  it('adds feedback template manager, drag ordering, responder notes and more answer types', () => {
    const shared = read('packages/shared/src/schemas/operations.ts')
    for (const type of ["'number'", "'date'", "'email'", "'phone'", "'url'", "'select'"]) {
      assert.ok(shared.includes(type), `missing feedback type ${type}`)
    }
    assert.match(shared, /allow_note/)
    assert.match(shared, /feedbackQuestionTypeHasOptions/)
    const editor = read('apps/web/components/FeedbackQuestionEditor.vue')
    assert.match(editor, /startDrag/)
    assert.match(editor, /dropOn/)
    assert.match(editor, /moveQuestion/)
    assert.match(editor, /Allow note/)
    assert.match(editor, /Template manager/)
    assert.ok(existsSync(path.join(root, 'apps/web/pages/events/feedback-templates.vue')))
    const manager = read('apps/web/pages/events/feedback-templates.vue')
    assert.match(manager, /Event feedback template manager/)
    assert.match(manager, /FeedbackQuestionEditor/)
    const events = read('apps/web/pages/events/index.vue')
    assert.match(events, /\/events\/feedback-templates/)
    const input = read('apps/web/components/FeedbackQuestionsInput.vue')
    assert.match(input, /allow_note/)
    assert.match(input, /question\.type === 'number'/)
    assert.match(input, /question\.type === 'select'/)
    assert.match(input, /question\.type === 'email'/)
    assert.match(input, /\_\_note/)
    const publicFeedback = read('apps/web/server/api/public/events/[id]/feedback.post.ts')
    assert.match(publicFeedback, /\_\_note/)
    const miniFeedback = read('apps/web/server/api/telegram/mini/feedback.post.ts')
    assert.match(miniFeedback, /\_\_note/)
    const mindshift = read('apps/web/server/api/public/mindshift-feedback.post.ts')
    assert.match(mindshift, /\_\_note/)
    const analysis = read('apps/web/components/FeedbackAnalysis.vue')
    assert.match(analysis, /question\.type === 'select'/)
    const list = read('apps/web/components/FeedbackList.vue')
    assert.match(list, /\_\_note/)
    const telegram = read('apps/web/pages/telegram/app.vue')
    assert.match(telegram, /question\.allow_note/)
    assert.match(telegram, /question\.type === 'select'/)
  })
})
