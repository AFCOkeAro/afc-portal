/**
 * AFC-1476 Dec 2026 batch 136 contract:
 * - The portal distinguishes gross spent from net actual: Money overview adds
 *   Gross spent, Departmental returns and a prominent Net actual card, and
 *   Budget vs actual shows Gross spent, Returns and Net actual columns.
 * - Overview boxes use distinct colour tones for income, budget, expenses,
 *   returns, net actual, balance, retirement and excess.
 * - Inline finance row Edit / Void / Delete actions are icon-only with
 *   accessible labels and tooltips instead of visible text labels.
 *
 * Run: node --test tests/web/dec2026-batch136-finance-clarity.contract.mjs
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
    .replace(/\/\/.*\n?/g, '')

const STAFF_PAGE = 'apps/web/pages/events/[id].vue'
const ORG_PAGE = 'apps/web/pages/organiser/events/[id].vue'

describe('gross spent vs net actual', () => {
  const src = codeOf(STAFF_PAGE)

  it('computes net actual as gross spent less departmental returns', () => {
    assert.match(
      src,
      /const netActualTotal = computed\(\(\) => spentTotal\.value - departmentalReturnTotal\.value\)/,
    )
    assert.match(src, /grossActual: number/)
    assert.match(src, /budgetTotals\.grossActual/)
    assert.match(src, /budgetTotals\.returned/)
  })

  it('shows gross spent, returns and a prominent net actual in Money overview', () => {
    const overview = src.slice(
      src.indexOf('id="finance-overview"'),
      src.indexOf('id="income-ledger"'),
    )
    assert.match(overview, /Gross spent/)
    assert.match(overview, /Departmental returns/)
    assert.match(overview, /Net actual \(gross spent − returns\)/)
    assert.match(overview, /formatMoney\(netActualTotal\)/)
    assert.match(
      overview,
      /Gross spent is every recorded expense\. Net actual subtracts departmental\s+returns/,
    )
  })

  it('uses distinct colour tones for the finance boxes', () => {
    const overview = src.slice(
      src.indexOf('id="finance-overview"'),
      src.indexOf('id="income-ledger"'),
    )
    for (const tone of [
      'bg-emerald-50',
      'bg-indigo-50',
      'bg-rose-50',
      'bg-cyan-50',
      'bg-violet-100',
      'bg-sky-50',
      'bg-teal-50',
      'bg-amber-50',
    ]) {
      assert.match(overview, new RegExp(tone), `overview uses ${tone}`)
    }
  })

  it('Budget vs actual separates gross spent, returns and net actual', () => {
    const budgetStart = src.indexOf('id="budget-vs-actual"')
    const section = src.slice(
      budgetStart,
      src.indexOf('</UCard>', budgetStart) + '</UCard>'.length,
    )
    assert.match(section, /Gross spent/)
    assert.match(section, /Returns/)
    assert.match(section, /Net actual/)
    assert.match(section, /line\.grossActual\.toFixed\(2\)/)
    assert.match(section, /line\.returned > 0/)
    assert.match(section, /line\.actual\.toFixed\(2\)/)
    assert.match(section, /budgetTotals\.grossActual\.toFixed\(2\)/)
    assert.match(section, /budgetTotals\.returned > 0/)
  })

  it('labels the expenses ledger total as gross and points to net actual', () => {
    assert.match(src, /Gross expenses total/)
    assert.match(
      src,
      /Gross expenses total is the sum of recorded spend\. Departmental returns and\s+net actual are shown in Money overview and Budget vs actual\./,
    )
  })

  it('surfaces net actual in combined report and summary KPI cards', () => {
    assert.match(src, /gross spent \$\{formatMoney\(spentTotal\.value\)\}/)
    assert.match(src, /net actual \$\{formatMoney\(netActualTotal\.value\)\}/)
    const summary = src.slice(
      src.indexOf('id="event-summary-kpis"'),
      src.indexOf('id="event-summary-kpis"') + 5000,
    )
    assert.match(summary, /Gross spent/)
    assert.match(summary, /Net actual/)
    assert.match(summary, /formatMoney\(netActualTotal\)/)
  })
})

describe('finance row actions are icon-only', () => {
  const staff = codeOf(STAFF_PAGE)
  const financeTables = staff.slice(
    staff.indexOf('id="income-ledger"'),
    staff.indexOf('id="budget-vs-actual"'),
  )

  it('staff income, retired excess, returns, allocations and expenses actions have no text labels', () => {
    assert.doesNotMatch(financeTables, /label="Edit"/)
    assert.doesNotMatch(financeTables, /label="Void"/)
    assert.doesNotMatch(financeTables, /label="Delete"/)
    assert.match(financeTables, /title="Edit income"/)
    assert.match(financeTables, /title="Void income"/)
    assert.match(financeTables, /title="Edit retirement"/)
    assert.match(financeTables, /title="Delete retirement"/)
    assert.match(financeTables, /title="Edit departmental return"/)
    assert.match(financeTables, /title="Delete departmental return"/)
    assert.match(financeTables, /title="Edit released funds"/)
    assert.match(staff, /title="Edit expense"/)
  })

  it('organiser finance actions are icon-only too', () => {
    const org = codeOf(ORG_PAGE)
    assert.doesNotMatch(org, /label="Edit"/)
    assert.doesNotMatch(org, /label="Void"/)
    assert.doesNotMatch(org, /label="Delete"/)
    assert.match(org, /title="Edit income"/)
    assert.match(org, /title="Void income"/)
    assert.match(org, /Gross spent/)
  })
})
