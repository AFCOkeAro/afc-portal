/**
 * AFC-1476 Dec 2026 batch 21 contract:
 * - Conference centres record blessings and newcomer bio details; newcomers
 *   are verifiable visitors-register records with bio/tracking fields rather
 *   than manual counts on weekly sheets and Telegram attendance.
 * - Teacher's Conference calendar schedule: every Saturday 11:00, last
 *   Saturday moved to Friday 18:00, quarterly Combined (Jan/Apr/Jul/Oct),
 *   Zonal (Feb/Jun/Aug/Dec), with start time + combined location.
 * - Sunday School combined-class tick and extended-into-Devotional flag on
 *   registers/kiosk/Telegram; marking extended syncs the Devotional service
 *   as Extended Sunday School.
 * - Enrolling a student updates the class locally without a page refresh.
 * - Pastor leaders can create Sunday School classes in Telegram.
 * - Telegram feedback renders the event's configured feedback questions and
 *   validates required questions server-side.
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

describe('Conference centre blessings + verifiable newcomer bios', () => {
  it('shows blessings and newcomer bio capture on conference centre sheets', () => {
    const page = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(
      page,
      /kind\.value === 'sunday' \|\|[\s\S]{0,120}kind\.value === 'special' \|\|[\s\S]{0,120}kind\.value === 'conference_centre'/,
    )
    assert.match(page, /Newcomers — bio details/)
    assert.match(page, /data-testid="newcomers-bio"/)
    assert.match(page, /newcomers: newcomers\.value/)
    assert.doesNotMatch(page, /v-model\.number="attendanceForm\.newcomers"/)
    assert.doesNotMatch(page, /emptyRow\('newcomers', 'Newcomers'\)/)
  })

  it('stores newcomer bios in the visitors register and reads them back', () => {
    const schema = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /attendanceSheetNewcomerSchema/)
    assert.match(schema, /visitor_first_name/)
    assert.match(schema, /age_group/)
    assert.match(schema, /newcomers: z\.array\(attendanceSheetNewcomerSchema\)/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /if \(form\.newcomers !== undefined\)/)
    assert.match(put, /\/items\/visitors/)
    assert.match(put, /visitor_first_name: entry\.visitor_first_name/)
    assert.match(put, /let newcomersTotal = 0/)
    const get = codeOf('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(get, /let newcomers: Array/)
    assert.match(get, /fields:[\s\S]{0,200}visitor_first_name/)
    assert.match(get, /newcomers,/)
    const history = codeOf('apps/web/server/api/attendance/sheets/history.get.ts')
    assert.match(history, /visitorCountByDate/)
    assert.match(history, /Math\.max\(visitorsForDate, legacyNewcomers\)/)
  })

  it('includes conference-sheet blessings and visitors in centre engagement', () => {
    const engagement = codeOf('apps/web/server/utils/centre-engagement.ts')
    assert.match(engagement, /attendance_sheets/)
    assert.match(engagement, /kind: \{ _eq: 'conference_centre' \}/)
    assert.match(engagement, /visitorByDate/)
    assert.match(engagement, /legacyByDate/)
  })

  it('Telegram attendance captures newcomer bio entries instead of a manual count', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /newcomer_entries: z/)
    assert.match(route, /visitor_first_name: z\.string\(\)/)
    assert.match(route, /supportsNewcomers &&\s*form\.newcomer_entries/)
    assert.match(route, /source: 'walk_in'/)
    assert.match(route, /let newcomers = 0/)
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /interface MiniAttendanceNewcomer/)
    assert.match(page, /Newcomers — bio details/)
    assert.match(page, /addAttendanceNewcomer/)
    assert.match(
      page,
      /newcomer_entries: miniNewcomerPayload\(\)|newcomer_entries: attendanceNewcomers\.value/,
    )
    assert.doesNotMatch(page, /v-model\.number="attendanceForm\.newcomers"/)
    assert.match(page, /extended_sunday_school/)
  })
})

describe("Teacher's Conference calendar schedule", () => {
  it('supports the dedicated schedule recurrence with time, location and labels', () => {
    const helper = codeOf('packages/shared/src/calendar-reminders.ts')
    assert.match(helper, /'teachers_conference'/)
    assert.match(helper, /Teacher’s Conference schedule/)
    assert.match(helper, /export function teachersConferenceOccurrence/)
    assert.match(helper, /export function teachersConferenceInfoForDate/)
    assert.match(helper, /export function reminderOccurrenceDetails/)
    assert.match(helper, /isLastSaturday/)
    assert.match(helper, /start_time: '18:00'/)
    assert.match(helper, /\[1, 4, 7, 10\]\.includes\(month\)/)
    assert.match(helper, /\[2, 6, 8, 12\]\.includes\(month\)/)
    assert.match(helper, /Combined/)
    assert.match(helper, /Zonal/)
    assert.match(helper, /Friday evening/)
    const schema = codeOf('packages/shared/src/schemas/calendar-reminders.ts')
    assert.match(schema, /start_time: z/)
    assert.match(schema, /location: z\.string/)
  })

  it('ships migration 0244 columns/constraint/seed and API/UI wiring', () => {
    const migration = codeOf(
      'services/directus/schema/migrations/20261221_0244_teacher_conference_schedule_and_combined_classes.sql',
    )
    assert.match(migration, /ADD COLUMN IF NOT EXISTS start_time text/)
    assert.match(migration, /ADD COLUMN IF NOT EXISTS location text/)
    assert.match(migration, /'teachers_conference'/)
    assert.match(migration, /INSERT INTO calendar_reminders/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0244_teacher_conference_schedule_and_combined_classes.down.sql',
        ),
      ),
    )
    const util = codeOf('apps/web/server/utils/calendar-reminders.ts')
    assert.match(util, /start_time: string \| null/)
    assert.match(util, /location: string \| null/)
    const feed = codeOf('apps/web/server/api/calendar/index.get.ts')
    assert.match(feed, /occurrence\.label/)
    assert.match(feed, /occurrence\.start_time/)
    const page = codeOf('apps/web/pages/calendar/index.vue')
    assert.match(page, /Start time \(optional\)/)
    assert.match(page, /Combined location \(optional\)/)
    assert.match(page, /Teacher’s Conference schedule/)
    const conferencePage = codeOf('apps/web/pages/sunday-school/teachers-conference.vue')
    assert.match(conferencePage, /teachersConferenceInfoForDate/)
    assert.match(conferencePage, /conferenceScheduleLabel/)
  })
})

describe('Sunday School combined classes + extended Devotional', () => {
  it('adds combined/extended flags to schema, migration and register APIs', () => {
    const schema = read('packages/shared/src/schemas/sunday-school.ts')
    assert.match(schema, /combined_class: z\.boolean\(\)\.optional\(\)/)
    assert.match(schema, /extended_into_devotional: z\.boolean\(\)\.optional\(\)/)
    const migration = codeOf(
      'services/directus/schema/migrations/20261221_0244_teacher_conference_schedule_and_combined_classes.sql',
    )
    assert.match(migration, /ADD COLUMN IF NOT EXISTS combined_class boolean/)
    assert.match(migration, /ADD COLUMN IF NOT EXISTS extended_into_devotional boolean/)
    const post = codeOf('apps/web/server/api/sunday-school/registers/index.post.ts')
    assert.match(post, /combined_class: form\.combined_class === true/)
    assert.match(
      post,
      /extended_into_devotional: form\.extended_into_devotional === true/,
    )
    assert.match(post, /syncExtendedSundaySchoolSession/)
    const patch = codeOf('apps/web/server/api/sunday-school/registers/[id].patch.ts')
    assert.match(patch, /patch\.combined_class = form\.combined_class/)
    assert.match(patch, /syncExtendedSundaySchoolSession/)
    const helper = codeOf('apps/web/server/utils/sunday-school.ts')
    assert.match(helper, /export async function syncExtendedSundaySchoolSession/)
    assert.match(helper, /special_note: 'Extended Sunday School'/)
    assert.match(helper, /sheet_service_key: 'devotional_adults'/)
  })

  it('shows the ticks on the register page, kiosk and Telegram', () => {
    const register = codeOf('apps/web/pages/sunday-school/registers/[id].vue')
    assert.match(register, /Combined class/)
    assert.match(register, /Sunday School extended into Devotional Service/)
    assert.match(register, /combined_class: combinedClass\.value/)
    const kiosk = codeOf('apps/web/pages/sunday-school/kiosk.vue')
    assert.match(kiosk, /Combined class/)
    assert.match(kiosk, /extended_into_devotional: extendedDevotional\.value/)
    const ssGet = codeOf('apps/web/server/api/telegram/mini/sunday-school.get.ts')
    assert.match(ssGet, /combined_class,extended_into_devotional/)
    const ssPost = codeOf('apps/web/server/api/telegram/mini/sunday-school.post.ts')
    assert.match(ssPost, /combined_class: z\.boolean\(\)\.optional\(\)/)
    assert.match(ssPost, /syncExtendedSundaySchoolSession/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /ssCombinedClass/)
    assert.match(app, /ssExtendedDevotional/)
  })
})

describe('Sunday School enrolment without page refresh', () => {
  it('updates the class and pool locally instead of refreshing the route', () => {
    const page = codeOf('apps/web/pages/sunday-school/[id].vue')
    const enrolBody = page.slice(
      page.indexOf('async function enrolPerson'),
      page.indexOf('async function unenrolPerson'),
    )
    assert.match(enrolBody, /api\.post\(`\/api\/sunday-school\/\$\{id\}\/enrol`/)
    assert.match(enrolBody, /classRow\.value = \{/)
    assert.match(enrolBody, /students\.value = \{/)
    assert.doesNotMatch(enrolBody, /\brefresh\(\)/)
    assert.doesNotMatch(enrolBody, /refreshStudents\(\)/)
  })
})

describe('Pastor access to create Sunday School class in Telegram', () => {
  it('recognises pastor leaders and exposes class creation', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /isPastorLeader/)
    assert.match(access, /row\.pastor/)
    assert.match(access, /row\.leader/)
    assert.match(access, /row\.overseer/)
    assert.match(access, /canCreateSundaySchoolClass/)
    const bootstrap = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(bootstrap, /canCreateSundaySchoolClass/)
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/telegram/mini/sunday-school/class.post.ts'),
      ),
    )
    const endpoint = codeOf(
      'apps/web/server/api/telegram/mini/sunday-school/class.post.ts',
    )
    assert.match(endpoint, /access\.canCreateSundaySchoolClass/)
    assert.match(endpoint, /sundaySchoolClassCreateSchema/)
    assert.match(endpoint, /'\/items\/sunday_school_classes'/)
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /canCreateSundaySchoolClass/)
    assert.match(page, /createTelegramSundayClass/)
    assert.match(page, /Create Sunday School class/)
    assert.match(page, /\/api\/telegram\/mini\/sunday-school\/class/)
  })
})

describe('Telegram feedback follows the event configuration', () => {
  it('returns required flags and renders configured question types', () => {
    const mini = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /required: question\.required === true/)
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /selectedFeedbackEvent\?\.feedbackQuestions\.length/)
    assert.match(page, /v-for="question in selectedFeedbackEvent\.feedbackQuestions"/)
    assert.match(page, /question\.type === 'textarea'/)
    assert.match(page, /question\.type === 'stars'/)
    assert.match(page, /question\.type === 'radio'/)
    assert.match(page, /question\.type === 'checkbox'/)
    assert.match(page, /question\.type === 'branch'/)
    assert.match(page, /Please answer:/)
    const route = codeOf('apps/web/server/api/telegram/mini/feedback.post.ts')
    assert.match(route, /missingRequired/)
    assert.match(route, /question\?\.required === true/)
    assert.match(route, /feedback_required_questions/)
  })
})
