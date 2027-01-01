import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 155 — branch opening cash balance', () => {
  it('adds opening cash column with grants, metadata and guarded rollback', () => {
    const migration =
      'services/directus/schema/migrations/20270101_0315_branch_opening_cash.sql'
    for (const text of [
      'opening_cash_balance numeric(14,2) NOT NULL DEFAULT 0',
      'CHECK (opening_cash_balance >= 0)',
      'GRANT SELECT (opening_cash_balance)',
      'directus_fields',
    ]) {
      has(migration, text)
    }
    const down =
      'services/directus/schema/migrations/rollback/20270101_0315_branch_opening_cash.down.sql'
    for (const text of [
      'refusing to roll back 0315',
      'DROP COLUMN IF EXISTS opening_cash_balance',
    ]) {
      has(down, text)
    }
    has('tests/db/218_branch_opening_cash.sql', 'opening_cash_balance')
  })

  it('wires opening cash through settings, available funds, cash certificate and summaries', () => {
    const shared = read('packages/shared/src/schemas/finance-real.ts')
    assert.ok(shared.includes('opening_cash_balance: lineAmount.optional()'))
    assert.ok(shared.includes('Provide pays_intervention or opening_cash_balance'))
    const settingsGet = read('apps/web/server/api/finance/branch-settings/index.get.ts')
    for (const text of [
      'opening_cash_balance',
      'can_manage_opening_cash',
      "can(scope, 'branch_financial_records', 'update')",
    ]) {
      assert.ok(settingsGet.includes(text), `settings GET includes ${text}`)
    }
    const settingsPatch = read(
      'apps/web/server/api/finance/branch-settings/index.patch.ts',
    )
    for (const text of [
      'pays_intervention !== undefined',
      'opening_cash_balance',
      'payload.opening_cash_balance = roundMoney',
      'intervention_area_only',
    ]) {
      assert.ok(settingsPatch.includes(text), `settings PATCH includes ${text}`)
    }
    const summary = read('apps/web/server/utils/finance-summary.ts')
    for (const text of [
      'openingCashByBranch',
      'opening_cash_balance',
      'let openingCash = roundMoney(openingCashByBranch.get(branch.id) ?? 0)',
      'let cash = roundMoney(moneyNumber(settingsRes.data[0]?.opening_cash_balance ?? 0))',
    ]) {
      assert.ok(summary.includes(text), `finance summary includes ${text}`)
    }
    const ui = read('apps/web/components/FinanceRealBranchSettings.vue')
    for (const text of [
      'opening_cash_balance',
      'saveOpeningCash',
      'Opening cash (₦)',
      'canManageOpeningCash',
      'openingCashDrafts',
    ]) {
      assert.ok(ui.includes(text), `branch settings UI includes ${text}`)
    }
    // Cash certificate suggestion endpoint reads computeAvailableFunds, which now
    // starts from the branch opening cash setting.
    has(
      'apps/web/server/api/finance/cash-certificates/position.get.ts',
      'computeAvailableFunds',
    )
  })
})

describe('batch 155 — missing-coordinate export and CSV import tooling', () => {
  it('adds scoped missing-coordinate list, CSV export and guarded import endpoints', () => {
    const util = read('apps/web/server/utils/portal-coordinates.ts')
    for (const text of [
      'loadMissingCoordinateItems',
      'coordinateAccess',
      'hasUsableCoordinates',
      'normalizeCoordinateKind',
      'coordinatePatchFields',
      'branchCollectionScope',
      'households',
    ]) {
      assert.ok(util.includes(text), `coordinate utility includes ${text}`)
    }
    const missing = read('apps/web/server/api/coordinates/missing.get.ts')
    for (const text of [
      'coordinateAccess',
      'loadMissingCoordinateItems',
      'coordinate_read_forbidden',
      'counts',
      'permissions',
    ]) {
      assert.ok(missing.includes(text), `missing endpoint includes ${text}`)
    }
    const csv = read('apps/web/server/api/coordinates/missing.csv.get.ts')
    for (const text of [
      'missing-coordinates-',
      'kind',
      'latitude',
      'longitude',
      'itemToCsvRow',
      'csvResponse',
    ]) {
      assert.ok(csv.includes(text), `CSV export includes ${text}`)
    }
    const imp = read('apps/web/server/api/coordinates/import.post.ts')
    for (const text of [
      'parseCsv',
      'insideNigeria',
      'missingById',
      'coordinate_update_forbidden',
      'Record has coordinates already, is out of scope or was not found',
      'Duplicate row for this record',
      'runPool',
      'coordinateCollection',
      'coordinatePatchFields',
      'csv_headers_invalid',
    ]) {
      assert.ok(imp.includes(text), `coordinate import includes ${text}`)
    }
  })

  it('surfaces the tool on Churches with download, upload and batch status', () => {
    const component = read('apps/web/components/CoordinateCompletionTool.vue')
    for (const text of [
      '/api/coordinates/missing',
      '/api/coordinates/missing.csv',
      '/api/coordinates/import',
      'Download missing CSV',
      'Upload filled coordinate CSV',
      'Import coordinates',
      'Existing coordinates are never overwritten.',
      'Updated {{ importResult.updated }}',
      'Coordinate completion',
    ]) {
      assert.ok(component.includes(text), `coordinate tool includes ${text}`)
    }
    has('apps/web/pages/churches/index.vue', '<CoordinateCompletionTool />')
  })
})
