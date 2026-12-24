import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 100 — monthly summary finishing alignment, wrap and area profile', () => {
  it('wraps zone cells and aligns summary amounts right', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', "isZoneFirst ? zone : ''")
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "summaryTextStyle(\n            13,\n            true,\n            rowBorder('medium', 'thin'),\n            undefined,\n            'center',\n            undefined,\n            true,\n          )",
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "summaryTextStyle(12, bold, summaryBoxBorder(), 'right', 'center', '#,##0.00')",
    )
  })

  it('aligns Overseer and Treasurer names left from the area profile and stamps the download date', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', 'signatureNameStyle')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "summaryTextStyle(12, bold, undefined, 'left', undefined)",
    )
    has('apps/web/server/utils/finance-xlsx.ts', 'options.overseerName')
    has('apps/web/server/utils/finance-xlsx.ts', 'options.treasurerName')
    has('apps/web/server/utils/finance-xlsx.ts', 'signatureDate')
    has('apps/web/server/utils/finance-xlsx.ts', "timeZone: 'Africa/Lagos'")
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'Date……………………………………..……….. ${signatureDate}',
    )
  })

  it('uses uppercase AREA / MONTH / YEAR labels with the Lagos North area profile', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      '`AREA: ${String(displayArea).toUpperCase()}`',
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      '`MONTH: ${monthName(month).toUpperCase()}`',
    )
    has('apps/web/server/utils/finance-xlsx.ts', '`YEAR: ${year}`')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "cleanAreaName(areaName) || cleanAreaName(options.scopeName) || 'Lagos North'",
    )
    has(
      'apps/web/server/utils/finance-profile.ts',
      "areas.find((row) => /lagos\\s+north/i.test(String(row.name ?? '')))",
    )
  })
})
