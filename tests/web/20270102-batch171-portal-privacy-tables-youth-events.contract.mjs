/**
 * Batch 171 contract:
 * - single-location events are excluded from branch completeness trackers
 * - birthday ages are limited to pastors and heads of department; others see
 *   name + weekday only
 * - Telegram checkboxes are square and WebView freeze points are hardened
 * - branch youth leaders can add extra youth officials in one branch role
 * - officer/follow-up/missing-report notifications cover the requested cases
 * - legacy tables join the standard through the shared v-table-standard directive
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 171 — single-location events', () => {
  it('ships migration 0318 with guarded rollback and event schema fields', () => {
    const up = read(
      'services/directus/schema/migrations/20270102_0318_event_single_location.sql',
    )
    assert.match(up, /ADD COLUMN IF NOT EXISTS single_location boolean/)
    assert.match(
      up,
      /GRANT SELECT \(single_location\), INSERT \(single_location\), UPDATE \(single_location\)/,
    )
    assert.match(up, /directus_fields/)
    const down = read(
      'services/directus/schema/migrations/rollback/20270102_0318_event_single_location.down.sql',
    )
    assert.match(down, /DROP COLUMN IF EXISTS single_location/)
    const schema = read('packages/shared/src/schemas/event.ts')
    assert.match(schema, /single_location: z\.boolean\(\)\.default\(false\)/)
    assert.match(schema, /single_location: form\.single_location === true/)
    const types = read('packages/shared/src/types.ts')
    assert.match(types, /single_location\?: boolean/)
  })

  it('exposes the switch on the event form and hides other-branch missing checks', () => {
    const form = read('apps/web/components/EventFormModal.vue')
    assert.match(form, /single_location: false/)
    assert.match(form, /single_location: row\.single_location === true/)
    assert.match(form, /Single-location event/)
    const page = read('apps/web/pages/events/[id].vue')
    assert.match(
      page,
      /const isSingleLocationEvent = computed\(\(\) => event\.value\?\.single_location === true\)/,
    )
    assert.match(page, /if \(isSingleLocationEvent\.value\) return \[\]/)
    assert.match(page, /branches are not tracked as incomplete/)
    assert.match(page, /branch-by-branch completeness is not tracked/)
    assert.match(page, /const unitReportLevels = computed/)
    assert.match(
      page,
      /single_location.*branch|isSingleLocationEvent.*\? \[area, zone, department\]/s,
    )
  })

  it('returns single_location on event list and detail reads', () => {
    for (const rel of [
      'apps/web/server/api/events/index.get.ts',
      'apps/web/server/api/events/[id].get.ts',
    ]) {
      assert.match(read(rel), /'single_location'/, rel)
    }
  })
})

describe('batch 171 — birthday age privacy', () => {
  it('limits age visibility to pastors and department heads server-side', () => {
    const util = read('apps/web/server/utils/people-celebrations.ts')
    assert.match(util, /export function canSeeBirthdayAge\(scope: PortalScope\): boolean/)
    assert.match(
      util,
      /\["branch_pastor", "zone_pastor", "area_overseer"\]|'branch_pastor', 'zone_pastor', 'area_overseer'/,
    )
    assert.match(util, /scope\.roles\.includes\('department_leader'\)/)
    assert.match(util, /positional\.departmentHead/)
    assert.match(util, /if \(!showBirthdayAge\)/)
    assert.match(util, /item\.turning_age = null/)
    const dept = read('apps/web/server/api/departments/[id]/celebrations.get.ts')
    assert.match(dept, /canSeeBirthdayAge\(scope\)/)
    assert.match(dept, /birthday\.turning_age = null/)
    const dashboard = read('apps/web/server/api/dashboard.get.ts')
    assert.match(dashboard, /canSeeBirthdayAge\(scope\)/)
    assert.match(dashboard, /item\.label === 'birthday'/)
    const position = read('apps/web/server/utils/position-modules.ts')
    assert.match(position, /departmentHead: boolean/)
  })

  it('shows name and weekday only on every birthday list surface', () => {
    const helper = read('apps/web/utils/birthday-display.ts')
    assert.match(helper, /export function formatWeekdayLong/)
    assert.match(helper, /export function isBirthdayItem/)
    for (const rel of [
      'apps/web/pages/notifications.vue',
      'apps/web/components/NotificationBell.vue',
      'apps/web/pages/dashboard.vue',
      'apps/web/pages/departments/[id].vue',
      'apps/web/pages/celebrations/index.vue',
    ]) {
      const text = read(rel)
      assert.match(text, /weekday/i, rel)
    }
    const celebrations = read('apps/web/pages/celebrations/index.vue')
    assert.match(celebrations, /showAutoTurningColumn/)
    assert.match(celebrations, /Ages are shown only to pastors and heads of department/)
  })
})

describe('batch 171 — Telegram checkboxes and freeze hardening', () => {
  it('forces square checkboxes and avoids compositor-heavy effects', () => {
    const css = read('apps/web/assets/css/main.css')
    assert.match(css, /\.afc-telegram-shell input\[type='checkbox'\]/)
    assert.match(css, /appearance: none/)
    assert.match(css, /aspect-ratio: 1 \/ 1/)
    assert.match(css, /border-radius: 0/)
    const page = read('apps/web/pages/telegram/app.vue')
    assert.doesNotMatch(page, /backdrop-blur/)
    assert.doesNotMatch(page, /behavior: 'smooth'/)
    assert.match(page, /640 \/ Math\.max\(frame\.videoWidth, frame\.videoHeight\)/)
    assert.match(page, /clearTimeout\(attendanceExistingTimer\)/)
  })
})

describe('batch 171 — youth officers and notifications', () => {
  it('lets branch leaders add multiple officials in the same role and notifies them', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /export function notifyYouthOfficerAdded/)
    const util = read('apps/web/server/utils/youth-officers.ts')
    assert.match(util, /A branch may have more than one active official/)
    assert.doesNotMatch(util, /This branch already has an active officer in that role/)
    const post = read('apps/web/server/api/youth/officers/index.post.ts')
    assert.match(post, /notifyYouthOfficerAdded/)
    assert.match(notify, /You have been added as a youth officer/)
    const page = read('apps/web/pages/youth/trackers/officers.vue')
    assert.match(page, /more than one official/)
    assert.match(page, /undergraduate mapping/)
  })

  it('notifies follow-up officers about the next date and when none is set', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /export async function notifyVisitorFollowUpOfficer/)
    assert.match(notify, /Next follow-up:/)
    assert.match(notify, /No follow-up date set yet/)
    for (const rel of [
      'apps/web/server/api/visitors/index.post.ts',
      'apps/web/server/api/visitors/assign.post.ts',
      'apps/web/server/api/visitors/[id].patch.ts',
      'apps/web/server/api/telegram/mini/newcomers.post.ts',
    ]) {
      assert.match(
        read(rel),
        /notify(?:VisitorFollowUpOfficer|NewcomerFollowUpAssigned)/,
        rel,
      )
    }
  })

  it('includes ushers on attendance reminders while keeping youth reports for youth officers', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /includeUshers\?: boolean/)
    assert.match(notify, /Branch usher/)
    const cron = read('apps/web/server/api/cron/daily-reminders.post.ts')
    const attendance = cron.slice(0, cron.indexOf('Youth monthly report'))
    assert.match(attendance, /includeUshers: true/)
    assert.match(cron, /reminder\.includeUshers \? \{ includeUshers: true \} : \{\}/)
    assert.match(cron, /kind: 'youth_report'[\s\S]{0,260}includeYouthOfficers: true/)
  })
})

describe('batch 171 — legacy table standard', () => {
  it('removes the legacy allowlist and uses the shared directive everywhere', () => {
    const contract = read('tests/web/table-standard.contract.mjs')
    assert.doesNotMatch(contract, /LEGACY_TABLE_GAPS/)
    assert.match(contract, /v-table-standard/)
    const plugin = read('apps/web/plugins/table-standard.ts')
    assert.match(plugin, /vueApp\.directive\('table-standard'/)
    assert.match(plugin, /Export CSV/)
    assert.match(plugin, /afc-auto-table-columns/)
    assert.match(plugin, /afc-auto-table-search/)
    assert.match(plugin, /data-afc-auto-hidden/)
    const sample = [
      'apps/web/components/FinanceRealWeekly.vue',
      'apps/web/pages/workers/index.vue',
      'apps/web/pages/events/[id].vue',
      'apps/web/pages/telegram/app.vue',
    ]
    for (const rel of sample) {
      assert.match(read(rel), /v-table-standard/, rel)
    }
  })
})
