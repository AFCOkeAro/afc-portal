/**
 * Restructure Phase 1 + Phase 2 completion contract.
 *
 * Covers the final Phase 1 role editor additions (collection search +
 * snapshot capture/rollback with audit) and final Phase 2 slices:
 * Office Management tabs, People hub extras, Finance account codes.
 *
 * Run: node --experimental-strip-types --test tests/web/restructure-phase2-completion.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { validateFinanceAccountCode, FINANCE_ACCOUNT_TYPES } =
  await import('../../apps/web/server/utils/finance-account-codes.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => existsSync(path.join(root, rel))
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

describe('Phase 1 completion: richer role editor + snapshot rollback', () => {
  const ui = read('apps/web/pages/admin/roles.vue')
  const util = read('apps/web/server/utils/role-snapshots.ts')
  const config = read('apps/web/server/utils/role-config.ts')

  it('adds collection search to the role permissions editor', () => {
    assert.match(ui, /const permSearch = ref\(''\)/)
    assert.match(ui, /const filteredCollections = computed/)
    assert.match(ui, /v-model="permSearch"/)
    assert.match(ui, /v-for="collection in filteredCollections"/)
    assert.match(ui, /No collections match/)
  })

  it('captures, lists and restores role snapshots through guarded APIs', () => {
    for (const route of [
      'apps/web/server/api/admin/roles/[id]/snapshots.get.ts',
      'apps/web/server/api/admin/roles/[id]/snapshots.post.ts',
      'apps/web/server/api/admin/roles/[id]/snapshots/[snapshotId]/restore.post.ts',
    ]) {
      assert.ok(exists(route), `${route} exists`)
    }
    assert.match(util, /event_type: SNAPSHOT_EVENT/)
    assert.match(util, /restoreRoleSnapshot/)
    assert.match(util, /readRolePermissionState/)
    assert.match(util, /writeOverride/)
    assert.match(util, /forgetRoleGrantCaches/)
    assert.match(util, /event_type: ROLLBACK_EVENT/)
    assert.match(util, /permission_audit_log/)
    assert.match(ui, /Capture snapshot/)
    assert.match(ui, /Snapshots &amp; rollback/)
    assert.match(ui, /snapshots\/\$\{row\.id\}\/restore/)
    assert.match(ui, /restoreSnapshot\(snap\)/)
  })

  it('shares the effective permission reader with the permissions endpoint', () => {
    assert.match(config, /readRolePermissionState/)
    assert.match(
      read('apps/web/server/api/admin/roles/[id]/permissions.get.ts'),
      /readRolePermissionState/,
    )
  })

  it('restricts snapshot writes/restores like role edits (built-in super admin, custom area admin)', () => {
    const post = read('apps/web/server/api/admin/roles/[id]/snapshots.post.ts')
    const restore = read(
      'apps/web/server/api/admin/roles/[id]/snapshots/[snapshotId]/restore.post.ts',
    )
    for (const src of [post, restore]) {
      assert.match(src, /isProtectedRole\(role\.data\.name\)/)
      assert.match(src, /requireSuperAdmin/)
      assert.match(src, /requireArea/)
    }
  })
})

describe('Phase 2 completion: Office Management tabs', () => {
  const page = codeOf('apps/web/pages/office/management.vue')
  const nav = codeOf('apps/web/utils/navigation.ts')

  it('exists as a tabbed Church Office Management workspace', () => {
    assert.ok(exists('apps/web/pages/office/management.vue'))
    assert.match(page, /<SectionHubTabs group="office" active="\/office\/management" \/>/)
    assert.match(page, /aria-label="Office management sections"/)
    for (const key of [
      'tasks',
      'transfers',
      'leave',
      'minutes',
      'marriage',
      'funerals',
    ]) {
      assert.match(page, new RegExp(`id: '${key}'`))
    }
  })

  it('keeps each tab permission-gated and opens its full register', () => {
    assert.match(page, /permissions\.can\(\.\.\.entry\.requires\)/)
    assert.match(page, /\/api\/tasks/)
    assert.match(page, /\/api\/transfers/)
    assert.match(page, /\/api\/leave-requests/)
    assert.match(page, /\/api\/minutes/)
    assert.match(page, /\/api\/marriage-cases/)
    assert.match(page, /\/api\/funerals/)
    assert.match(page, /Open \$\{current\.label\.toLowerCase\(\)\}/)
  })

  it('adds Management to Church Office navigation', () => {
    assert.match(
      nav,
      /label: 'Management',\s*\n\s*to: '\/office\/management',[\s\S]*?group: 'office'/,
    )
  })
})

describe('Phase 2 completion: People hub extras', () => {
  const tabs = codeOf('apps/web/components/PeopleHubTabs.vue')

  it('adds permission-gated Workers, Tags and Data import extras', () => {
    assert.match(tabs, /COLLECTIONS\.people, 'read'/)
    assert.match(tabs, /COLLECTIONS\.people, 'update'/)
    assert.match(tabs, /COLLECTIONS\.people, 'create'/)
    assert.match(tabs, /to: '\/workers'/)
    assert.match(tabs, /to: '\/tags'/)
    assert.match(tabs, /to: '\/imports'/)
    assert.match(tabs, /\.filter\(\(entry\) => entry\.visible\)/)
  })
})

describe('Phase 2 completion: Finance account codes', () => {
  const migration = read(
    'services/directus/schema/migrations/20261223_0265_finance_account_codes.sql',
  )
  const rollback = read(
    'services/directus/schema/migrations/rollback/20261223_0265_finance_account_codes.down.sql',
  )
  const get = read('apps/web/server/api/finance/account-codes/index.get.ts')
  const post = read('apps/web/server/api/finance/account-codes/index.post.ts')
  const patch = read('apps/web/server/api/finance/account-codes/[id].patch.ts')
  const remove = read('apps/web/server/api/finance/account-codes/[id].delete.ts')
  const panel = read('apps/web/components/FinanceAccountCodesPanel.vue')
  const page = read('apps/web/pages/finance/account-codes.vue')
  const nav = read('apps/web/utils/navigation.ts')
  const matrix = read('packages/shared/src/role-matrix.ts')

  it('creates an idempotent finance_account_codes table with starter chart and rollback', () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS finance_account_codes/)
    assert.match(
      migration,
      /account_type IN \('income', 'expense', 'asset', 'liability', 'equity'\)/,
    )
    assert.match(migration, /ON CONFLICT \(code\) DO NOTHING/)
    assert.match(migration, /INC-001/)
    assert.match(migration, /EXP-001/)
    assert.match(migration, /finance_account_codes/)
    assert.match(rollback, /DROP TABLE IF EXISTS finance_account_codes/)
    assert.ok(exists('tests/db/196_finance_account_codes.sql'))
  })

  it('exposes permission-gated account-code APIs with search-safe CRUD', () => {
    assert.match(get, /requireCan\(scope, 'finance_account_codes', 'read'\)/)
    assert.match(post, /requireCan\(scope, 'finance_account_codes', 'create'\)/)
    assert.match(patch, /requireCan\(scope, 'finance_account_codes', 'update'\)/)
    assert.match(remove, /requireCan\(scope, 'finance_account_codes', 'delete'\)/)
    assert.match(post, /validateFinanceAccountCode/)
    assert.match(post, /duplicate_code/)
    assert.match(patch, /duplicate_code/)
    assert.match(patch, /updated_at/)
  })

  it('renders a searchable tabulated Account codes page with add/edit/archive', () => {
    assert.ok(exists('apps/web/pages/finance/account-codes.vue'))
    assert.ok(exists('apps/web/components/FinanceAccountCodesPanel.vue'))
    assert.match(
      page,
      /<SectionHubTabs group="finance" active="\/finance\/account-codes" \/>/,
    )
    assert.match(panel, /FinanceAccountCodesPanel|Add account code|Edit account code/)
    assert.match(panel, /Search account codes/)
    assert.match(panel, /TYPE_FILTERS/)
    assert.match(panel, /toggleActive/)
    assert.match(panel, /\/api\/finance\/account-codes/)
    assert.match(
      nav,
      /label: 'Account codes',\s*\n\s*to: '\/finance\/account-codes',[\s\S]*?group: 'finance'/,
    )
  })

  it('grants staff read and area/super write in the role matrix', () => {
    assert.match(matrix, /\[COLLECTIONS\.financeAccountCodes\]/)
    assert.match(matrix, /financeAccountCodes/)
  })

  it('validates and normalises account code payloads', () => {
    const valid = validateFinanceAccountCode({
      code: ' inc-009 ',
      name: '  Special fund ',
      account_type: 'income',
      category: '',
      description: '',
      active: true,
      sort: '12',
    })
    assert.deepEqual(valid.errors, {})
    assert.equal(valid.values.code, 'INC-009')
    assert.equal(valid.values.name, 'Special fund')
    assert.equal(valid.values.sort, 12)
    assert.equal(valid.values.category, null)

    const bad = validateFinanceAccountCode({
      code: 'bad code',
      name: 'x',
      account_type: 'cash',
      sort: -1,
      active: 'yes',
    })
    for (const field of ['code', 'name', 'account_type', 'sort', 'active']) {
      assert.ok(bad.errors[field], `expected ${field} error`)
    }
    assert.deepEqual(
      [...FINANCE_ACCOUNT_TYPES],
      ['income', 'expense', 'asset', 'liability', 'equity'],
    )
    assert.equal(
      Object.keys(validateFinanceAccountCode({ active: false }, { partial: true }).errors)
        .length,
      0,
    )
  })
})
