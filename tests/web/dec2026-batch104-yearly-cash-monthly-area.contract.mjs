import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(path.join(root, 'apps/web/server/utils/finance-xlsx.ts'), 'utf8')

describe('batch 104 — yearly withdrawal cash fill and monthly area header/colour', () => {
  it('shades the yearly Bank withdrawal cash formula like the rest of the cash column', () => {
    const start = src.indexOf('if (bankWithdrawal) {')
    assert.ok(start >= 0)
    const block = src.slice(start, start + 650)
    assert.match(
      block,
      /cells\[cashCol - 1\] = formulaCell\(\s*`=-\$\{bankLetter\}\$\{rowNo\}`,\s*round2\(-value\.bank\),\s*inputStyle,/,
    )
    assert.ok(src.includes("const fillInput = 'FFFFF2CC'"))
  })

  it('shows the area name in C4 for every monthly statement sheet', () => {
    assert.match(
      src,
      /scopeName: row\.scope_name,\s*branchAreaName: areaDisplay \|\| row\.zone_name \|\| ''/,
    )
    assert.match(
      src,
      /scopeName: row\.scope_name,\s*branchAreaName:\s*areaDisplay \|\| args\.branchNames\?\.get\(row\.scope_id\) \|\| row\.zone_name \|\| ''/,
    )
    assert.match(
      src,
      /branchAreaName: areaDisplay \|\| cleanAreaName\(consolidated\.scope_name\)/,
    )
  })

  it('keeps the light total fill on column F and the E100-102 bank block', () => {
    assert.ok(src.includes("const totalFill = 'FFE5DFEC'"))
    const totalStyle = src.indexOf(
      'const totalStyle = line.bold ? boldNumberStyle : totalNumberStyle',
    )
    assert.ok(totalStyle >= 0)
    const addLine = src.slice(
      src.indexOf('const addStatementLine ='),
      src.indexOf('const pushSectionTotal ='),
    )
    assert.ok(addLine.includes('total,\n        totalStyle,'))
    const bankBlockStart = src.indexOf(
      'const configuredAccounts = summary.bank_accounts ?? []',
    )
    assert.ok(bankBlockStart >= 0)
    const bankBlock = src.slice(bankBlockStart, bankBlockStart + 4200)
    assert.ok(bankBlock.includes('numFmt: moneyFmt,\n            fill: totalFill,'))
    assert.ok(bankBlock.includes('numFmt: moneyFmt,\n        fill: totalFill,'))
    assert.ok(
      bankBlock.includes(
        "fill: totalFill,\n        border: { bottom: borderSide('medium') }",
      ),
    )
  })
})
