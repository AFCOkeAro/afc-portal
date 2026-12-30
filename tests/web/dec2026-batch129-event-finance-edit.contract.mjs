/**
 * AFC-1476 Dec 2026 batch 129 contract:
 * - Every operational field on event finance records is editable:
 *   expenses (amount, date, currency, funding source, allocation, category,
 *   notes, transaction person, receipt), budget lines, income, settlements
 *   and fund allocations.
 * - Budget edits remain append-only revisions (new row, latest wins) and
 *   category changes replace the old-category line.
 * - Settlement edits re-check the excess waiting excluding the row itself;
 *   fund allocation edits cannot fall below what expenses already drew; an
 *   expense edit re-checks allocation capacity excluding its own old amount.
 * - Expense categories can be renamed, reordered and retired by area admins.
 * - Both the staff event workspace and the organiser budget area expose the
 *   edit flows.
 *
 * Run: node --test tests/web/dec2026-batch129-event-finance-edit.contract.mjs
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

const STAFF_EXPENSE_PATCH =
  'apps/web/server/api/events/[id]/expenses/[expenseId].patch.ts'
const ORG_EXPENSE_PATCH =
  'apps/web/server/api/organiser/events/[id]/expenses/[expenseId].patch.ts'
const STAFF_INCOME_PATCH = 'apps/web/server/api/events/[id]/income/[incomeId].patch.ts'
const ORG_INCOME_PATCH =
  'apps/web/server/api/organiser/events/[id]/income/[incomeId].patch.ts'
const SETTLEMENT_PATCH =
  'apps/web/server/api/events/[id]/settlements/[settlementId].patch.ts'
const ALLOCATION_PATCH =
  'apps/web/server/api/events/[id]/fund-allocations/[allocationId].patch.ts'
const BUDGET_PATCH = 'apps/web/server/api/events/[id]/budgets/[lineId].patch.ts'
const ORG_BUDGET_POST = 'apps/web/server/api/organiser/events/[id]/budgets.post.ts'
const ORG_BUDGET_PATCH =
  'apps/web/server/api/organiser/events/[id]/budgets/[lineId].patch.ts'
const ORG_BUDGET_DELETE =
  'apps/web/server/api/organiser/events/[id]/budgets/[lineId].delete.ts'
const CATEGORY_PATCH = 'apps/web/server/api/expense-categories/[key].patch.ts'
const STAFF_PAGE = 'apps/web/pages/events/[id].vue'
const ORG_PAGE = 'apps/web/pages/organiser/events/[id].vue'

describe('shared expense edit schema covers every operational field', () => {
  const schema = codeOf('packages/shared/src/schemas/expense.ts')
  it('exposes amount, currency, funding source, allocation, date, notes, actor and receipt', () => {
    const block = schema.slice(schema.indexOf('export const expenseEditSchema'))
    for (const field of [
      'category',
      'category_other_label',
      'amount',
      'currency',
      'funding_source',
      'allocation_id',
      'spent_on',
      'receipt',
      'notes',
      'transaction_by_name',
    ]) {
      assert.match(block, new RegExp(`${field}:`), `expenseEditSchema includes ${field}`)
    }
    assert.match(schema, /funding_source: z\.enum\(EXPENSE_FUNDING_SOURCES\)/)
  })
})

describe('expense edit routes: staff and organiser', () => {
  it('staff PATCH updates every editable field and re-checks allocation capacity', () => {
    const src = codeOf(STAFF_EXPENSE_PATCH)
    assert.match(src, /expenseEditSchema\.safeParse/)
    const helper = codeOf('apps/web/server/utils/finance-actors.ts')
    assert.match(src, /assignParsedFields/)
    for (const field of ['amount', 'currency', 'funding_source', 'spent_on', 'notes']) {
      assert.match(src, new RegExp(`'${field}'`), `staff expense patch carries ${field}`)
    }
    assert.match(helper, /patch\[field\] = nullableFields/)
    assert.match(src, /patch\.allocation_id = target/)
    assert.match(src, /patch\.transaction_by_name/)
    assert.match(src, /event_fund_allocations/)
    assert.match(src, /allocation_exceeded/)
    assert.match(src, /String\(row\.id\) === expenseId/, 'excludes own old amount')
    assert.match(src, /event_scope|findScopedItem/)
    assert.match(src, /throwStoreUnavailable/)
  })

  it('organiser PATCH mirrors the full edit set behind writable budget access', () => {
    const src = codeOf(ORG_EXPENSE_PATCH)
    assert.match(src, /requireOrganiserArea\(access\.areas, 'budget', access\.readOnly\)/)
    assert.match(src, /expenseEditSchema\.safeParse/)
    assert.match(src, /patch\.amount = parsed\.data\.amount/)
    assert.match(src, /patch\.funding_source = parsed\.data\.funding_source/)
    assert.match(src, /patch\.spent_on = parsed\.data\.spent_on/)
    assert.match(src, /patch\.notes = parsed\.data\.notes/)
    assert.match(src, /patch\.currency = parsed\.data\.currency/)
    assert.match(src, /Fund allocations are managed by the finance team/)
    assert.match(src, /allocation_exceeded/)
  })
})

describe('budget edits stay append-only and cover both workspaces', () => {
  it('staff PATCH writes a replacement revision and handles category changes', () => {
    const src = codeOf(BUDGET_PATCH)
    assert.match(src, /budgetFormSchema\.safeParse/)
    assert.match(src, /budget_line_superseded/)
    assert.match(src, /event_budgets\.post|createItem/)
    assert.match(src, /toBudgetPayload/)
    assert.match(src, /categoryChanged/)
    assert.match(src, /budget_category_conflict/)
    assert.match(src, /deleteItem\(event, scope, 'event_budgets', lineId\)/)
    assert.doesNotMatch(src, /UPDATE event_budgets/)
  })

  it('organiser has create, edit and delete budget routes', () => {
    assert.ok(exists(ORG_BUDGET_POST))
    assert.ok(exists(ORG_BUDGET_PATCH))
    assert.ok(exists(ORG_BUDGET_DELETE))
    const post = codeOf(ORG_BUDGET_POST)
    assert.match(
      post,
      /requireOrganiserArea\(access\.areas, 'budget', access\.readOnly\)/,
    )
    assert.match(post, /budgetFormSchema\.safeParse/)
    assert.match(post, /\/items\/event_budgets/)
    const patch = codeOf(ORG_BUDGET_PATCH)
    assert.match(patch, /budget_line_superseded/)
    assert.match(patch, /categoryChanged/)
    assert.match(patch, /\/items\/event_budgets\/\$\{lineId\}/)
    const del = codeOf(ORG_BUDGET_DELETE)
    assert.match(del, /budget_line_superseded/)
    assert.match(del, /method: 'DELETE'/)
  })
})

describe('income, settlement and fund-allocation edits', () => {
  it('staff and organiser income PATCH all receipt fields', () => {
    for (const rel of [STAFF_INCOME_PATCH, ORG_INCOME_PATCH]) {
      const src = codeOf(rel)
      assert.match(src, /incomeFormSchema\.safeParse/, rel)
      assert.match(src, /source: form\.source/, rel)
      assert.match(src, /source_other_label: form\.source_other_label/, rel)
      assert.match(src, /amount: form\.amount/, rel)
      assert.match(src, /currency: form\.currency/, rel)
      assert.match(src, /received_on: form\.received_on/, rel)
      assert.match(src, /reference: form\.reference/, rel)
      assert.match(src, /notes: form\.notes/, rel)
      assert.match(src, /transaction_by_name: form\.transaction_by_name/, rel)
    }
    assert.match(
      codeOf(ORG_INCOME_PATCH),
      /requireOrganiserArea\(access\.areas, 'budget', access\.readOnly\)/,
    )
  })

  it('settlement PATCH re-checks the excess excluding its own previous amount', () => {
    const src = codeOf(SETTLEMENT_PATCH)
    assert.match(src, /settlementFormSchema\.safeParse/)
    assert.match(src, /retired_to: form\.retired_to/)
    assert.match(src, /retired_to_label: form\.retired_to_label/)
    assert.match(src, /amount: form\.amount/)
    assert.match(src, /retired_on: form\.retired_on/)
    assert.match(src, /String\(row\.id\) !== settlementId/)
    assert.match(src, /settlement_exceeds_excess/)
    assert.match(src, /transaction_by_name: form\.transaction_by_name/)
  })

  it('fund allocation PATCH is separate from room allocations and blocks shrinking below drawn spend', () => {
    const src = codeOf(ALLOCATION_PATCH)
    assert.match(src, /allocationFormSchema\.safeParse/)
    assert.match(src, /holder_label: form\.holder_label/)
    assert.match(src, /purpose: form\.purpose/)
    assert.match(src, /allocated_on: form\.allocated_on/)
    assert.match(src, /attachment_id: form\.attachment_id/)
    assert.match(src, /allocation_below_drawn/)
    assert.match(src, /alreadyDrawn/)
    assert.match(src, /event_fund_allocations/)
  })
})

describe('expense categories are editable taxonomy', () => {
  it('GET supports inactive rows for area managers and PATCH updates label/sort/active', () => {
    const get = codeOf('apps/web/server/api/expense-categories/index.get.ts')
    assert.match(get, /includeInactive/)
    assert.match(get, /scope\.isArea/)
    assert.ok(exists(CATEGORY_PATCH))
    const patch = codeOf(CATEGORY_PATCH)
    assert.match(patch, /requireArea/)
    assert.match(patch, /label: z\.string/)
    assert.match(patch, /active: z\.boolean/)
    assert.match(patch, /expense_categories/)
    assert.doesNotMatch(patch, /deleteItem/)
  })
})

describe('UI exposes full edit controls', () => {
  it('staff expenses tab offers expense, income, settlement, allocation, budget and category editing', () => {
    const src = codeOf(STAFF_PAGE)
    assert.match(src, /openExpenseEdit/)
    assert.match(src, /expenseEditForm\.funding_source/)
    assert.match(src, /expenseEditForm\.amount/)
    assert.match(src, /expenseEditForm\.spent_on/)
    assert.match(src, /expenseEditForm\.allocation_id/)
    assert.match(src, /expenseForm\.funding_source/)
    assert.match(src, /openIncomeEdit/)
    assert.match(src, /\/api\/events\/\$\{id\}\/income\/\$\{editingIncomeId\.value\}/)
    assert.match(src, /openSettlementEdit/)
    assert.match(
      src,
      /\/api\/events\/\$\{id\}\/settlements\/\$\{editingSettlementId\.value\}/,
    )
    assert.match(src, /openAllocationEdit/)
    assert.match(
      src,
      /\/api\/events\/\$\{id\}\/fund-allocations\/\$\{editingAllocationId\.value\}/,
    )
    assert.match(src, /openBudgetEdit/)
    assert.match(
      src,
      /\/api\/events\/\$\{id\}\/budgets\/\$\{editingBudgetLineId\.value\}/,
    )
    assert.match(src, /saveCategoryRow/)
    assert.match(src, /\/api\/expense-categories\/\$\{encodeURIComponent\(key\)\}/)
    assert.match(src, /Edit budget line/)
    assert.match(src, /Edit income/)
    assert.match(src, /Edit excess retirement/)
    assert.match(src, /Edit released funds/)
  })

  it('organiser workspace edits expenses, income and budgets fully', () => {
    const src = codeOf(ORG_PAGE)
    assert.match(src, /expenseEditForm\.amount/)
    assert.match(src, /expenseEditForm\.funding_source/)
    assert.match(src, /expenseEditForm\.spent_on/)
    assert.match(src, /expenseEditForm\.notes/)
    assert.match(src, /expenseForm\.funding_source/)
    assert.match(src, /openIncomeEdit/)
    assert.match(src, /\/api\/organiser\/events\/\$\{id\}\/income\/\$\{row\.id\}/)
    assert.match(src, /openBudgetModal/)
    assert.match(src, /openBudgetEdit/)
    assert.match(src, /removeBudgetLine/)
    assert.match(
      src,
      /\/api\/organiser\/events\/\$\{id\}\/budgets\/\$\{editingBudget\.value\.id\}/,
    )
    assert.match(src, /\/api\/organiser\/events\/\$\{id\}\/budgets\/\$\{row\.id\}/)
  })
})
