import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(
  path.join(root, 'apps/web/components/FinanceRealStatements.vue'),
  'utf8',
)

describe('batch 103 — compact monthly/yearly statement and summary download buttons', () => {
  it('uses concise monthly/yearly labels with download icons and handlers', () => {
    for (const label of [
      'Monthly Statement',
      'Monthly Summary',
      'Yearly Summary',
      'Yearly Statement',
    ]) {
      assert.ok(src.includes(`label="${label}"`), `includes ${label}`)
    }
    assert.match(
      src,
      /label="Monthly Statement"\s+icon="i-lucide-download"\s+:disabled="rows\.length === 0"\s+@click="downloadWorkbook"/,
    )
    assert.match(
      src,
      /label="Monthly Summary"\s+icon="i-lucide-download"\s+color="neutral"\s+variant="outline"\s+:disabled="rows\.length === 0"\s+@click="downloadSummaryWorkbook"/,
    )
    assert.match(
      src,
      /label="Yearly Summary"\s+icon="i-lucide-download"\s+color="neutral"\s+variant="outline"\s+:disabled="!year"\s+@click="downloadYearlySummaryWorkbook"/,
    )
    assert.match(
      src,
      /label="Yearly Statement"\s+icon="i-lucide-download"\s+color="neutral"\s+variant="outline"\s+:disabled="!year"\s+@click="downloadYearlyStatementWorkbook"/,
    )
    assert.ok(!src.includes('Download monthly statement XLSX'))
    assert.ok(!src.includes('Download monthly summary XLSX'))
    assert.ok(!src.includes('Download yearly consolidated summary XLSX'))
    assert.ok(!src.includes('Download yearly consolidated statement XLSX'))
  })
})
