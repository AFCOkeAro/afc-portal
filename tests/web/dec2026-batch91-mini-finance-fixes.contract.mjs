import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 91 — Telegram finance menu, formula tab and export filenames', () => {
  it('shows Finance portal tiles for positional treasurer / member-only accounts', () => {
    const src = read('apps/web/server/utils/telegram-mini-sections.ts')
    has('apps/web/server/utils/telegram-mini-sections.ts', "key: 'portal-finance'")
    has(
      'apps/web/server/utils/telegram-mini-sections.ts',
      "webPortalSectionTiles(access, 'finance')",
    )
    assert.match(src, /if \(memberOnlyAccount\) \{[\s\S]*?portal-finance/)
  })

  it('routes the Current formula tab to the formula page instead of the allowances alert', () => {
    const hub = read('apps/web/pages/finance/index.vue')
    has('apps/web/pages/finance/index.vue', 'function selectFinanceTab')
    has('apps/web/pages/finance/index.vue', "if (next === 'formulas')")
    has('apps/web/pages/finance/index.vue', "void navigateTo('/finance/formulas')")
    has(
      'apps/web/pages/finance/index.vue',
      '<FinanceHubTabs :active="tab" @select="selectFinanceTab" />',
    )
    has('apps/web/pages/finance/index.vue', 'v-else-if="tab === \'allowances\'"')
    has('apps/web/pages/finance/index.vue', '<FinanceRealDashboard v-else />')
    has('apps/web/pages/finance/formulas.vue', "if (tab === 'formulas') return")
  })

  it('gives the statement and summary downloads distinct filenames', () => {
    const statement = read(
      'apps/web/server/api/finance/monthly-summaries/export.xlsx.get.ts',
    )
    const summary = read(
      'apps/web/server/api/finance/monthly-summaries/export-summary.xlsx.get.ts',
    )
    assert.match(statement, /monthly-financial-statement-\$\{scopeType\}/)
    assert.match(summary, /monthly-financial-summary-\$\{scopeType\}/)
    assert.notEqual(
      /const filename = `([^`]+)`/.exec(statement)?.[1],
      /const filename = `([^`]+)`/.exec(summary)?.[1],
    )
  })
})
