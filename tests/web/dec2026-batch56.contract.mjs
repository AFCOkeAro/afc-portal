/**
 * AFC-1476 Dec 2026 batch 56 contract:
 * - Money schemas accept numeric values from number inputs (the organiser
 *   Telegram expense/income forms were rejected as validation_error).
 * - Event-finance transactions record transaction_by_name (person who did the
 *   transaction) with a signed-in fallback and editable corrections.
 * - Expenses can move to another group/category from staff and organiser
 *   (Telegram) UI via audited PATCH routes.
 * - Migration 0260 restores the missing Directus finance policy rows and
 *   column grants once and for all.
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
    .replace(/\/\/.*\n?/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261223_0260_event_finance_actor_and_permissions.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261223_0260_event_finance_actor_and_permissions.down.sql'

describe('Event finance validation, actor names, group edits and permissions', () => {
  it('money schema accepts number inputs from type=number controls', () => {
    const weca = codeOf('packages/shared/src/schemas/weca.ts')
    assert.match(weca, /export const requiredMoneySchema = z\.preprocess\(/)
    assert.match(weca, /typeof value === 'number' && Number\.isFinite\(value\)/)
    assert.match(weca, /String\(value\) : value/)
    const organiser = codeOf('apps/web/pages/organiser/events/[id].vue')
    assert.doesNotMatch(
      organiser,
      /v-model="expenseForm\.amount"[\s\S]{0,80}type="number"/,
    )
    assert.doesNotMatch(
      organiser,
      /v-model="incomeForm\.amount"[\s\S]{0,80}type="number"/,
    )
    assert.match(
      organiser,
      /v-model="expenseForm\.amount"[\s\S]{0,80}inputmode="decimal"/,
    )
    assert.match(organiser, /v-model="incomeForm\.amount"[\s\S]{0,80}inputmode="decimal"/)
  })

  it('ships migration 0260 with actor columns, grants and finance policy repair', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(exists(DOWN))
    assert.ok(exists('tests/db/191_event_finance_actor_and_permissions.sql'))
    const sql = codeOf(MIGRATION)
    for (const table of [
      'event_expenses',
      'event_income',
      'event_settlements',
      'event_fund_allocations',
    ]) {
      assert.match(
        sql,
        new RegExp(
          `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS transaction_by_name text`,
        ),
      )
      assert.match(sql, new RegExp(`ON ${table} TO directus_app`))
    }
    assert.match(sql, /'transaction_by_name'/)
    assert.match(sql, /p\.name = 'Area Admin Policy'/)
    assert.match(sql, /p\.name = 'Branch Admin Policy'/)
    assert.match(sql, /p\.name = 'Zone Admin Policy'/)
    assert.match(sql, /'expense_categories'/)
    assert.match(sql, /CURRENT_USER\.branch_ids/)
    assert.match(sql, /CURRENT_USER\.zone_ids/)
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back finance actor names/)
    assert.match(down, /DROP COLUMN IF EXISTS transaction_by_name/)
  })

  it('records transaction_by_name on expenses, income, settlements and allocations', () => {
    const schema = codeOf('packages/shared/src/schemas/expense.ts')
    assert.match(schema, /transaction_by_name: optionalText\(160\)/)
    assert.match(schema, /export const expenseEditSchema = z/)
    assert.match(
      schema,
      /transaction_by_name: scope\.transactionByName \?\? form\.transaction_by_name \?\? null/,
    )
    const helper = codeOf('apps/web/server/utils/finance-actors.ts')
    assert.match(helper, /export async function resolveFinanceActorName/)
    assert.match(helper, /export async function attachFinanceActorNames/)
    for (const rel of [
      'apps/web/server/api/events/[id]/expenses.post.ts',
      'apps/web/server/api/events/[id]/income.post.ts',
      'apps/web/server/api/events/[id]/settlements.post.ts',
      'apps/web/server/api/events/[id]/allocations.post.ts',
      'apps/web/server/api/organiser/events/[id]/expenses.post.ts',
      'apps/web/server/api/organiser/events/[id]/income.post.ts',
    ]) {
      assert.match(codeOf(rel), /resolveFinanceActorName/, rel)
      assert.match(codeOf(rel), /transactionByName/, rel)
    }
    for (const rel of [
      'apps/web/server/api/events/[id]/income.get.ts',
      'apps/web/server/api/events/[id]/settlements.get.ts',
      'apps/web/server/api/events/[id]/allocations.get.ts',
    ]) {
      assert.match(codeOf(rel), /'transaction_by_name'/, rel)
      assert.match(codeOf(rel), /attachFinanceActorNames/, rel)
    }
    const organiserGet = codeOf('apps/web/server/api/organiser/events/[id].get.ts')
    assert.match(organiserGet, /transaction_by_name,recorded_by/)
    assert.match(organiserGet, /attachFinanceActorNames/)
  })

  it('allows changing an expense group and transaction person from both workspaces', () => {
    const staffPatch = codeOf(
      'apps/web/server/api/events/[id]/expenses/[expenseId].patch.ts',
    )
    assert.match(staffPatch, /expenseEditSchema\.safeParse/)
    assert.match(staffPatch, /patch\.category = category/)
    assert.match(staffPatch, /patch\.transaction_by_name/)
    assert.match(staffPatch, /expense_categories/)
    const organiserPatchPath =
      'apps/web/server/api/organiser/events/[id]/expenses/[expenseId].patch.ts'
    assert.ok(exists(organiserPatchPath))
    const organiserPatch = codeOf(organiserPatchPath)
    assert.match(
      organiserPatch,
      /requireOrganiserArea\(access\.areas, 'budget', access\.readOnly\)/,
    )
    assert.match(organiserPatch, /expenseEditSchema\.safeParse/)
    assert.match(organiserPatch, /patch\.category = category/)
    assert.match(organiserPatch, /patch\.transaction_by_name/)
    assert.match(organiserPatch, /\/items\/event_expenses\/\$\{expenseId\}/)

    const organiser = codeOf('apps/web/pages/organiser/events/[id].vue')
    assert.match(organiser, /openExpenseEdit/)
    assert.match(organiser, /saveExpenseEdit/)
    assert.match(organiser, /\/api\/organiser\/events\/\$\{id\}\/expenses\/\$\{row\.id\}/)
    assert.match(organiser, /Edit expense group/)
    assert.match(organiser, /Transaction by/)
    assert.match(organiser, /transaction_by_name/)

    const staff = codeOf('apps/web/pages/events/[id].vue')
    assert.match(staff, /expenseEditSchema/)
    assert.match(staff, /openExpenseEdit/)
    assert.match(staff, /submitExpenseEdit/)
    assert.match(
      staff,
      /\/api\/events\/\$\{id\}\/expenses\/\$\{editingExpenseId\.value\}/,
    )
    assert.match(staff, /Edit expense group/)
    assert.match(staff, /Transaction by/)
    assert.match(staff, /transaction_by_name/)
  })

  it('serves event-finance writes through the server-owned register token', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    for (const collection of [
      'event_income',
      'event_settlements',
      'event_fund_allocations',
      'expense_categories',
    ]) {
      assert.match(portal, new RegExp(`'${collection}'`))
    }
  })
})
