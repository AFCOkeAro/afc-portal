import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)
describe('batch 92 — positional Treasurer finance scope and amount visibility', () => {
  it('captures Treasurer appointment scopes separately from other leadership roles', () => {
    const pos = read('apps/web/server/utils/position-modules.ts')
    has('apps/web/server/utils/position-modules.ts', 'treasurerScopes')
    has('apps/web/server/utils/position-modules.ts', 'TreasurerScopeAssignment')
    has(
      'apps/web/server/utils/position-modules.ts',
      "fields: 'person,assistant_person,position,scope_type,branch,zone,area'",
    )
    has('apps/web/server/utils/position-modules.ts', 'treasurerScopes.push')
  })
  it('applies Treasurer-only scope to Finance routes without narrowing other modules', () => {
    const portal = read('apps/web/server/utils/portal.ts')
    has('apps/web/server/utils/portal.ts', "options: { audience?: 'finance' }")
    has('apps/web/server/utils/portal.ts', 'applyFinanceAudienceScope')
    has('apps/web/server/utils/portal.ts', 'scope.positionalAccess?.treasurerScopes')
    has(
      'apps/web/server/api/finance/monthly-summaries/index.get.ts',
      "getPortalScope(event, { audience: 'finance' })",
    )
    has(
      'apps/web/server/api/finance/weekly-remittances/index.get.ts',
      "getPortalScope(event, { audience: 'finance' })",
    )
    has(
      'apps/web/server/api/finance/budgets/index.get.ts',
      "getPortalScope(event, { audience: 'finance' })",
    )
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/finance/scope-options.get.ts')),
    )
    has(
      'apps/web/server/api/finance/scope-options.get.ts',
      "getPortalScope(event, { audience: 'finance' })",
    )
  })
  it('shows amounts and zone budget views to zonal Treasurer positions', () => {
    const real = read('apps/web/server/utils/finance-real.ts')
    has('apps/web/server/utils/finance-real.ts', "scope.roles.includes('zone_admin')")
    has('apps/web/server/utils/finance-real.ts', 'positionalAccess?.treasurerModules')
    has('apps/web/server/utils/finance-real.ts', "role === 'zone_treasurer'")
    has('apps/web/server/utils/finance-real.ts', "role === 'area_treasurer'")
    const budgets = read('apps/web/components/FinanceRealBudgets.vue')
    has(
      'apps/web/components/FinanceRealBudgets.vue',
      'useBranchOptions({\n  finance: true,\n})',
    )
    const opts = read('apps/web/composables/useBranchOptions.ts')
    has('apps/web/composables/useBranchOptions.ts', '/api/finance/scope-options')
    has('apps/web/composables/useBranchOptions.ts', 'zoneOptions')
    has('apps/web/composables/useBranchOptions.ts', 'areaOptions')
  })
})
