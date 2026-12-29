/**
 * AFC-1476 Dec 2026 batch 14 contract:
 * - Leadership configuration (area overseer / zone leader / branch pastor and
 *   department leader) supports acting flags and is editable from profiles.
 * - Attendance/general branch reminders exclude youth officers; youth reports
 *   and the youth monthly reminder keep the youth-officer audience.
 * - Telegram Sunday School register shows the teacher/assistant for the Sunday.
 * - Portal Sunday School register refreshes its present ticks when server data
 *   refreshes (e.g. after saving the teacher).
 * - Meal session type supports breakfast/lunch/dinner per-person check-in.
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

describe('leadership configuration and acting flags', () => {
  const migration = read(
    'services/directus/schema/migrations/20261220_0236_leadership_acting_flags.sql',
  )
  const rollback = read(
    'services/directus/schema/migrations/rollback/20261220_0236_leadership_acting_flags.down.sql',
  )

  it('adds acting columns to areas, zones, branches and departments', () => {
    assert.match(migration, /areas ADD COLUMN IF NOT EXISTS overseer_acting/)
    assert.match(migration, /zones ADD COLUMN IF NOT EXISTS leader_acting/)
    assert.match(migration, /branches ADD COLUMN IF NOT EXISTS pastor_acting/)
    assert.match(migration, /departments ADD COLUMN IF NOT EXISTS leader_acting/)
    assert.match(
      migration,
      /GRANT SELECT \(pastor_acting\), INSERT \(pastor_acting\), UPDATE \(pastor_acting\)/,
    )
    assert.match(rollback, /DROP COLUMN IF EXISTS overseer_acting/)
    assert.match(rollback, /DROP COLUMN IF EXISTS leader_acting/)
    assert.match(rollback, /DROP COLUMN IF EXISTS pastor_acting/)
  })

  it('exposes leadership pointers in shared types and profile payload', () => {
    const types = read('packages/shared/src/types.ts')
    assert.match(types, /pastor_acting\?: boolean/)
    assert.match(types, /overseer_acting\?: boolean/)
    assert.match(types, /leader_acting\?: boolean/)
    const profile = read('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /leadership: \{/)
    assert.match(
      profile,
      /roleLabel: branchActing \? 'Acting Branch Pastor' : 'Branch Pastor'/,
    )
    assert.match(
      profile,
      /roleLabel: zoneActing \? 'Acting Zonal Pastor' : 'Zonal Pastor'/,
    )
    assert.match(
      profile,
      /roleLabel: areaActing \? 'Acting Area Overseer' : 'Area Overseer'/,
    )
  })

  it('adds scoped PATCH routes for area, zone and branch leadership', () => {
    const area = codeOf('apps/web/server/api/areas/[id].patch.ts')
    const zone = codeOf('apps/web/server/api/zones/[id].patch.ts')
    const branch = codeOf('apps/web/server/api/branches/[id].patch.ts')
    assert.match(area, /requireCan\(scope, 'areas', 'update'\)/)
    assert.match(area, /overseer_acting/)
    assert.match(zone, /requireCan\(scope, 'zones', 'update'\)/)
    assert.match(zone, /scopeZoneIds/)
    assert.match(zone, /leader_acting/)
    assert.match(branch, /requireCan\(scope, 'branches', 'update'\)/)
    assert.match(branch, /resolveBranch\(scope, id\)/)
    assert.match(branch, /pastor_acting/)
  })

  it('profile page offers an edit-leadership modal and acting badge', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /profile\.leadership\.roleLabel/)
    assert.match(view, /canEditLeadership/)
    assert.match(view, /api\.patch/)
    assert.match(view, /Acting in this office/)
    assert.match(view, /Leadership is stored on this/)
  })

  it('department leader supports an acting flag in API and UI', () => {
    const schema = read('packages/shared/src/schemas/department.ts')
    assert.match(schema, /leader_acting: z\.boolean\(\)\.optional\(\)/)
    const patch = codeOf('apps/web/server/api/departments/[id].patch.ts')
    assert.match(patch, /patch\.leader_acting/)
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /saveLeaderActing/)
    assert.match(page, /Acting in this office/)
  })
})

describe('branch reminder audience does not mix youth officers into attendance', () => {
  const notify = codeOf('apps/web/server/utils/telegram-notify.ts')

  it('includes youth officers only when includeYouthOfficers is requested', () => {
    assert.match(notify, /options: \{ includeYouthOfficers\?: boolean \} = \{\}/)
    assert.match(
      notify,
      /const includeYouthOfficers = options\.includeYouthOfficers === true/,
    )
    assert.match(notify, /if \(!includeYouthOfficers \|\| !officer\.person\) continue/)
    assert.match(notify, /officerPersonIds\.has\(String\(recipient\.personId\)\)/)
    assert.match(notify, /includeYouthOfficers: input\.includeYouthOfficers === true/)
  })

  it('keeps youth monthly report submissions/reminders in the youth audience', () => {
    for (const rel of [
      'apps/web/server/api/youth/monthly-reports.post.ts',
      'apps/web/server/api/public/youth-monthly-reports.post.ts',
      'apps/web/server/api/telegram/mini/youth-report.post.ts',
    ]) {
      assert.match(read(rel), /includeYouthOfficers: true/, rel)
    }
    const cron = read('apps/web/server/api/cron/daily-reminders.post.ts')
    assert.match(cron, /kind: 'youth_report'[\s\S]{0,260}includeYouthOfficers: true/)
    assert.match(
      cron,
      /reminder\.includeYouthOfficers \? \{ includeYouthOfficers: true \}/,
    )
  })

  it('attendance and quarterly notification call sites keep the leadership-only default', () => {
    for (const rel of [
      'apps/web/server/api/cron/daily-reminders.post.ts',
      'apps/web/server/api/attendance/sheets/index.put.ts',
      'apps/web/server/api/telegram/mini/attendance.post.ts',
      'apps/web/server/api/church-quarterly-reports.post.ts',
      'apps/web/server/api/public/church-quarterly-reports.post.ts',
    ]) {
      assert.doesNotMatch(
        read(rel),
        /notifyBranchSubmission\(\{[\s\S]{0,500}includeYouthOfficers: true/,
        rel,
      )
    }
  })

  it('labels acting leadership in contacts', () => {
    assert.match(notify, /Acting branch pastor/)
    assert.match(notify, /Acting zone leader/)
    assert.match(notify, /pastor_acting\?: boolean \| null/)
    assert.match(notify, /leader_acting\?: boolean \| null/)
  })
})

describe('Sunday School Telegram teacher and portal tick refresh', () => {
  it('mini endpoint returns the teacher and assistant for the selected Sunday', () => {
    const src = codeOf('apps/web/server/api/telegram/mini/sunday-school.get.ts')
    assert.match(src, /teacher_person,teacher_assistant_person/)
    assert.match(src, /teacher_name: teacherName/)
    assert.match(src, /assistant_name: assistantName/)
    assert.match(src, /staffPersonIds/)
  })

  it('Telegram Sunday School form shows the teacher and assistant', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /teacher_name: string \| null/)
    assert.match(page, /assistant_name: string \| null/)
    assert.match(page, /Teacher for this Sunday:/)
    assert.match(page, /ssSelectedClass\.teacher_name \|\| 'Not mapped yet'/)
  })

  it('portal register always re-syncs present ticks when detail refreshes', () => {
    const page = codeOf('apps/web/pages/sunday-school/registers/[id].vue')
    assert.match(page, /watch\(\s*detail,/)
    assert.match(page, /presentMap\.value = map/)
    assert.match(page, /\{ immediate: true \}/)
    assert.doesNotMatch(page, /presentSeeded/)
  })
})

describe('meal sessions for breakfast, lunch and dinner', () => {
  const migration = read(
    'services/directus/schema/migrations/20261220_0237_meal_session_type.sql',
  )
  const rollback = read(
    'services/directus/schema/migrations/rollback/20261220_0237_meal_session_type.down.sql',
  )

  it('widens the session_type check to meal and keeps a safe rollback', () => {
    assert.match(migration, /attendance_sessions_session_type_check/)
    assert.match(migration, /'meal'/)
    assert.match(rollback, /refusing to remove the meal session type/)
    assert.match(rollback, /ATTENDANCE_SESSIONS|attendance_sessions/)
  })

  it('shared types, schedule APIs and UI offer the meal type', () => {
    assert.match(read('packages/shared/src/types.ts'), /\| 'meal'/)
    assert.match(read('packages/shared/src/schemas/operations.ts'), /'meal'/)
    assert.match(
      read('apps/web/server/api/organiser/events/[id]/sessions.post.ts'),
      /'meal'/,
    )
    const schedule = codeOf('apps/web/components/ScheduleBuilder.vue')
    assert.match(schedule, /'meal'/)
    assert.match(schedule, /Meal \(breakfast \/ lunch \/ dinner\)/)
    assert.match(schedule, /\/attendance\/\$\{session\.id\}/)
    assert.match(read('apps/web/pages/attendance/index.vue'), /value: 'meal'/)
  })
})

describe('attendance reminder link uses the production portal domain', () => {
  it('points attendance codes at office.afcokearo.org', () => {
    const script = read('scripts/ops/afc-attendance-reminder.py')
    assert.match(script, /BASE_URL = "https:\/\/office\.afcokearo\.org"/)
  })
})
