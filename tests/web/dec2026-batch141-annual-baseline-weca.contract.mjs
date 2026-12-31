/**
 * AFC-1476 Dec 2026 batch 141 contract:
 * - Aggregate attendance uses Adult Devotional Service as the calculation
 *   baseline (unless a service filter overrides it).
 * - Quarter and month tables show peak attendance in DOCX and UI.
 * - The yearly financial report includes WECA remittance (total due).
 *
 * Run: node --test tests/web/dec2026-batch141-annual-baseline-weca.contract.mjs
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

describe('annual report baseline, peaks and WECA remittance', () => {
  const engine = codeOf('apps/web/server/utils/annual-report.ts')
  const exportSrc = codeOf('apps/web/server/api/reports/annual-export.get.ts')
  const workspace = codeOf('apps/web/components/AnnualReportWorkspace.vue')

  it('uses Adult Devotional Service as the aggregate attendance baseline', () => {
    assert.match(engine, /const BASELINE_SERVICE_KEY = 'devotional_adults'/)
    assert.match(
      engine,
      /const baselineServiceKey = selectedService \|\| BASELINE_SERVICE_KEY/,
    )
    assert.match(
      engine,
      /const effectiveRecords = attendanceRecords\.filter\(\s*\(r\) => r\.serviceKey === baselineServiceKey/,
    )
    assert.match(
      engine,
      /baseline: \{ key: baselineServiceKey, label: baselineServiceLabel \}/,
    )
    assert.match(
      exportSrc,
      /Aggregate attendance uses \$\{report\.baseline\.label\} as the calculation baseline/,
    )
    assert.match(
      workspace,
      /Attendance calculation baseline: \{\{ report\.baseline\.label \}\}/,
    )
  })

  it('shows peak attendance in quarter and month tables', () => {
    for (const name of ['quarterTable', 'monthTable']) {
      const start = exportSrc.indexOf(`const ${name}`)
      assert.ok(start >= 0, `${name} missing`)
      const block = exportSrc.slice(start, start + 1400)
      assert.match(block, /'Peak'/)
      assert.match(block, /n\(row\.current\.attendance\.peak\)/)
    }
    assert.match(workspace, /q\.current\.attendance\.peak/)
    assert.match(workspace, /m\.current\.attendance\.peak/)
  })

  it('loads WECA returns and includes WECA remittance in financial tables', () => {
    assert.match(engine, /wecaRemittance: number/)
    assert.match(engine, /readAll<WecaReturnRow>|adminReadAll<WecaReturnRow>/)
    assert.match(engine, /'weca_returns'/)
    assert.match(engine, /amounts\.wecaRemittance \+= num\(row\.total_due\)/)
    assert.match(exportSrc, /'WECA remittance'/)
    assert.match(exportSrc, /finance\.current\.wecaRemittance/)
    assert.match(exportSrc, /row\.current\.wecaRemittance/)
  })
})
