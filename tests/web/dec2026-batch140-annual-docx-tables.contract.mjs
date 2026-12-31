/**
 * AFC-1476 Dec 2026 batch 140 contract:
 * - Yearly Report DOCX uses merged year header groups with peak attendance.
 * - Special programmes, Bible Study centres, Conference Centre, blessings
 *   breakdown by services/special programmes and the financial report each
 *   have their own DOCX tables.
 * - Bible Study centres and conference breakdowns carry scoped annual-report
 *   data; financial rows are gated by finance read permission.
 *
 * Run: node --test tests/web/dec2026-batch140-annual-docx-tables.contract.mjs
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

describe('annual DOCX grouped tables and breakdowns', () => {
  const exportSrc = codeOf('apps/web/server/api/reports/annual-export.get.ts')
  const writer = codeOf('apps/web/server/utils/simple-documents.ts')
  const engine = codeOf('apps/web/server/utils/annual-report.ts')

  it('writes merged header cells and vertical merges in Word tables', () => {
    assert.match(writer, /interface ReportDocumentHeaderCell/)
    assert.match(writer, /headerRows\?: ReportDocumentHeaderCell\[\]\[\]/)
    assert.match(writer, /<w:gridSpan w:val=/)
    assert.match(writer, /<w:vMerge w:val="restart"\/>/)
    assert.match(writer, /<w:vMerge\/>/)
    assert.match(writer, /function docxHeaderRows/)
  })

  it('groups attendance by year and includes current and prior peak', () => {
    assert.match(exportSrc, /function comparisonHeaderRows/)
    assert.match(exportSrc, /function comparisonHeaders/)
    assert.match(exportSrc, /headerRows: comparisonHeaderRows\(/)
    assert.match(exportSrc, /n\(row\.current\.peak\)/)
    assert.match(exportSrc, /n\(row\.prior\.peak\)/)
    assert.match(exportSrc, /row\.key !== 'bible_study'/)
    assert.match(exportSrc, /row\.key !== 'conference_centre'/)
    assert.match(exportSrc, /!row\.key\.startsWith\('special:'\)/)
  })

  it('ships separate DOCX tables for programmes, centres, conference, blessings and finance', () => {
    assert.match(exportSrc, /heading: 'Special programmes'/)
    assert.match(exportSrc, /heading: `Special programme schedule — \$\{currentLabel\}`/)
    assert.match(exportSrc, /headers: \['Date held', 'Branch', 'Programme'/)
    assert.match(exportSrc, /heading: 'Bible Study attendance by centre'/)
    assert.match(exportSrc, /report\.bibleStudyCentres\.map/)
    assert.match(exportSrc, /heading: 'Conference Centre attendance'/)
    assert.match(exportSrc, /report\.conferenceCentre\.map/)
    assert.match(
      exportSrc,
      /heading: 'Blessings breakdown — services and special programmes'/,
    )
    assert.match(exportSrc, /bb\.current\.services/)
    assert.match(exportSrc, /bb\.current\.specialPrograms/)
    assert.match(exportSrc, /heading: 'Financial report'/)
    assert.match(exportSrc, /finance\.months\.map/)
    assert.match(exportSrc, /finance\.current\.income/)
  })

  it('builds Bible Study centre, conference, blessing-source and finance data', () => {
    assert.match(engine, /bible_study_centres/)
    assert.match(engine, /bibleStudyCentres: AnnualCentreRow\[\]/)
    assert.match(engine, /conferenceCentre: AnnualConferenceRow\[\]/)
    assert.match(engine, /blessingsBreakdown:/)
    assert.match(engine, /source: 'services' \| 'specialPrograms'/)
    assert.match(engine, /financials: AnnualFinancialReport \| null/)
    assert.match(engine, /branch_financial_records/)
    assert.match(engine, /can\(scope, 'branch_financial_records', 'read'\)/)
  })
})
