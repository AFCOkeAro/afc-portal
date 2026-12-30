/**
 * AFC-1476 Dec 2026 batch 133 contract:
 * - Departmental returns get their own ledger/section (migration 0301) linked
 *   to a budget category and a department, with audited soft-delete.
 * - They are excluded from total income, spent, retired and excess-still-to-
 *   retire calculations; they only net off the selected category's actual
 *   spend in Budget vs actual.
 * - Finance report downloads include a separate Departmental returns sheet /
 *   section without changing report totals.
 *
 * Run: node --test tests/web/dec2026-batch133-departmental-returns.contract.mjs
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
  'services/directus/schema/migrations/20261230_0301_event_departmental_returns.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261230_0301_event_departmental_returns.down.sql'
const GET_ROUTE = 'apps/web/server/api/events/[id]/departmental-returns.get.ts'
const POST_ROUTE = 'apps/web/server/api/events/[id]/departmental-returns.post.ts'
const PATCH_ROUTE =
  'apps/web/server/api/events/[id]/departmental-returns/[returnId].patch.ts'
const DELETE_ROUTE =
  'apps/web/server/api/events/[id]/departmental-returns/[returnId].delete.ts'
const PAGE = 'apps/web/pages/events/[id].vue'
const REPORT = 'apps/web/server/api/events/[id]/finance-report.get.ts'

describe('departmental returns ledger (0301)', () => {
  it('creates the table with grants, metadata and guarded rollback', () => {
    assert.ok(exists(MIGRATION))
    const src = codeOf(MIGRATION)
    assert.match(src, /CREATE TABLE IF NOT EXISTS event_departmental_returns/)
    assert.match(src, /department_label\s+text NOT NULL/)
    assert.match(
      src,
      /category_key\s+text NOT NULL CHECK \(btrim\(category_key\) <> ''\)/,
    )
    assert.match(src, /voided_at\s+timestamptz/)
    assert.match(src, /GRANT SELECT ON event_departmental_returns TO directus_app/)
    assert.match(src, /GRANT INSERT \(/)
    assert.match(src, /GRANT UPDATE \(/)
    assert.doesNotMatch(src, /GRANT[^\n]*DELETE/)
    assert.match(src, /directus_permissions/)
    assert.match(src, /directus_collections/)
    assert.ok(exists(DOWN))
    assert.match(
      codeOf(DOWN),
      /refusing to roll back event_departmental_returns while return rows exist/,
    )
    assert.match(codeOf(DOWN), /DROP TABLE IF EXISTS event_departmental_returns/)
    assert.ok(exists('tests/db/215_event_departmental_returns.sql'))
  })

  it('is in the shared schema and server-token register list', () => {
    const schema = codeOf('packages/shared/src/schemas/expense.ts')
    assert.match(schema, /export const departmentalReturnFormSchema = z\.object/)
    assert.match(schema, /department_label: z/)
    assert.match(schema, /category_key: z/)
    assert.match(schema, /export function toDepartmentalReturnPayload/)
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /'event_departmental_returns'/)
  })

  it('ships scoped CRUD routes with audited delete', () => {
    assert.ok(exists(GET_ROUTE))
    const getter = codeOf(GET_ROUTE)
    assert.match(getter, /requireCan\(scope, 'event_expenses', 'read'\)/)
    assert.match(getter, /event_departmental_returns/)
    assert.match(getter, /voided_at: \{ _null: true \}/)
    assert.match(getter, /attachFinanceActorNames/)

    assert.ok(exists(POST_ROUTE))
    const post = codeOf(POST_ROUTE)
    assert.match(post, /requireFinanceEditor/)
    assert.match(post, /departmentalReturnFormSchema\.safeParse/)
    assert.match(post, /requireActiveCategory/)
    assert.match(post, /resolveFinanceActorName/)
    assert.match(post, /createItem/)

    assert.ok(exists(PATCH_ROUTE))
    const patch = codeOf(PATCH_ROUTE)
    assert.match(patch, /requireFinanceEditor/)
    assert.match(patch, /departmentalReturnFormSchema\.safeParse/)
    assert.match(patch, /departmental_return_voided/)
    assert.match(patch, /updateItem/)

    assert.ok(exists(DELETE_ROUTE))
    const del = codeOf(DELETE_ROUTE)
    assert.match(del, /requireFinanceEditor/)
    assert.match(del, /reason: z/)
    assert.match(del, /voided_at: now/)
    assert.match(del, /voided_by: scope\.session\.user\.id/)
    assert.match(del, /void_reason: parsed\.data\.reason/)
    assert.doesNotMatch(del, /deleteItem/)
    assert.doesNotMatch(del, /method: 'DELETE'/)
  })
})

describe('departmental returns accounting treatment', () => {
  const src = codeOf(PAGE)

  it('shows a separate Departmental returns section with department, category, by whom and amount', () => {
    assert.match(src, /id="departmental-returns-ledger"/)
    assert.match(src, /<h3 class="text-sm font-semibold">Departmental returns<\/h3>/)
    assert.match(src, /<th class="px-2 py-2 font-medium">Department<\/th>/)
    assert.match(src, /departmentalReturnCategoryLabel\(row\)/)
    assert.match(src, /row\.department_label/)
    assert.match(src, /openDepartmentalReturnForm/)
    assert.match(src, /openDepartmentalReturnEdit/)
    assert.match(src, /openDepartmentalReturnDelete/)
    assert.match(src, /title="Record departmental return"/)
    assert.match(src, /title="Edit departmental return"/)
    assert.match(src, /title="Delete departmental return"/)
  })

  it('loads returns separately and excludes them from income/spent/retired/excess calculations', () => {
    assert.match(src, /\/api\/events\/\$\{id\}\/departmental-returns/)
    assert.match(src, /const departmentalReturnTotal = computed/)
    const incomeTotal = src.slice(
      src.indexOf('const incomeTotal = computed'),
      src.indexOf('const outstandingExcess = computed'),
    )
    assert.doesNotMatch(incomeTotal, /departmentalReturns/)
    assert.doesNotMatch(incomeTotal, /departmentalReturn/)
    assert.match(
      src,
      /const outstandingExcess = computed\(\(\) => financeBalance\.value - settledTotal\.value\)/,
    )
  })

  it('nets returns off only their budget category actual spend', () => {
    assert.match(src, /const departmentalReturnByCategory = computed/)
    assert.match(src, /const grossActual = actualByCat\.get\(cat\.key\) \?\? 0/)
    assert.match(
      src,
      /const returned = departmentalReturnByCategory\.value\.get\(cat\.key\) \?\? 0/,
    )
    assert.match(src, /const actual = grossActual - returned/)
    assert.match(src, /line\.returned > 0/)
  })

  it('adds a separate Departmental returns sheet/section to finance reports', () => {
    const report = codeOf(REPORT)
    assert.match(report, /event_departmental_returns/)
    assert.match(report, /name: 'Departmental returns'/)
    assert.match(report, /pushSection\(\s*'DEPARTMENTAL RETURNS'/)
    assert.match(report, /table\(\s*'Departmental returns'/)
    assert.match(report, /returnsSheet/)
  })
})
