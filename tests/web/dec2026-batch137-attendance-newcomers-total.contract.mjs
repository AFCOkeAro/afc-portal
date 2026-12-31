/**
 * AFC-1476 Dec 2026 batch 137 contract:
 * - Newcomer count rows on an attendance session are reported separately and
 *   must not increase the parent service or total attendance in the summary.
 * - This matches the weekly capture/save totals, which already exclude
 *   category "newcomers".
 *
 * Run: node --test tests/web/dec2026-batch137-attendance-newcomers-total.contract.mjs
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

describe('summary service totals exclude newcomer counts', () => {
  it('drops category newcomers from the service total reduce', () => {
    const src = codeOf('apps/web/server/utils/attendance-summary.ts')
    assert.match(src, /row\.category === 'newcomers' \? sum : sum \+ rowTotal\(row\)/)
    assert.match(
      src,
      /const newcomerRows = services\.reduce\(/,
      'newcomers are still counted separately',
    )
  })

  it('matches weekly capture and save behaviour', () => {
    const weekly = codeOf('apps/web/pages/attendance/weekly/index.vue')
    const save = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(weekly, /filter\(\(r\) => r\.category !== 'newcomers'\)/)
    assert.match(
      save,
      /row\.category === 'newcomers' \? rowSum : rowSum \+ rowTotal\(row\)/,
    )
  })
})
