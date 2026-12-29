/**
 * AFC-1476 Dec 2026 batch 23 contract:
 * - Manual conference attendance stays on the weekly sheet as a crosscheck
 *   with the markers register; conference-centre Conference attendance rows
 *   are Teachers + AVS members, male/female, with auto totals.
 * - New Sunday School class age policy: only Elementary has an editable age
 *   range (max 13); Junior/Senior have fixed bands. Telegram branch pastors
 *   can enrol eligible students.
 * - Area/zone profiles group rows by zone/branch with collapsible subtotals
 *   for all per-branch tables, including a Bible Study Centres list; Telegram
 *   profile shows conference-centre and Bible Study details.
 * - Conference centre profile lists its branches as tree rows with teachers,
 *   ministers, pastors, weekly average roster check-ins and manual usher
 *   attendance, plus manual Teachers/AVS male/female crosscheck.
 * - Branch ministry departments are generated per branch under area units
 *   with branch members only (no leaders).
 * - Youth Access / youth-leader custom roles get full field visibility and
 *   the missing Directus grants for POCs, officers, trackers and profiles.
 * - Calendar events are date-filtered server-side with Lagos date handling
 *   so newly created events are not lost to the 200-row fetch cap/timezone.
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

describe('Weekly manual conference attendance + Teachers/AVS rows', () => {
  it('keeps the manual conference checkbox alongside the register status', () => {
    const page = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(page, /teachersConferenceManualSubmitted/)
    assert.match(page, /v-model="teachersConferenceManualSubmitted"/)
    assert.match(page, /Teacher’s Conference — official markers register/)
    assert.match(page, /Manual conference attendance submitted \(crosscheck\)/)
    assert.match(
      page,
      /teachers_conference_submitted:\s*selectedIsConferenceBranch\.value/,
    )
    assert.match(page, /conferenceCrosscheck/)
    assert.match(page, /Manual usher: Teachers M\/F/)
    assert.match(page, /Roster present: Teachers M\/F/)
    const get = codeOf('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(get, /teachers_conference_manual_submitted:/)
    const put = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(
      put,
      /manualTeachersConferenceSubmitted = form\.teachers_conference_submitted/,
    )
    assert.match(
      put,
      /sheetBody\.teachers_conference_submitted = manualTeachersConferenceSubmitted/,
    )
  })

  it('defines male/female Teachers and AVS conference rows', () => {
    const schema = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /conf_avs: \[\{ category: 'avs', label: 'AVS members' \}\]/)
    assert.match(
      schema,
      /conf_conference: \[\s*\{ category: 'teachers', label: 'Teachers' \},\s*\{ category: 'avs', label: 'AVS members' \},\s*\]/,
    )
    const page = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(page, /ATTENDANCE_SERVICE_ROW_DEFS\[key\]/)
    const get = codeOf('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(get, /avs: 'AVS members'/)
    const print = codeOf('apps/web/pages/attendance/weekly/print.vue')
    assert.match(print, /teachers_conference_manual_submitted/)
  })
})

describe('Sunday School class age policy + Telegram enrolment', () => {
  it('caps Elementary at 13 and fixes Junior/Senior bands', () => {
    const schema = codeOf('packages/shared/src/schemas/sunday-school.ts')
    assert.match(schema, /ELEMENTARY_MAX_AGE = 13/)
    assert.match(schema, /junior: \{ age_min: 13, age_max: 17 \}/)
    assert.match(schema, /senior: \{ age_min: 18, age_max: null \}/)
    assert.match(schema, /sundaySchoolAgeBandIssue/)
    assert.match(schema, /resolveSundaySchoolAgeBand\(value\)/)
    const web = codeOf('apps/web/pages/sunday-school/index.vue')
    assert.match(web, /classForm\.level === 'elementary'/)
    assert.match(web, /:max="ELEMENTARY_MAX_AGE"/)
    const edit = codeOf('apps/web/pages/sunday-school/[id].vue')
    assert.match(edit, /editForm\.level === 'elementary'/)
    assert.match(edit, /applyEditLevel/)
    const telegram = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(telegram, /ssNewClass\.level === 'elementary'/)
    assert.match(telegram, /Age to \(max 13\)/)
    assert.match(telegram, /Junior classes are fixed at ages 13–17/)
  })

  it('lets branch pastors enrol students in Telegram with the shared eligibility rules', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /canEnrolSundaySchool/)
    assert.match(access, /positionalPastorFallback \|\|/)
    const mini = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /canEnrolSundaySchool: miniAccess\?\.canEnrolSundaySchool/)
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/telegram/mini/sunday-school/pool.get.ts'),
      ),
    )
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/telegram/mini/sunday-school/enrol.post.ts'),
      ),
    )
    const pool = codeOf('apps/web/server/api/telegram/mini/sunday-school/pool.get.ts')
    assert.match(pool, /access\.canEnrolSundaySchool/)
    assert.match(pool, /resolveSundaySchoolAgeBand/)
    assert.match(pool, /ageFromDob/)
    const enrol = codeOf('apps/web/server/api/telegram/mini/sunday-school/enrol.post.ts')
    assert.match(enrol, /assertEnrolmentEligible/)
    assert.match(enrol, /already_enrolled/)
    assert.match(enrol, /sunday_school_enrolments/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /loadEnrolPool/)
    assert.match(app, /enrolTelegramStudent/)
    assert.match(app, /\/api\/telegram\/mini\/sunday-school\/enrol/)
    assert.match(app, /\/api\/telegram\/mini\/sunday-school\/pool/)
    assert.match(app, /Enrol students/)
  })
})

describe('Area/zone profile grouping + Telegram centre/BSC details', () => {
  it('adds zone/branch metadata and a Bible Study Centres list to the profile payload', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /zoneMetaForBranch/)
    assert.match(profile, /export interface ProfileBibleStudyCentre/)
    assert.match(profile, /bibleStudyCentres: ProfileBibleStudyCentre\[\]/)
    assert.match(profile, /branchId: string \| null/)
    assert.match(profile, /zoneName: string \| null/)
    assert.match(profile, /parent_branch: \{ _in: branchIds \}/)
  })

  it('groups and collapses profile tables with subtotals', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /groupProfileRows/)
    assert.match(view, /collapsedGroups/)
    assert.match(view, /toggleGroup/)
    assert.match(view, /isGroupCollapsed/)
    assert.match(view, /sumGroupField/)
    assert.match(view, /sumGroupQuarter/)
    assert.match(view, /Subtotal — \{\{ group\.label \}\}/)
    assert.match(view, /const branchGroups/)
    assert.match(view, /const avsGroups/)
    assert.match(view, /const outreachGroups/)
    assert.match(view, /const workerGroups/)
    assert.match(view, /const blessingGroups/)
    assert.match(view, /const eventGroups/)
    assert.match(view, /const financeGroups/)
    assert.match(view, /const centreGroups/)
    assert.match(view, /const bscGroups/)
    assert.match(view, /Bible Study Centres/)
  })

  it('shows conference centre and Bible Study details in Telegram profile', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /conferenceCentres\?: Array/)
    assert.match(app, /bibleStudyCentres\?: Array/)
    assert.match(app, /Conference centres/)
    assert.match(app, /Bible Study Centres/)
    assert.match(app, /centre\.mainLocation/)
    assert.match(app, /bsc\.branch/)
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /canViewBscs/)
    assert.match(access, /canViewConferenceCentres/)
  })
})

describe('Conference centre branch tree stats', () => {
  it('computes per-branch teacher/minister/pastor counts, roster average and manual attendance', () => {
    const util = codeOf('apps/web/server/utils/centre-engagement.ts')
    assert.match(util, /export async function buildConferenceCentreBranchStats/)
    assert.match(util, /conference_roster_marks/)
    assert.match(util, /rosterPresentTotal/)
    assert.match(util, /rosterAvgWeekly/)
    assert.match(util, /manualAttendanceAvg/)
    assert.match(util, /manualTeachersMale/)
    assert.match(util, /manualAvsFemale/)
    assert.match(util, /\^teacher/)
    assert.match(util, /\^minister/)
    assert.match(util, /\^pastor/)
    const detail = codeOf('apps/web/server/api/conference-centres/[id].get.ts')
    assert.match(detail, /buildConferenceCentreBranchStats/)
    assert.match(detail, /branch_stats: branchStats/)
    const page = codeOf('apps/web/pages/conference-centres/[id].vue')
    assert.match(page, /Branches tree/)
    assert.match(page, /Weekly avg roster check-in/)
    assert.match(page, /Manual attendance by usher/)
    assert.match(page, /statForBranch/)
    assert.match(page, /centreBranchTotals/)
  })
})

describe('Automated branch ministry department tree', () => {
  it('ships an idempotent migration creating branch children/members without leaders', () => {
    const migrationRel =
      'services/directus/schema/migrations/20261221_0245_branch_ministry_departments.sql'
    assert.ok(existsSync(path.join(root, migrationRel)))
    const migration = codeOf(migrationRel)
    assert.match(migration, /parent_department/)
    assert.match(migration, /USHERS/)
    assert.match(migration, /TEACHERS/)
    assert.match(migration, /AVS/)
    assert.match(migration, /MINISTERS/)
    assert.match(migration, /CHORISTERS/)
    assert.match(migration, /PASTORS/)
    assert.match(migration, /ALTAR_WORKERS/)
    assert.match(migration, /role.*'member'/s)
    assert.match(migration, /ON CONFLICT \(people, departments\)/)
    assert.match(migration, /leader_person,\s*description,\s*status/)
    assert.match(migration, /NULL,\s*'Branch ministry unit/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0245_branch_ministry_departments.down.sql',
        ),
      ),
    )
    const seed = codeOf('apps/web/server/api/departments/seed-ministries.post.ts')
    assert.match(seed, /parent_department: departmentId/)
    assert.match(seed, /Branch ministry unit/)
    assert.match(seed, /role: 'member'/)
  })
})

describe('Youth leader custom-role access + calendar event visibility', () => {
  it('unhides youth PII/scores and adds the missing Directus grants', () => {
    const matrix = codeOf('packages/shared/src/role-matrix.ts')
    assert.match(matrix, /youthLeader\?: boolean/)
    assert.match(matrix, /restrictionAllowsRole/)
    assert.match(matrix, /\/youth\/i/)
    assert.match(matrix, /youthLeader: true/)
    assert.match(matrix, /hiddenFieldsForRole\(role: string\)/)
    const migrationRel =
      'services/directus/schema/migrations/20261221_0246_youth_access_policy_completion.sql'
    assert.ok(existsSync(path.join(root, migrationRel)))
    const migration = codeOf(migrationRel)
    assert.match(migration, /Youth Access/)
    assert.match(migration, /mm_youth_read_write/)
    assert.match(migration, /person_previous_branches/)
    assert.match(migration, /person_milestones/)
    assert.match(migration, /nysc_status_transitions/)
    assert.match(migration, /youth_pocs/)
    assert.match(migration, /youth_officers/)
    assert.match(migration, /'delete'/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0246_youth_access_policy_completion.down.sql',
        ),
      ),
    )
  })

  it('filters calendar events in the query with Lagos dates and clears hidden types', () => {
    const route = codeOf('apps/web/server/api/calendar/index.get.ts')
    assert.match(route, /lagosDateKey/)
    assert.match(route, /lagosDayStartUtc/)
    assert.match(route, /lagosDayEndUtc/)
    assert.match(route, /eventConditions/)
    assert.match(route, /end_at: \{ _gte: lagosDayStartUtc/)
    assert.match(route, /limit: 1000/)
    assert.doesNotMatch(route, /rawStart\.slice\(0, 10\)/)
    const publicRoute = codeOf('apps/web/server/api/calendar/public.get.ts')
    assert.match(publicRoute, /lagosDateKey/)
    assert.match(publicRoute, /lagosDayEndUtc/)
    const page = codeOf('apps/web/pages/calendar/index.vue')
    assert.match(page, /clearHiddenTypes/)
    assert.match(page, /Show all types/)
    assert.match(page, /New programme/)
  })
})
