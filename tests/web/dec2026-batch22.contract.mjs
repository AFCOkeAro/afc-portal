/**
 * AFC-1476 Dec 2026 batch 22 contract:
 * - Official newcomer recognition comes from the newcomer bio/visitors
 *   register, and official Teacher's Conference attendance/status comes from
 *   the teacher_conferences + teacher_conference_attendance markers register
 *   (no manual count/checkbox as the official source; legacy counts only as
 *   fallback when no register rows exist).
 * - Conference centres resolve their canonical main location by matching the
 *   branch name to the centre name (Oke Aro not Olambe; Oke Oko not Orudu
 *   Agira), with connected branches listed beneath the centre.
 * - Friendly long dates (July 26 2026) in Telegram, notifications and key
 *   web attendance displays.
 * - Service-specific attendance categories with male/female rows and
 *   auto-calculated totals in Telegram and on weekly sheets: Prayer Room two
 *   time slots male/female only; Elementary Children/Adults; Youth
 *   Youth/Children/Adult; other services Adult/Children; Sunday School
 *   teachers + classes.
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

describe('Official newcomer and Teacher’s Conference registers', () => {
  it('derives Teacher’s Conference status from the markers register', () => {
    const get = codeOf('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(get, /export async function loadTeacherConferenceMarker/)
    assert.match(get, /\/items\/teacher_conferences/)
    assert.match(get, /\/items\/teacher_conference_attendance/)
    assert.match(get, /conference_date: \{ _gte: isoShift\(serviceDate, -2\) \}/)
    assert.match(get, /conference_date: \{ _lte: serviceDate \}/)
    assert.match(get, /submitted: marked > 0/)
    assert.match(get, /present_count: present/)
    assert.match(get, /teachers_conference_submitted: teacherConference\.submitted/)
    assert.match(get, /teacher_conference: await loadTeacherConferenceMarker/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.doesNotMatch(put, /teachers_conference_submitted: form\./)
    const page = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.doesNotMatch(page, /v-model="teachersConferenceSubmitted"/)
    assert.match(page, /Teacher’s Conference — official markers register/)
    assert.match(page, /v-if="selectedIsConferenceBranch"/)
    assert.match(page, /teachers_conference_present/)
    assert.match(
      page,
      /:to="`\/sunday-school\/teachers-conference\?branch=\$\{branchId\}`"/,
    )
    const conferencePage = codeOf('apps/web/pages/sunday-school/teachers-conference.vue')
    assert.match(conferencePage, /route\.query\.branch/)
  })

  it('treats the visitors bio register as the official newcomer source with legacy fallback', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /const registered = visitorsByBranch\.get\(branchId\) \?\? 0/)
    assert.match(profile, /registered > 0/)
    assert.match(profile, /const compareRegistered = compareVisitorsByBranch/)
    const history = codeOf('apps/web/server/api/attendance/sheets/history.get.ts')
    assert.match(history, /visitorsForDate > 0\s*\?\s*visitorsForDate/)
    assert.match(history, /Math\.max\(visitorsForDate, legacyNewcomers\)/)
    const attendance = codeOf('apps/web/server/api/attendance/index.get.ts')
    assert.match(attendance, /registeredNewcomers/)
    assert.match(attendance, /'visitors'/)
    assert.match(
      attendance,
      /newcomers_count:\s*registered > 0 \? registered : legacyNewcomers/,
    )
    const engagement = codeOf('apps/web/server/utils/centre-engagement.ts')
    assert.match(engagement, /const registered = visitorByDate\.get\(date\) \?\? 0/)
    assert.match(engagement, /registered > 0 \? registered/)
  })
})

describe('Conference-centre canonical main location', () => {
  it('anchors the centre on the branch whose name matches the centre', () => {
    const list = codeOf('apps/web/server/api/conference-centres.get.ts')
    assert.match(list, /normName/)
    assert.match(list, /const isAnchor =/)
    assert.match(list, /normName\(branchName\) === normName\(row\.name\)/)
    assert.match(list, /branches: ordered/)
    const detail = codeOf('apps/web/server/api/conference-centres/[id].get.ts')
    assert.match(
      detail,
      /normName\(names\.get\(String\(entry\.branch\)\)\) ===\s*normName\(centreName\)/,
    )
    assert.match(detail, /if \(anchor\) row = anchor/)
    assert.match(detail, /connected_branches: connectedBranches/)
    assert.match(detail, /main_location:/)
    const page = codeOf('apps/web/pages/conference-centres/[id].vue')
    assert.match(page, /Main location/)
    assert.match(page, /Branches under this conference centre/)
    assert.match(page, /data\.connected_branches/)
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /centreAnchorRow/)
    assert.match(profile, /mainLocation/)
    assert.match(profile, /branchList\.sort/)
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, />Main location</)
    assert.match(view, /c\.mainLocation \?\? c\.centre/)
  })
})

describe('Friendly day/month/year dates in Telegram and attendance UI', () => {
  it('ships a shared long-date formatter and uses it across Telegram', () => {
    assert.ok(existsSync(path.join(root, 'packages/shared/src/date-format.ts')))
    const helper = codeOf('packages/shared/src/date-format.ts')
    assert.match(helper, /export function formatFriendlyDate/)
    assert.match(helper, /export function formatFriendlyMonth/)
    assert.match(helper, /export function formatFriendlyDateTime/)
    assert.match(helper, /return `\$\{month\} \$\{day\} \$\{year\}`/)
    assert.match(read('packages/shared/src/index.ts'), /export \* from '\.\/date-format'/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /formatFriendlyDate/)
    assert.match(app, /formatFriendlyDateTime/)
    assert.match(app, /formatFriendlyMonth/)
    assert.match(app, /formatLongDate\(row\.date\)/)
    assert.match(app, /formatMonthYear\(report\.month\)/)
    assert.match(app, /formatLongDate\(profileData\.profile\.from\)/)
    assert.match(app, /formatLongDate\(row\.visit_date\)/)
    assert.match(app, /formatLongDate\(row\.next_follow_up_date\)/)
    assert.match(app, /formatLongDate\(session\.date\)/)
    const bot = codeOf('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /formatFriendlyDateTime/)
    assert.match(bot, /formatFriendlyDate/)
    assert.match(bot, /due \$\{row\.due_date \? fmtBotDate\(String\(row\.due_date\)\)/)
    const notify = codeOf('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /formatFriendlyDateTime\(input\.startAt\)/)
    const attendance = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(attendance, /Date: \$\{formatFriendlyDate\(form\.service_date\)\}/)
  })

  it('uses friendly dates on the weekly sheet, print and Teacher’s Conference pages', () => {
    const weekly = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /formatFriendlyDate\(value\)/)
    const print = codeOf('apps/web/pages/attendance/weekly/print.vue')
    assert.match(print, /formatFriendlyDate\(value\)/)
    const conference = codeOf('apps/web/pages/sunday-school/teachers-conference.vue')
    assert.match(conference, /formatFriendlyDate\(value\)/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /Date: \$\{formatFriendlyDate\(form\.service_date\)\}/)
  })
})

describe('Service-specific male/female attendance categories + auto totals', () => {
  it('declares the board row shapes in shared schema and legacy headcounts', () => {
    const schema = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /ATTENDANCE_SERVICE_ROW_DEFS/)
    assert.match(schema, /prayer_0730/)
    assert.match(schema, /prayer_0830/)
    assert.match(schema, /category: 'youth', label: 'Youth'/)
    assert.match(schema, /category: 'children', label: 'Children'/)
    assert.match(schema, /category: 'adults', label: 'Adult'/)
    assert.match(schema, /attendanceSheetRowsInputSchema/)
    const weekly = codeOf('apps/web/server/utils/attendance-weekly.ts')
    assert.match(weekly, /if \(serviceKey === 'prayer_room'\)/)
    assert.match(weekly, /if \(serviceKey === 'youth'\)/)
    assert.match(weekly, /headcount_men: hasSplit \? sumField\(rows, 'male'\) : null/)
    assert.match(weekly, /const youth = byCategory\('youth'\)/)
  })

  it('Telegram renders per-service rows with male/female inputs and auto totals', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /ATTENDANCE_SERVICE_ROW_DEFS/)
    assert.match(app, /interface MiniAttendanceRow/)
    assert.match(app, /function defaultAttendanceRows/)
    assert.match(app, /function resetAttendanceRows/)
    assert.match(app, /attendanceTotalMale = computed/)
    assert.match(app, /attendanceTotalFemale = computed/)
    assert.match(app, /attendanceGrandTotal = computed/)
    assert.match(app, /attendanceRowTotal\(row\)/)
    assert.match(app, /prayerRoomRowDefs\(/)
    assert.match(
      app,
      /Prayer Room: Male\/Female at \$\{attendancePrayerTimes\.value\[0\]\} and \$\{attendancePrayerTimes\.value\[1\]\}/,
    )
    assert.match(app, /Youth Service: Youth, Children and Adult/)
    assert.match(app, /Elementary Sunday School: Elementary classes/)
    assert.match(app, /rows: attendanceRows\.value\.map/)
    assert.match(app, /\/api\/telegram\/mini\/attendance\/options/)
    assert.doesNotMatch(app, /v-model\.number="attendanceForm\.men"/)
    assert.doesNotMatch(app, /v-model\.number="attendanceForm\.women"/)
    assert.doesNotMatch(app, /v-model\.number="attendanceForm\.children"/)
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/telegram/mini/attendance/options.get.ts'),
      ),
    )
    const options = codeOf('apps/web/server/api/telegram/mini/attendance/options.get.ts')
    assert.match(options, /sunday_school_classes/)
    assert.match(options, /classes:/)
  })

  it('Telegram POST persists per-category male/female counts and totals', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /rows: z/)
    assert.match(
      route,
      /import \{ legacyHeadcounts \} from '\.\.\/\.\.\/\.\.\/utils\/attendance-weekly'/,
    )
    assert.match(route, /legacyHeadcounts\(form\.service_key, inputRows\)/)
    assert.match(route, /upsertCount\(row\.category, 'male'/)
    assert.match(route, /upsertCount\(\s*row\.category,\s*'female'/)
    assert.match(route, /headcount_men:/)
    assert.match(route, /headcount_women:/)
    assert.match(route, /rowSummaryLines/)
    assert.match(route, /Male \$\{male\} · Female \$\{female\} · Total/)
    assert.match(
      route,
      /Total attendance: \$\{total\} \(Male \$\{totalMale\} · Female \$\{totalFemale\}\)/,
    )
    assert.match(route, /const key = `\$\{category\}\|\$\{sex\}`/)
    assert.match(route, /body: \{ count, category_other_label: label \}/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /const key = `\$\{row\.category\}\|\$\{entry\.sex\}`/)
    assert.match(
      put,
      /body: \{ count: entry\.count, category_other_label: row\.label \?\? null \}/,
    )
  })

  it('weekly sheet offers the board rows and auto male/female totals', () => {
    const page = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(page, /prayerRoomRowDefs\(/)
    assert.match(page, /branchPrayerTimes\.value\[0\]/)
    assert.match(page, /branchPrayerTimes\.value\[1\]/)
    assert.match(page, /emptyRow\('youth', 'Youth'\)/)
    assert.match(page, /emptyRow\('children', 'Children'\)/)
    assert.match(page, /emptyRow\('adults', 'Adult'\)/)
    assert.match(page, /capability\('youth', 'Young People Service', 'Youths'\)/)
    assert.match(page, /function bibleSectionRows\(\): SheetRow\[\]/)
  })
})
