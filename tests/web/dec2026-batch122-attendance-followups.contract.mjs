import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 122 — attendance, feedback and tracking follow-ups', () => {
  it('keeps Retreats & Rally separate and adds a Special Programs tab in Record', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /id: 'retreats_rally'/)
    assert.match(weekly, /id: 'special_programs'/)
    assert.match(weekly, /label: 'Special Programs'/)
    assert.match(weekly, /special_program=easter_retreat/)
    assert.match(weekly, /special_program=wedding/)
    assert.match(weekly, /RETREAT_RALLY_KEYS/)
    assert.match(weekly, /isRetreatRallyProgramme/)
    assert.match(weekly, /route\.query\.special_program/)
    assert.match(weekly, /ATTENDANCE_SPECIAL_PROGRAMS\.filter/)
  })

  it('collapses service attendance sections by default', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /const expandedServices = ref<Record<string, boolean>>\(\{\}\)/)
    assert.match(weekly, /function isServiceExpanded/)
    assert.match(weekly, /function toggleService/)
    assert.match(weekly, /v-if="isServiceExpanded\(service\.service_key\)"/)
    assert.match(weekly, /Click the arrow to open/)
  })

  it('limits people details to wedding/funeral and mirrors baby-dedication parent input', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /specialIsWedding \|\| specialIsFuneral/)
    assert.match(weekly, /specialPrimaryNotMember/)
    assert.match(weekly, /specialSecondaryNotMember/)
    assert.match(weekly, /Not a member/)
    assert.match(weekly, /Select from People/)
    assert.match(weekly, /Type the full name/)
    const modal = read('apps/web/components/ProgrammeReportView.vue')
    assert.match(modal, /primary_not_member/)
    assert.match(modal, /secondary_not_member/)
    assert.match(modal, /v-if="editIsWedding \|\| editIsFuneral"/)
    assert.match(modal, /Not a member/)
  })

  it('adds preacher name and topic to Devotional/Revival capture, print and Telegram summary', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /Preacher's name/)
    assert.match(weekly, /service\.preacher_name/)
    assert.match(weekly, /service\.sermon_topic/)
    assert.match(weekly, /\['devotional_children', 'devotional_adults', 'revival'\]/)
    const print = read('apps/web/pages/attendance/weekly/print.vue')
    assert.match(print, /preacher_name/)
    assert.match(print, /sermon_topic/)
    assert.match(print, /Preacher:/)
    assert.match(print, /Topic:/)
    const image = read('apps/web/server/utils/attendance-report-image.ts')
    assert.match(image, /preacherName/)
    assert.match(image, /sermonTopic/)
    assert.match(image, /Preacher:/)
    const summary = read('apps/web/server/utils/attendance-summary.ts')
    assert.match(summary, /preacher_name/)
    assert.match(summary, /sermon_topic/)
    const notify = read('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(notify, /sermonLines/)
    assert.match(notify, /Preacher: \$\{service\.preacher_name/)
    assert.match(notify, /Topic: \$\{service\.sermon_topic/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261229_0293_attendance_preacher_topic.sql',
        ),
      ),
    )
    const mig = read(
      'services/directus/schema/migrations/20261229_0293_attendance_preacher_topic.sql',
    )
    assert.match(mig, /preacher_name/)
    assert.match(mig, /sermon_topic/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261229_0293_attendance_preacher_topic.down.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/87x_attendance_preacher.sql')))
  })

  it('allows event organisers to access feedback in the organiser workspace', () => {
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/organiser/events/[id]/feedback.get.ts'),
      ),
    )
    const route = read('apps/web/server/api/organiser/events/[id]/feedback.get.ts')
    assert.match(route, /getOrganiserEventAccess/)
    assert.match(route, /event_feedback/)
    assert.match(route, /feedback_questions/)
    const list = read('apps/web/components/FeedbackList.vue')
    assert.match(list, /organiser\?: boolean/)
    assert.match(list, /\/api\/organiser\/events\/\$\{props\.eventId\}\/feedback/)
    assert.match(list, /res\.meta\.feedback_questions/)
    const page = read('apps/web/pages/organiser/events/[id].vue')
    assert.match(page, /id: 'feedback'/)
    assert.match(page, /<FeedbackList :event-id="id" organiser :can-manage="true" \/>/)
    const patch = read('apps/web/server/api/events/[id]/feedback-questions.patch.ts')
    assert.match(patch, /collaboratorAreas/)
    assert.match(patch, /organiserFetch/)
    const sections = read('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /organiser:\$\{event\.id\}:feedback/)
  })

  it('adds standalone special programmes tracking grouped by type with missing-branch column', () => {
    const tracking = read('apps/web/server/api/attendance/tracking.get.ts')
    assert.match(tracking, /special_tracking/)
    assert.match(tracking, /branches_missing/)
    assert.match(tracking, /missing_branches/)
    assert.match(tracking, /ATTENDANCE_SPECIAL_PROGRAMS\.map/)
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/components/AttendanceSpecialTrackingDashboard.vue'),
      ),
    )
    const dashboard = read('apps/web/components/AttendanceSpecialTrackingDashboard.vue')
    assert.match(dashboard, /Special programmes tracking/)
    assert.match(dashboard, /grouped by programme type/)
    assert.match(dashboard, /Branches missing data/)
    assert.match(dashboard, /row\.missing_branches\.join/)
    const page = read('apps/web/pages/attendance/index.vue')
    assert.match(page, /special_tracking/)
    assert.match(page, /Special programmes tracking/)
    assert.match(page, /<AttendanceSpecialTrackingDashboard/)
  })

  it('adds program type column and filter to the Services list', () => {
    const api = read('apps/web/server/api/attendance/index.get.ts')
    assert.match(api, /sheetProgrammeById/)
    assert.match(api, /program_type: programType/)
    assert.match(api, /special_program: specialProgram/)
    const types = read('apps/web/types/portal.ts')
    assert.match(types, /program_type\?: string \| null/)
    const page = read('apps/web/pages/attendance/index.vue')
    assert.match(page, /programTypeLabel/)
    assert.match(page, /key: 'program_type', label: 'Program type'/)
    assert.match(page, /sessionColumnVisible\('program_type'\)/)
    assert.match(page, /Filter by program type/)
  })
})
