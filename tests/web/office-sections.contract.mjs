/**
 * AFC-838 / restructure contract — Church Office + Finance placement.
 *
 * The Office Admin section is Church Office. Under the 2026 restructure the
 * Family group folds into Church Office: marriage and funerals stay single
 * entries there, while monetary entries stay under Finance.
 *
 * Run: node --test tests/web/office-sections.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const NAV = 'apps/web/utils/navigation.ts'
const MARRIAGE_HUB = 'apps/web/pages/marriage/index.vue'

function groupOf(src, to) {
  const needle = `to: '${to}',`
  let from = 0
  for (;;) {
    const at = src.indexOf(needle, from)
    assert.ok(at !== -1, `${to} is still a nav target`)
    const slice = src.slice(at, at + 400)
    const m = slice.match(/group: '([a-z_]+)'/)
    if (m) return m[1]
    from = at + needle.length
  }
}

describe('AFC-838 office sections + restructure', () => {
  it('reports Church Office and Finance, with Family folded into Church Office', () => {
    const src = codeOf(NAV)
    assert.match(src, /label: 'Church Office'/)
    assert.doesNotMatch(src, /Office Admin/)
    assert.doesNotMatch(src, /key: 'family'/)
    assert.match(src, /key: 'finance'/)
  })

  it('marriage and funerals are single entries under Church Office', () => {
    const src = codeOf(NAV)
    assert.equal(groupOf(src, '/marriage'), 'office')
    assert.equal(groupOf(src, '/funerals'), 'office')
    assert.doesNotMatch(src, /label: 'Marriage pipeline'/)
    assert.doesNotMatch(src, /label: 'Marriage report'/)
    assert.doesNotMatch(src, /to: '\/marriage-cases'/)
  })

  it('monetary entries live under Finance', () => {
    const src = codeOf(NAV)
    assert.equal(groupOf(src, '/finance/records'), 'finance')
    assert.equal(groupOf(src, '/finance/formulas'), 'finance')
    assert.equal(groupOf(src, '/finance/returns'), 'finance')
    assert.equal(groupOf(src, '/finance/summary'), 'finance')
    assert.equal(groupOf(src, '/finance/event-finance'), 'finance')
    assert.equal(groupOf(src, '/transfers'), 'office')
  })

  it('capability gates travel with their entries', () => {
    const src = codeOf(NAV)
    assert.match(src, /requires: \['marriage_matters', 'read'\]/)
    assert.match(
      codeOf(MARRIAGE_HUB),
      /can\(COLLECTIONS\.marriageCases/,
      'marriage_cases read gate on the hub tabs',
    )
    assert.match(src, /requires: \['branch_financial_records', 'read'\]/)
    assert.match(src, /requires: \['transfers', 'read'\]/)
  })
})
