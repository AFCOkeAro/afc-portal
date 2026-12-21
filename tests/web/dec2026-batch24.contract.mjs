/**
 * AFC-1476 Dec 2026 batch 24 contract:
 * - Telegram Sunday School class creation is reachable for class admins /
 *   pastors; day/month/year date selects; Sunday defaults (except Bible Study
 *   and Special Programs); special programme title; branch Prayer Room times;
 *   central Sunday School Adult/Children recording; Elementary newcomers;
 *   Bible Study location.
 * - Profile menu has My church profile + My personal profile.
 * - Badge print agent is downloadable as a single file (private repo docs).
 * - Event/session check-in windows: open N minutes before event, session
 *   check-in closes after start, ended sessions hide except requires_checkout.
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
    .replace(/\/\/.*\n?/g, '')

describe('Telegram Sunday School class creation + day/month/year date fields', () => {
  it('shows the Sunday School tile for class creation/enrolment roles and syncs branches', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /access\.canCreateSundaySchoolClass/)
    assert.match(sections, /access\.canEnrolSundaySchool/)
    assert.doesNotMatch(sections, /section\.key === 'worship'/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /v-if="data\.permissions\.canSubmitSundaySchool"/)
    assert.match(app, /watch\(ssBranch/)
    assert.match(app, /ssNewClass\.branch = branch/)
  })

  it('uses a reusable day/month/year select and removes native date/month inputs from Telegram', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/components/TelegramDateSelect.vue')))
    const field = codeOf('apps/web/components/TelegramDateSelect.vue')
    assert.match(field, /mode\?: 'date' \| 'month'/)
    assert.match(field, /aria-label="`\$\{ariaLabel\} day`"/)
    assert.match(field, /aria-label="`\$\{ariaLabel\} month`"/)
    assert.match(field, /aria-label="`\$\{ariaLabel\} year`"/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.doesNotMatch(app, /type="date"/)
    assert.doesNotMatch(app, /type="month"/)
    assert.match(app, /<TelegramDateSelect/)
    assert.match(app, /attendanceForm\.service_date/)
    assert.match(app, /ssDate/)
    assert.match(app, /youthForm\.report_month/)
    assert.match(app, /newcomerForm\.visit_date/)
    assert.match(app, /followUpForm\.next_follow_up_at/)
  })

  it('defaults Sunday services to a Sunday; Bible Study/Special differ and server enforces', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /function defaultServiceDate/)
    assert.match(app, /lastWednesdayKey\(\)/)
    assert.match(app, /lagosTodayKey\(\)/)
    assert.match(app, /return lastSundayKey\(\)/)
    assert.match(app, /attendanceForm\.service_date = defaultServiceDate\(key\)/)
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /isSundayDateKey\(form\.service_date\)/)
    assert.match(route, /code: 'not_a_sunday'/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /isSundayDateKey\(form\.service_date\)/)
    assert.match(put, /code: 'not_a_sunday'/)
    const shared = codeOf('packages/shared/src/date-format.ts')
    assert.match(shared, /export function lastSundayKey/)
    assert.match(shared, /export function lastWednesdayKey/)
    assert.match(shared, /export function lagosTodayKey/)
  })
})

describe('Telegram special programme title + Elementary newcomers + Bible Study location', () => {
  it('requires and saves a special programme name/title', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /Programme name \/ title/)
    assert.match(app, /attendanceForm\.special_title/)
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /special_title: z\.string\(\)/)
    assert.match(route, /code: 'special_title_required'/)
    assert.match(route, /Special Program — \$\{specialTitle\}/)
  })

  it('captures newcomer bios for the Elementary service like Devotional', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(
      app,
      /attendanceForm\.service_key === 'elementary'[\s\S]{0,300}Newcomers/,
    )
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(
      route,
      /const supportsNewcomers = devotional \|\| form\.service_key === 'elementary'/,
    )
    assert.match(
      route,
      /if \(supportsNewcomers\) \{\s*\n\s*await upsertCount\('newcomers'/,
    )
    const list = codeOf('apps/web/server/api/attendance/index.get.ts')
    assert.match(list, /sessionTypeValue === 'elementary'/)
    assert.match(list, /serviceKeyValue === 'elementary'/)
  })

  it('lets Telegram Bible Study attendance choose its Bible Study location', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /Bible Study location/)
    assert.match(app, /attendanceForm\.centre_id/)
    const options = codeOf('apps/web/server/api/telegram/mini/attendance/options.get.ts')
    assert.match(options, /bibleStudyCentres/)
    assert.match(options, /bible_study_centres/)
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /centre_id: z\.string\(\)\.uuid\(\)\.nullable\(\)\.optional\(\)/)
    assert.match(route, /code: 'bsc_not_in_branch'/)
    assert.match(route, /sessionFilter\.bsc = bibleCentreId/)
    assert.match(
      route,
      /bsc: form\.service_key === 'bible_study' \? bibleCentreId : null/,
    )
    assert.match(route, /Bible Study — \$\{bibleCentreLabel \?\? 'Church'\}/)
  })
})

describe('Branch-specific Prayer Room times + central Sunday School class', () => {
  it('adds branch prayer time columns, grants and edit surface', () => {
    const migration = read(
      'services/directus/schema/migrations/20261221_0248_branch_prayer_room_times.sql',
    )
    assert.match(
      migration,
      /ADD COLUMN IF NOT EXISTS prayer_room_time_1 text NOT NULL DEFAULT '7:30 AM'/,
    )
    assert.match(migration, /prayer_room_time_2 text NOT NULL DEFAULT '8:30 AM'/)
    assert.match(migration, /GRANT SELECT \(prayer_room_time_1\)/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0248_branch_prayer_room_times.down.sql',
        ),
      ),
    )
    const schema = codeOf('packages/shared/src/schemas/leadership.ts')
    assert.match(schema, /prayer_room_time_1: z\.string/)
    assert.match(schema, /prayer_room_time_2: z\.string/)
    const patch = codeOf('apps/web/server/api/branches/[id].patch.ts')
    assert.match(patch, /form\.prayer_room_time_1/)
    assert.match(patch, /form\.prayer_room_time_2/)
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /prayerRoomTime1/)
    assert.match(profile, /prayerRoomTime2/)
    const edit = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(edit, /branchEditPrayerTime1/)
    assert.match(edit, /Prayer Room first time/)
  })

  it('uses branch Prayer Room times on weekly sheets and Telegram', () => {
    const shared = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(shared, /export function prayerRoomRowDefs/)
    assert.match(shared, /export function resolvePrayerRoomTimes/)
    const weekly = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /branchPrayerTimes/)
    assert.match(weekly, /prayerRoomRowDefs\(/)
    const get = codeOf('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(get, /prayerRoomTimes = resolvePrayerRoomTimes/)
    assert.match(
      get,
      /prayer_0730'\) \{\s*\n\s*return `Prayer Room — \$\{prayerRoomTimes\[0\]\}`/,
    )
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /prayerRoomRowDefs\(prayerRoomTimes\[0\], prayerRoomTimes\[1\]\)/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /attendancePrayerTimes/)
    assert.match(
      app,
      /Prayer Room: Male\/Female at \$\{attendancePrayerTimes\.value\[0\]\}/,
    )
    const options = codeOf('apps/web/server/api/telegram/mini/attendance/options.get.ts')
    assert.match(options, /prayerRoomTimes: resolvePrayerRoomTimes/)
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /prayerRoomRowDefs\(prayerTimes\[0\], prayerTimes\[1\]\)/)
    const miniAccess = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(miniAccess, /prayerRoomTimes: resolvePrayerRoomTimes/)
  })

  it('offers a central/combined Sunday School mode with Adults and Children male/female', () => {
    const schema = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /central_class: z\.boolean\(\)\.optional\(\)/)
    const weekly = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /setCentralSundaySchool/)
    assert.match(weekly, /Central class \(Adults &amp; Children\)/)
    assert.match(weekly, /central_class: s\.service_key === 'sunday_school'/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /ss_central_row_required/)
    assert.match(put, /ss\.central_class === true/)
    const weeklySummary = codeOf('apps/web/server/utils/attendance-weekly.ts')
    assert.match(weeklySummary, /const adultRows = byCategory\('adults'\)/)
    assert.match(weeklySummary, /const childrenRows = byCategory\('children'\)/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /Central \/ combined class/)
    assert.match(app, /attendanceForm\.central_class/)
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /central_class: z\.boolean\(\)\.optional\(\)/)
  })
})

describe('Profile menu: My church profile + My personal profile', () => {
  it('adds both menu entries, settings buttons, resolver and person fallback', () => {
    const layout = codeOf('apps/web/layouts/default.vue')
    assert.match(layout, /My church profile/)
    assert.match(layout, /\/my\/church-profile/)
    assert.match(layout, /My personal profile/)
    assert.match(layout, /\/member\/profile/)
    const settings = codeOf('apps/web/pages/settings.vue')
    assert.match(settings, /My church profile/)
    assert.match(settings, /My personal profile/)
    assert.ok(existsSync(path.join(root, 'apps/web/server/api/me/church-profile.get.ts')))
    assert.ok(existsSync(path.join(root, 'apps/web/pages/my/church-profile.vue')))
    const endpoint = codeOf('apps/web/server/api/me/church-profile.get.ts')
    assert.match(endpoint, /if \(scope\.isArea\)/)
    assert.match(endpoint, /if \(scope\.areaId\)/)
    assert.match(endpoint, /scope\.zoneIds\.length > 0/)
    assert.match(endpoint, /scope\.branchIds\.length > 0/)
    const scope = codeOf('apps/web/server/utils/person-scope.ts')
    assert.match(scope, /\/items\/people\/\$\{personId\}/)
    assert.match(scope, /people_departments/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /label: 'My church profile'/)
  })
})

describe('Badge print agent single-file download + private repo setup', () => {
  it('serves the single-file agent without a session gate', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/server/api/print-agent.mjs.get.ts')))
    const endpoint = codeOf('apps/web/server/api/print-agent.mjs.get.ts')
    assert.doesNotMatch(endpoint, /getPortalScope|requireSession|requireCan/)
    assert.match(endpoint, /scripts\/print-agent\.mjs/)
    assert.match(endpoint, /Content-Disposition/)
    assert.match(endpoint, /filename="print-agent\.mjs"/)
    assert.match(endpoint, /X-Print-Agent-Sha256/)
    const dockerfile = read('apps/web/Dockerfile')
    assert.match(
      dockerfile,
      /COPY scripts\/print-agent\.mjs \.\/scripts\/print-agent\.mjs/,
    )
  })

  it('print queue and docs tell badge desks to download just the file, with private repo options', () => {
    const page = codeOf('apps/web/pages/events/[id]/print-queue.vue')
    assert.match(page, /\/api\/print-agent\.mjs/)
    assert.match(page, /Download print agent/)
    assert.match(page, /curl -fsSL .*\/api\/print-agent\.mjs -o print-agent\.mjs/)
    assert.match(page, /Invoke-WebRequest/)
    assert.doesNotMatch(page, /git clone/)
    assert.doesNotMatch(page, /node scripts\/print-agent\.mjs/)
    const docs = read('docs/xp-450b-badge-printer-setup.md')
    assert.match(docs, /api\/print-agent\.mjs/)
    assert.match(docs, /Private repository note/)
    assert.match(docs, /Deploy keys/)
    assert.match(docs, /Sparse\/minimal checkout/)
    assert.match(docs, /scripts\/print-agent\.mjs/)
    const ops = read('docs/kiosk-badge-ops.md')
    assert.match(ops, /api\/print-agent\.mjs/)
  })
})

describe('Event/session check-in windows', () => {
  it('adds configurable window columns with constraints and rollback', () => {
    const migration = read(
      'services/directus/schema/migrations/20261221_0247_event_checkin_windows.sql',
    )
    assert.match(migration, /checkin_opens_minutes_before integer/)
    assert.match(
      migration,
      /session_checkin_cutoff_minutes_after_start integer NOT NULL DEFAULT 30/,
    )
    assert.match(
      migration,
      /session_list_hide_minutes_after_end integer NOT NULL DEFAULT 30/,
    )
    assert.match(migration, /events_checkin_opens_minutes_before_check/)
    assert.match(migration, /GRANT SELECT \(/)
    assert.match(migration, /UPDATE \(/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0247_event_checkin_windows.down.sql',
        ),
      ),
    )
    const schema = codeOf('packages/shared/src/schemas/event.ts')
    assert.match(schema, /checkin_opens_minutes_before/)
    assert.match(schema, /session_checkin_cutoff_minutes_after_start/)
    assert.match(schema, /session_list_hide_minutes_after_end/)
    const form = codeOf('apps/web/components/EventFormModal.vue')
    assert.match(form, /Check-in windows/)
    assert.match(form, /Open check-in \(minutes before start\)/)
    assert.match(form, /Session check-in closes after start \(minutes\)/)
    assert.match(form, /Hide sessions after end \(minutes\)/)
    const get = codeOf('apps/web/server/api/events/[id].get.ts')
    assert.match(get, /checkin_opens_minutes_before/)
  })

  it('provides shared Lagos window helpers for event, session and list rules', () => {
    assert.ok(existsSync(path.join(root, 'packages/shared/src/event-checkin-window.ts')))
    const helper = codeOf('packages/shared/src/event-checkin-window.ts')
    assert.match(helper, /export function eventCheckInOpensAt/)
    assert.match(helper, /export function eventCheckInGate/)
    assert.match(helper, /export function sessionCheckInGate/)
    assert.match(helper, /export function shouldListSession/)
    assert.match(helper, /code: 'checkin_not_open_yet'/)
    assert.match(helper, /code: 'session_checkin_closed'/)
    assert.match(helper, /if \(session\.requires_checkout === true\) return true/)
    assert.match(
      helper,
      /if \(session\.requires_checkout === true\) return \{ allowed: true \}/,
    )
    assert.match(helper, /\+01:00/)
    const index = read('packages/shared/src/index.ts')
    assert.match(index, /event-checkin-window/)
  })

  it('enforces the event and session windows on staff/kiosk and Telegram check-in', () => {
    const checkin = codeOf('apps/web/server/api/events/[id]/check-in.post.ts')
    assert.match(checkin, /loadEventCheckinWindow/)
    assert.match(checkin, /eventCheckInGate/)
    assert.match(checkin, /sessionCheckInGate/)
    assert.match(checkin, /checkin_not_open_yet/)
    assert.match(checkin, /session_checkin_closed/)
    const scannerPost = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(scannerPost, /eventCheckInGate/)
    assert.match(scannerPost, /sessionCheckInGate/)
    assert.match(scannerPost, /checkin_not_open_yet/)
    assert.match(scannerPost, /session_checkin_closed/)
    assert.match(scannerPost, /session_date,start_time,end_time,requires_checkout/)
  })

  it('hides expired sessions from check-in pickers while keeping return-logging sessions', () => {
    const kioskSessions = codeOf('apps/web/server/api/events/[id]/kiosk-sessions.get.ts')
    assert.match(kioskSessions, /shouldListSession/)
    assert.match(kioskSessions, /requires_checkout/)
    assert.match(kioskSessions, /session_list_hide_minutes_after_end/)
    const scannerGet = codeOf('apps/web/server/api/telegram/mini/badge-scanner.get.ts')
    assert.match(scannerGet, /shouldListSession/)
    assert.match(scannerGet, /loadEventCheckinWindow/)
    const sessions = codeOf('apps/web/server/api/events/[id]/sessions.get.ts')
    assert.match(sessions, /start_time,end_time/)
    assert.match(sessions, /requires_checkout/)
    const eventPage = codeOf('apps/web/pages/events/[id].vue')
    assert.match(eventPage, /visibleCheckinSessions/)
    assert.match(eventPage, /shouldListSession/)
    const kiosk = codeOf('apps/web/pages/events/[id]/kiosk.vue')
    assert.match(kiosk, /shouldListSession/)
    assert.match(kiosk, /requires_checkout/)
    assert.match(kiosk, /checkin_not_open_yet/)
    assert.match(kiosk, /session_checkin_closed/)
    const outbox = codeOf('apps/web/composables/useKioskOutbox.ts')
    assert.match(outbox, /'checkin_not_open_yet'/)
    assert.match(outbox, /'session_checkin_closed'/)
    const publicFeed = codeOf('apps/web/server/api/public/events/[id].get.ts')
    assert.match(publicFeed, /requires_checkout/)
    assert.match(publicFeed, /checkin_window/)
  })
})
