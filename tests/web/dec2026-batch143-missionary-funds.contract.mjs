/**
 * AFC-1476 Dec 2026 batch 143 contract:
 * - Financial report uses Missionary Funds (10%/20% MF) per branch/month from
 *   WECA returns' computed_mf, not the total WECA remittance.
 *
 * Run: node --test tests/web/dec2026-batch143-missionary-funds.contract.mjs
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

describe('Missionary Funds in annual financial report', () => {
  const engine = codeOf('apps/web/server/utils/annual-report.ts')
  const exportSrc = codeOf('apps/web/server/api/reports/annual-export.get.ts')

  it('reads computed_mf per branch/month from WECA returns', () => {
    assert.match(engine, /computed_mf\?: number \| string \| null/)
    assert.match(
      engine,
      /['"]financial_record['"], ['"]branch['"], ['"]period['"], ['"]computed_mf['"]/,
    )
    assert.match(engine, /amounts\.missionaryFunds \+= num\(row\.computed_mf\)/)
    assert.doesNotMatch(engine, /amounts\.missionaryFunds \+= num\(row\.total_due\)/)
  })

  it('labels the financial table column Missionary Funds', () => {
    assert.match(exportSrc, /'Missionary Funds'/)
    assert.match(exportSrc, /finance\.current\.missionaryFunds/)
    assert.match(exportSrc, /row\.current\.missionaryFunds/)
    assert.match(exportSrc, /10%\/20% MF per branch each month/)
    assert.doesNotMatch(exportSrc, /WECA remittance/i)
  })
})
