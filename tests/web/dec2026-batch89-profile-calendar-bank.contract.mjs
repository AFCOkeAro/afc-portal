import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)
describe('batch 89 — roles, profile, calendar, attendance and bank opening balance', () => {
  it('widens role module scope checks for outreach, treasurer and usher', () => {
    const sql = read(
      'services/directus/schema/migrations/20261224_0284_profile_roles_calendar_openbank.sql',
    )
    assert.match(sql, /position_module_access_scope_kind_check/)
    assert.match(sql, /position_module_roles_scope_kind_check/)
    assert.match(sql, /'outreach','treasurer','usher'/)
  })
  it('music profile is chorister-only and experiences store date or year', () => {
    has('apps/web/components/PeopleFormModal.vue', 'Music profile (Choristers)')
    has('apps/web/components/PeopleFormModal.vue', 'v-if="isChorister"')
    has('apps/web/components/PeopleFormModal.vue', 'form.salvation_when')
    has('apps/web/pages/people/[id].vue', 'v-if="isChorister"')
    has('packages/shared/src/schemas/person.ts', 'salvation_when')
    has(
      'services/directus/schema/migrations/20261224_0284_profile_roles_calendar_openbank.sql',
      'ADD COLUMN IF NOT EXISTS water_baptism_when text',
    )
  })
  it('calendar occurrence exceptions support moved date and time', () => {
    has('packages/shared/src/schemas/calendar-reminders.ts', 'moved_time')
    has('packages/shared/src/calendar-reminders.ts', 'exception.moved_time')
    has('apps/web/server/api/calendar/reminders/[id]/exceptions.post.ts', 'moved_time')
    has('apps/web/pages/calendar/index.vue', 'New time (optional)')
  })
  it('weekly attendance flags sudden Sunday changes and old weekly chart is removed', () => {
    has('apps/web/server/api/attendance/sheets/history.get.ts', 'anomaly_direction')
    has(
      'apps/web/pages/attendance/weekly/index.vue',
      'Sudden ${latestAttendanceAnomaly.anomaly_direction} in Sunday attendance',
    )
    const weekly = read('apps/web/components/FinanceRealWeekly.vue')
    assert.ok(!weekly.includes('Weekly submission chart'))
  })
  it('bank accounts support opening balance and funds include it', () => {
    has(
      'services/directus/schema/migrations/20261224_0284_profile_roles_calendar_openbank.sql',
      'opening_balance',
    )
    has('apps/web/server/api/finance/bank-accounts/index.post.ts', 'opening_balance')
    has('apps/web/server/utils/finance-summary.ts', 'opening_balance')
    has('apps/web/components/FinanceRealStatements.vue', 'Opening balance')
  })
})
