import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 152 — merged cash certificate, legacy monthly summaries, Telegram attendance details and module dedupe', () => {
  it('merges weekly remittance note and no-entry week into the cash certificate', () => {
    const migration =
      'services/directus/schema/migrations/20261231_0311_cash_certificate_weekly_fields.sql'
    has(migration, 'bank_amount numeric(14,2)')
    has(migration, 'no_entry boolean')
    has(migration, 'notes text')
    has(migration, 'directus_fields')
    const down =
      'services/directus/schema/migrations/rollback/20261231_0311_cash_certificate_weekly_fields.down.sql'
    has(down, 'DROP COLUMN IF EXISTS bank_amount')
    has(down, 'DROP COLUMN IF EXISTS no_entry')
    has(down, 'DROP COLUMN IF EXISTS notes')

    const ui = read('apps/web/components/FinanceRealCashCertificate.vue')
    for (const text of [
      'No-entry week',
      'Weekly remittance note',
      'Bank Amount',
      'form.no_entry',
      'form.notes',
      'bank_amount',
      'Submit week',
      'Confirm week',
      'Approve late',
    ]) {
      assert.ok(ui.includes(text), `cash certificate UI includes ${text}`)
    }
    const section = read('apps/web/components/FinanceRealWeeklySection.vue')
    assert.ok(section.includes('FinanceRealCashCertificate'))
    assert.ok(!section.includes('<FinanceRealWeekly'))
    assert.ok(!section.includes('import FinanceRealWeekly'))
    assert.ok(!ui.includes('Capture weekly remittance'))

    const post = read('apps/web/server/api/finance/cash-certificates/index.post.ts')
    has('apps/web/server/api/finance/cash-certificates/index.post.ts', 'no_entry_amount')
    has(
      'apps/web/server/api/finance/cash-certificates/index.post.ts',
      'noEntry: form.no_entry',
    )
    has(
      'apps/web/server/api/finance/cash-certificates/index.post.ts',
      'notes: form.notes',
    )
    const get = read('apps/web/server/api/finance/cash-certificates/index.get.ts')
    has('apps/web/server/api/finance/cash-certificates/index.get.ts', 'approval_status')
    has('apps/web/server/api/finance/cash-certificates/index.get.ts', 'notes: row?.notes')
    const cash = read('apps/web/server/utils/finance-cash.ts')
    has('apps/web/server/utils/finance-cash.ts', 'noEntry?: boolean')
    has('apps/web/server/utils/finance-cash.ts', 'bankAmount?: number')
    has('apps/web/server/utils/finance-cash.ts', 'notes?: string | null')
    has('apps/web/server/utils/finance-cash.ts', 'no_entry: noEntry')
    has('apps/web/server/utils/finance-cash.ts', 'notes: input.notes?.trim()')
  })

  it('falls back to archived monthly statements when a historical branch/month has no live weekly rows', () => {
    const summary = read('apps/web/server/utils/finance-summary.ts')
    for (const text of [
      'LegacyMonthlyStatementRow',
      'buildLegacyBranchMonthSummary',
      "'finance_monthly_statements'",
      'legacyByBranchMonth',
      'optionalLegacyMoney',
      'statement.reconciliation',
      'computed_mf',
      'computed_area',
      'computed_savings',
      '!hasLiveRows && legacyStatement',
    ]) {
      assert.ok(summary.includes(text), `finance summary includes ${text}`)
    }
    has('apps/web/server/utils/finance-summary.ts', 'legacyIncome')
  })

  it('deduplicates parent department modules when a branch child membership is active', () => {
    const modules = read('apps/web/server/utils/position-modules.ts')
    assert.ok(modules.includes('parent_department'))
    assert.ok(modules.includes('parentDepartmentByDept'))
    assert.ok(modules.includes('hiddenParentIds'))
    assert.ok(modules.includes('visibleDepartments'))
    assert.ok(modules.includes('departments: visibleDepartments'))
  })

  it('exposes preacher/topic and lesson number/title in Telegram attendance UI, API, existing prefill and notifications', () => {
    const app = read('apps/web/pages/telegram/app.vue')
    for (const text of [
      'preacher_name',
      'sermon_topic',
      'lesson_number',
      'lesson_title',
      "Preacher's name",
      'Lesson number',
      'Lesson title',
      'existing.preacher_name',
      'svc.preacher_name',
    ]) {
      assert.ok(app.includes(text), `telegram app includes ${text}`)
    }
    const post = read('apps/web/server/api/telegram/mini/attendance.post.ts')
    for (const text of [
      'preacher_name',
      'sermon_topic',
      'lesson_number',
      'lesson_title',
      'Preacher:',
      'Lesson:',
      'preacher_name: preacherName',
    ]) {
      assert.ok(post.includes(text), `telegram attendance POST includes ${text}`)
    }
    const existing = read('apps/web/server/api/telegram/mini/attendance/existing.get.ts')
    for (const text of [
      'preacher_name',
      'sermon_topic',
      'lesson_number',
      'lesson_title',
    ]) {
      assert.ok(existing.includes(text), `telegram existing GET includes ${text}`)
    }
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.ok(bot.includes('preacherName'))
    assert.ok(bot.includes('lessonNumber'))
  })
})
