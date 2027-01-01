/**
 * Batch 81 contract — Phase 4 Telegram visibility parity, guides and broader
 * test coverage around the new Finance navigation.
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

describe('batch 81 — Phase 4 Telegram parity with the web sidebar', () => {
  const mini = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
  const nav = codeOf('apps/web/utils/navigation.ts')

  it('skips sidebar-hidden navigation entries when building Telegram tiles', () => {
    assert.match(mini, /item\.inSidebar === false/)
    assert.match(mini, /TELEGRAM_HIDDEN_PORTAL_PATHS/)
    assert.match(
      mini,
      /if \(item\.inSidebar === false && !hiddenAllowed\.has\(item\.to\)\) continue/,
    )
    assert.match(
      mini,
      /if \(item\.group !== 'youth' \|\| item\.inSidebar === false \|\| seen\.has\(item\.to\)\) continue/,
    )
  })

  it('mirrors visible finance tabs while keeping legacy simplified entries hidden', () => {
    for (const visible of [
      "label: 'Weekly remittances'",
      "to: '/finance?tab=weekly'",
      "label: 'Monthly financial summary'",
      "to: '/finance?tab=statements'",
      "label: 'Budgets'",
      "to: '/finance?tab=budgets'",
      "label: 'Chart of accounts'",
      "to: '/finance?tab=chart'",
    ]) {
      assert.ok(nav.includes(visible), `${visible} present in NAVIGATION`)
    }
    assert.match(nav, /label: 'Legacy records'[\s\S]*?inSidebar: false/)
    assert.match(nav, /label: 'Legacy returns'[\s\S]*?inSidebar: false/)
    assert.match(nav, /label: 'Legacy summary'[\s\S]*?inSidebar: false/)
    assert.match(mini, /webPortalSectionTiles/)
    assert.match(mini, /NAVIGATION_GROUPS/)
  })
})

describe('batch 81 — Phase 4 guides and broader verification surface', () => {
  it('ships finance and restructure guides', () => {
    for (const rel of [
      'docs/finance-module-guide.md',
      'docs/restructure-programme-guide.md',
    ]) {
      assert.ok(existsSync(path.join(root, rel)), `${rel} exists`)
      const doc = read(rel)
      assert.ok(doc.length > 500, `${rel} has substantive guidance`)
    }
    const financeGuide = read('docs/finance-module-guide.md')
    assert.match(financeGuide, /Weekly remittances/)
    assert.match(financeGuide, /weca-2026-01/)
    assert.match(financeGuide, /reconciliation\.legacy/)
    const phaseGuide = read('docs/restructure-programme-guide.md')
    assert.match(phaseGuide, /Phase 4 — Telegram parity, guides and broader tests/)
    assert.match(phaseGuide, /inSidebar: false/)
  })

  it('keeps the finance DB suite and batch contracts in place', () => {
    for (const rel of [
      'tests/db/201_finance_real_module.sql',
      'tests/web/dec2026-batch80.contract.mjs',
      'services/directus/schema/migrations/20261223_0275_finance_real_module.sql',
      'services/directus/schema/migrations/rollback/20261223_0275_finance_real_module.down.sql',
    ]) {
      assert.ok(existsSync(path.join(root, rel)), `${rel} exists`)
    }
    const suite = read('tests/db/201_finance_real_module.sql')
    assert.match(suite, /confirmed simplified record migrates into a monthly statement/)
    assert.match(suite, /rollback keeps the legacy finance tables intact/)
  })
})
