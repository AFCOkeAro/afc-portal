/**
 * Batch 84 contract — staff allowance schedule from the Treasury workbook.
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
const sqlOf = (rel) =>
  codeOf(rel)
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')

const MIGRATION =
  'services/directus/schema/migrations/20261223_0277_finance_allowances.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261223_0277_finance_allowances.down.sql'

describe('batch 84 — allowance schedule migration (0277)', () => {
  it('creates the allowance table with workbook columns and guarded rollback', () => {
    assert.ok(existsSync(path.join(root, MIGRATION)))
    assert.ok(existsSync(path.join(root, DOWN)))
    const sql = sqlOf(MIGRATION)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS finance_allowances/)
    for (const col of [
      'region',
      'district',
      'serial_no',
      'name',
      'designation',
      'zone_branch',
      'basic_stipend',
      'data_allowance',
      'housekeep_allowance',
      'vehicle_allowance',
      'driver_allowance',
      'fuel_allowance',
      'newspaper_allowance',
      'others_allowance',
    ]) {
      assert.ok(sql.includes(col), `${col} column exists`)
    }
    assert.match(sql, /CHECK \(basic_stipend >= 0\)/)
    assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON finance_allowances/)
    assert.match(sqlOf(DOWN), /refusing to roll back finance allowances/)
    assert.ok(existsSync(path.join(root, 'tests/db/203_finance_allowances.sql')))
  })
})

describe('batch 84 — allowance API and sensitive access', () => {
  const api = 'apps/web/server/api/finance/allowances'

  it('ships list/create/update/delete routes gated on finance_allowances', () => {
    for (const rel of [
      `${api}/index.get.ts`,
      `${api}/index.post.ts`,
      `${api}/[id].patch.ts`,
      `${api}/[id].delete.ts`,
    ]) {
      assert.ok(existsSync(path.join(root, rel)), rel)
    }
    assert.match(
      codeOf(`${api}/index.get.ts`),
      /requireCan\(scope, 'finance_allowances', 'read'\)/,
    )
    assert.match(
      codeOf(`${api}/index.post.ts`),
      /requireCan\(scope, 'finance_allowances', 'create'\)/,
    )
    assert.match(codeOf(`${api}/index.post.ts`), /financeAllowanceFormSchema/)
    assert.match(
      codeOf(`${api}/[id].patch.ts`),
      /requireCan\(scope, 'finance_allowances', 'update'\)/,
    )
    assert.match(codeOf(`${api}/[id].patch.ts`), /financeAllowancePatchSchema/)
    assert.match(
      codeOf(`${api}/[id].delete.ts`),
      /requireCan\(scope, 'finance_allowances', 'delete'\)/,
    )
  })

  it('restricts allowances to area and super admins in collections/matrix/token list', () => {
    const collections = codeOf('packages/shared/src/collections.ts')
    assert.match(collections, /financeAllowances: 'finance_allowances'/)
    const matrix = codeOf('packages/shared/src/role-matrix.ts')
    assert.match(matrix, /\[COLLECTIONS\.financeAllowances\]/)
    const start = matrix.indexOf('[COLLECTIONS.financeAllowances]')
    const block = matrix.slice(start, start + 700)
    assert.match(block, /super_admin: \[ALL, 'all'\]/)
    assert.match(block, /area_admin: \[ALL, 'all'\]/)
    assert.match(block, /branch_admin: \[NONE, 'none'\]/)
    assert.match(block, /zone_admin: \[NONE, 'none'\]/)
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /'finance_allowances'/)
  })

  it('exposes Allowances in Finance navigation and hub only for permitted roles', () => {
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Allowances'/)
    assert.match(nav, /to: '\/finance\?tab=allowances'/)
    assert.match(nav, /requires: \['finance_allowances', 'read'\]/)
    const hub = codeOf('apps/web/pages/finance/index.vue')
    assert.match(hub, /COLLECTIONS\.financeAllowances/)
    assert.match(hub, /canReadAllowances/)
    assert.match(hub, /FinanceRealAllowances/)
    assert.match(hub, /tab === 'allowances' && canReadAllowances/)
    assert.match(codeOf('apps/web/components/FinanceHubTabs.vue'), /key: 'allowances'/)
  })
})

describe('batch 84 — allowance schedule UI', () => {
  const ui = codeOf('apps/web/components/FinanceRealAllowances.vue')

  it('renders all workbook allowance columns, totals, filters and CRUD', () => {
    for (const label of [
      'Region',
      'Area',
      'Name',
      'Designation',
      'Branch',
      'Basic stipend',
      'Data allowance',
      'Housekeep allowance',
      'Vehicle',
      'Driver',
      'Fuel allowance',
      'Newspaper allowance',
      'Others',
      'Total monthly allowances',
    ]) {
      assert.ok(ui.includes(label), `${label} rendered`)
    }
    for (const field of [
      'basic_stipend',
      'data_allowance',
      'housekeep_allowance',
      'vehicle_allowance',
      'driver_allowance',
      'fuel_allowance',
      'newspaper_allowance',
      'others_allowance',
    ]) {
      assert.ok(ui.includes(field), `${field} present`)
    }
    assert.match(ui, /rowTotal/)
    assert.match(ui, /\/api\/finance\/allowances/)
    assert.match(ui, /openCreate/)
    assert.match(ui, /openEdit/)
    assert.match(ui, /toggleActive/)
    assert.match(ui, /removeRow/)
    assert.match(ui, /Restricted staff allowance schedule/)
  })
})
