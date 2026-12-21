/**
 * AFC-1476 Dec 2026 batch 18 contract:
 * - Zone/profile newcomers no longer default to zero (latest visitor year
 *   probe + attendance-sheet newcomer fallback), devotional average appears
 *   on the hero card, conference-centre average comes only from recorded
 *   Conference attendance, section headings are visible.
 * - Profile page switches between area/zone/branch/BSC/conference centre,
 *   has a report-year selector, sorts conference centres by year, and edits
 *   conference centres inline (reflected on the individual centre profile).
 * - Person profile collapses same-named department roles into one row with
 *   a Level column (e.g. WCS — Branch, Zone, Area).
 * - Lightweight calendar reminders (migration 0241): recurring placeholders
 *   with pause ranges, per-occurrence move/cancel exceptions, calendar feed
 *   integration, management UI and daily reminder cron.
 * - BSC and Conference Centre profiles show average attendance and three
 *   trend charts (attendance, blessings, newcomers) in a three-column row.
 * - Sunday School student care (migration 0242): notes + temporary-away
 *   categories (in school/travelling/sick/other), grouped on the class and
 *   excluded from ordinary absence counts.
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

describe('zone/branch profile fixes (newcomers, devotional, conference, headings)', () => {
  it('newcomers probe the latest visitor year and fall back to attendance-sheet counts', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /latestVisitorYear/)
    assert.match(profile, /attendanceNewcomersByBranch/)
    assert.match(profile, /attendance_counts/)
    assert.match(profile, /category: \{ _eq: 'newcomers' \}/)
    assert.match(profile, /visitorsByBranch/)
    assert.match(profile, /Math\.max\(/)
  })

  it('computes devotional average and uses only Conference attendance for centres', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /devotionalAvg: number \| null/)
    assert.match(profile, /session_type\?: string \| null/)
    assert.match(profile, /const devotionalSessions = scopeSessions\.filter/)
    assert.match(profile, /'conference_centre'/)
    assert.match(profile, /conf_conference/)
    assert.match(profile, /conferenceSessions\.filter/)
    assert.match(profile, /leaderId: centre\.leader \? String\(centre\.leader\) : null/)
  })

  it('hero card shows devotional average and headings are visible', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /avg devotional/)
    assert.match(view, /profile\.attendance\.devotionalAvg/)
    assert.match(view, /text-afc-800 dark:text-afc-100/)
    assert.match(view, /No recorded attendance yet/)
  })
})

describe('profile switching, year selector and inline section editing', () => {
  it('offers a profile switcher for area, zone, branch, BSC and conference centre', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /Switch profile/)
    assert.match(view, /Profile type/)
    assert.match(view, /Bible Study Centre/)
    assert.match(view, /Conference Centre/)
    assert.match(view, /goToSwitchedProfile/)
    assert.match(view, /\/conference-centres/)
    assert.match(view, /\/bscs/)
  })

  it('offers a report-year selector and year sorting for conference centres', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /Report year/)
    assert.match(view, /pickYear/)
    assert.match(view, /Year started \(newest\)/)
    assert.match(view, /sortedConferenceCentres/)
  })

  it('edits a conference centre row from the zone profile and refreshes it', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /openCentreEdit/)
    assert.match(view, /saveCentreEdit/)
    assert.match(view, /api\.patch\(`\/api\/conference-centres\/\$\{centre\.id\}`/)
    assert.match(view, /refreshProfile\(\)/)
    assert.match(view, /Edit \$\{centreEditTarget\?\.centre/)
  })
})

describe('person profile department roles grouped by level', () => {
  it('groups same-named departments into one row with a Level column', () => {
    const page = codeOf('apps/web/pages/people/[id].vue')
    assert.match(page, /groupedDepartments/)
    assert.match(page, /departmentLevelLabel/)
    assert.match(page, /v-for="group in groupedDepartments"/)
    assert.match(page, /<span>Department<\/span>/)
    assert.match(page, /<span>Role<\/span>/)
    assert.match(page, /<span>Level<\/span>/)
    assert.match(page, /group\.levelLabel/)
    assert.match(page, /group\.roleLabel/)
  })
})

describe('lightweight calendar reminders (0241)', () => {
  it('ships migration 0241 with series, exceptions, grants and rollback', () => {
    const migration = codeOf(
      'services/directus/schema/migrations/20261221_0241_calendar_reminders.sql',
    )
    assert.match(migration, /CREATE TABLE IF NOT EXISTS calendar_reminders/)
    assert.match(migration, /CREATE TABLE IF NOT EXISTS calendar_reminder_exceptions/)
    assert.match(migration, /recurrence\s+text NOT NULL DEFAULT 'none' CHECK/)
    assert.match(migration, /paused_from/)
    assert.match(migration, /occurrence_date date NOT NULL/)
    assert.match(
      migration,
      /action\s+text NOT NULL CHECK \(action IN \('moved', 'cancelled'\)\)/,
    )
    assert.match(
      migration,
      /GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_reminders TO directus_app/,
    )
    assert.match(migration, /REVOKE ALL ON calendar_reminders FROM PUBLIC/)
    assert.match(migration, /directus_collections/)
    assert.match(migration, /directus_permissions/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0241_calendar_reminders.down.sql',
        ),
      ),
    )
    const down = read(
      'services/directus/schema/migrations/rollback/20261221_0241_calendar_reminders.down.sql',
    )
    assert.match(down, /DROP TABLE IF EXISTS calendar_reminder_exceptions/)
    assert.match(down, /DROP TABLE IF EXISTS calendar_reminders/)
    const dbTest = read('tests/db/182_calendar_reminders.sql')
    assert.match(dbTest, /calendar_reminder_exceptions_move_shape/)
  })

  it('shared recurrence helper supports weekly/monthly nth, pauses and exceptions', () => {
    const helper = codeOf('packages/shared/src/calendar-reminders.ts')
    assert.match(helper, /reminderOccurrenceDates/)
    assert.match(helper, /projectReminderOccurrences/)
    assert.match(helper, /monthly_nth_weekday/)
    assert.match(helper, /nthWeekdayOfMonth/)
    assert.match(helper, /isPaused/)
    assert.match(helper, /calendarReminderRuleIssues/)
    const feed = codeOf('packages/shared/src/office-feed.ts')
    assert.match(feed, /'reminder'/)
    assert.match(feed, /parts\.reminder/)
    assert.match(feed, /reminder: \{/)
    const matrix = read('packages/shared/src/role-matrix.ts')
    assert.match(matrix, /\[COLLECTIONS\.calendarReminders\]/)
    const collections = read('packages/shared/src/collections.ts')
    assert.match(collections, /calendarReminders: 'calendar_reminders'/)
  })

  it('ships scoped reminder CRUD + occurrence exception routes', () => {
    const files = [
      'apps/web/server/api/calendar/reminders/index.get.ts',
      'apps/web/server/api/calendar/reminders/index.post.ts',
      'apps/web/server/api/calendar/reminders/[id].patch.ts',
      'apps/web/server/api/calendar/reminders/[id].delete.ts',
      'apps/web/server/api/calendar/reminders/[id]/exceptions.post.ts',
      'apps/web/server/api/calendar/reminders/[id]/exceptions/[exceptionId].delete.ts',
    ]
    for (const rel of files) {
      assert.ok(existsSync(path.join(root, rel)), rel)
      assert.match(codeOf(rel), /requireCan\(scope, 'calendar_reminders'/, rel)
    }
    const util = codeOf('apps/web/server/utils/calendar-reminders.ts')
    assert.match(util, /resolveReminderPlacement/)
    assert.match(util, /reminderAppliesToScope/)
    assert.match(util, /reminderScopeIndex/)
  })

  it('calendar feed projects reminder occurrences and daily cron sends them', () => {
    const feed = codeOf('apps/web/server/api/calendar/index.get.ts')
    assert.match(feed, /projectReminderOccurrences/)
    assert.match(feed, /reminderAppliesToScope/)
    assert.match(feed, /item_type: 'reminder'/)
    assert.match(feed, /reminder: reminderItems/)
    const cron = codeOf('apps/web/server/api/cron/daily-reminders.post.ts')
    assert.match(cron, /projectReminderOccurrences/)
    assert.match(cron, /kind: 'calendar'/)
    assert.match(cron, /itemKey: `calendar:\$\{String\(row\.id\)\}`/)
    const page = codeOf('apps/web/pages/calendar/index.vue')
    assert.match(page, /Add reminder/)
    assert.match(page, /Calendar reminders/)
    assert.match(page, /\/api\/calendar\/reminders/)
    assert.match(page, /Occurrence changes/)
    assert.match(page, /Save occurrence change/)
    assert.match(page, /Paused from/)
  })
})

describe('BSC and conference centre engagement stats + trend charts', () => {
  it('detail APIs return engagement stats and trend', () => {
    const bsc = codeOf('apps/web/server/api/bscs/[id].get.ts')
    assert.match(bsc, /buildBscEngagement/)
    assert.match(bsc, /engagement: CentreEngagement/)
    const conf = codeOf('apps/web/server/api/conference-centres/[id].get.ts')
    assert.match(conf, /buildConferenceCentreEngagement/)
    assert.match(conf, /engagement: CentreEngagement/)
    const util = codeOf('apps/web/server/utils/centre-engagement.ts')
    assert.match(util, /attendance_counts/)
    assert.match(util, /conf_conference/)
    assert.match(util, /blessingsTotal/)
    assert.match(util, /newcomersTotal/)
    assert.match(util, /trend: CentreTrendPoint\[\]/)
  })

  it('both centre pages show average attendance and a 3-column trend row', () => {
    for (const rel of [
      'apps/web/pages/bscs/[id].vue',
      'apps/web/pages/conference-centres/[id].vue',
    ]) {
      const page = codeOf(rel)
      assert.match(page, /Average attendance|Average conference attendance/, rel)
      assert.match(page, /No recorded attendance yet/, rel)
      assert.match(page, /Attendance, blessings &amp; newcomers trend/, rel)
      assert.match(page, /grid gap-4 lg:grid-cols-3/, rel)
      assert.match(page, /<TrendChart/, rel)
      assert.match(page, /attendanceTrend/, rel)
      assert.match(page, /blessingTrend/, rel)
      assert.match(page, /newcomerTrend/, rel)
    }
  })
})

describe('Sunday School student notes + temporary away (0242)', () => {
  it('ships migration 0242 columns, check, grants and rollback', () => {
    const migration = codeOf(
      'services/directus/schema/migrations/20261221_0242_sunday_school_student_care.sql',
    )
    assert.match(migration, /ADD COLUMN IF NOT EXISTS notes text/)
    assert.match(migration, /ADD COLUMN IF NOT EXISTS away_status text/)
    assert.match(migration, /ADD COLUMN IF NOT EXISTS away_note text/)
    assert.match(
      migration,
      /away_status IN \('in_school', 'travelling', 'sick', 'other'\)/,
    )
    assert.match(migration, /GRANT UPDATE \(notes, away_status, away_note\)/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0242_sunday_school_student_care.down.sql',
        ),
      ),
    )
    const schema = read('packages/shared/src/schemas/sunday-school.ts')
    assert.match(schema, /SUNDAY_SCHOOL_AWAY_STATUSES/)
    assert.match(schema, /sundaySchoolStudentCareSchema/)
    const dbTest = read('tests/db/183_sunday_school_student_care.sql')
    assert.match(dbTest, /unknown away status is rejected/)
  })

  it('class/register APIs carry care fields and exclude away students from absences', () => {
    const detail = codeOf('apps/web/server/api/sunday-school/[id].get.ts')
    assert.match(
      detail,
      /away_status: 'in_school' \| 'travelling' \| 'sick' \| 'other' \| null/,
    )
    assert.match(detail, /normalizeAwayStatus/)
    assert.match(detail, /awayIds/)
    assert.match(detail, /away_count: awayCount/)
    assert.match(detail, /absentCount/)
    const register = codeOf('apps/web/server/api/sunday-school/registers/[id].get.ts')
    assert.match(register, /away_status/)
    assert.match(register, /away_count: awayCount/)
    assert.match(register, /absent_count: absentCount/)
    const patch = codeOf('apps/web/server/api/sunday-school/[id]/student.patch.ts')
    assert.match(patch, /sundaySchoolStudentCareSchema/)
    assert.match(patch, /requireCan\(scope, 'sunday_school_classes', 'update'\)/)
    assert.match(patch, /sunday_school_enrolments/)
  })

  it('class page groups temporary-away students and register shows away badge', () => {
    const classPage = codeOf('apps/web/pages/sunday-school/[id].vue')
    assert.match(classPage, /Temporary away/)
    assert.match(classPage, /awayGroups/)
    assert.match(classPage, /Note \/ away/)
    assert.match(classPage, /openStudentCare/)
    assert.match(classPage, /saveStudentCare/)
    assert.match(classPage, /\/api\/sunday-school\/\$\{id\}\/student/)
    const registerPage = codeOf('apps/web/pages/sunday-school/registers/[id].vue')
    assert.match(registerPage, /Temporary away/)
    assert.match(registerPage, /awayGroups/)
    assert.match(registerPage, /away_count/)
  })
})
