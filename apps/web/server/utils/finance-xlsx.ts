import type { WecaFormulaRules } from '@afc/shared/weca'
import type { MonthlySummary, SummaryLine } from './finance-summary'
import {
  buildXlsx,
  type XlsxCellObject,
  type XlsxCellValue,
  type XlsxSheet,
  type XlsxStyle,
} from './xlsx'

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const STATEMENT_ZERO_FMT = '_(* #,##0_);_(* \\(#,##0\\);_(* "-"??_);_(@_)'
const BRANCH_MONEY_FMT = '#,##0.00;[Red]\\(#,##0.00\\);"-";@'
const SUMMARY_ATT_FMT = '_-* #,##0_-;\\-* #,##0_-;_-* "-"??_-;_-@'
const SUMMARY_MONEY_FMT = '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@'

function cleanAreaName(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+Area$/i, '')
    .trim()
}

function round2(value: unknown): number {
  const number = Number(value ?? 0)
  if (!Number.isFinite(number)) return 0
  return Math.round((number + Number.EPSILON) * 100) / 100
}

function monthLabel(month: string): string {
  const [year, monthNo] = month.split('-').map(Number)
  return new Date(Date.UTC(year!, monthNo! - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function monthName(month: string): string {
  const [, monthNo] = month.split('-').map(Number)
  return MONTH_NAMES[(monthNo ?? 1) - 1] ?? month
}

function shortMonthLabel(month: string): string {
  const [year, monthNo] = month.split('-').map(Number)
  return new Date(Date.UTC(year!, monthNo! - 1, 1)).toLocaleString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function uniqueSheetName(raw: string, used: Set<string>): string {
  let base = String(raw || 'Sheet')
    .replaceAll('[', ' ')
    .replaceAll(']', ' ')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31)
  if (!base) base = 'Sheet'
  let name = base
  let index = 2
  while (used.has(name.toLowerCase())) {
    const suffix = ` (${index})`
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`
    index += 1
  }
  used.add(name.toLowerCase())
  return name
}

function borderSide(style: 'thin' | 'medium' = 'thin') {
  return { style, color: 'FF000000' }
}

function thinBorder(style: 'thin' | 'medium' = 'thin'): NonNullable<XlsxStyle['border']> {
  const side = borderSide(style)
  return { left: side, right: side, top: side, bottom: side }
}

function sideBorder(options: {
  left?: 'thin' | 'medium' | 'none'
  right?: 'thin' | 'medium' | 'none'
  top?: 'thin' | 'medium' | 'none'
  bottom?: 'thin' | 'medium' | 'none'
}): NonNullable<XlsxStyle['border']> {
  const make = (value: 'thin' | 'medium' | 'none' | undefined) =>
    !value || value === 'none' ? undefined : borderSide(value)
  return {
    left: make(options.left),
    right: make(options.right),
    top: make(options.top),
    bottom: make(options.bottom),
  }
}

function cellStyle(options: {
  font?: XlsxStyle['font']
  bold?: boolean
  numFmt?: string
  border?: XlsxStyle['border']
  horizontal?: NonNullable<XlsxStyle['alignment']>['horizontal']
  vertical?: NonNullable<XlsxStyle['alignment']>['vertical']
  wrapText?: boolean
  fill?: string | null
}): XlsxStyle {
  const style: XlsxStyle = {
    font: options.font ?? {
      name: 'Ebrima',
      size: 10,
      bold: options.bold === true,
      color: 'FF000000',
    },
    numFmt: options.numFmt,
    border: options.border,
    alignment:
      options.horizontal || options.vertical || options.wrapText
        ? {
            horizontal: options.horizontal,
            vertical: options.vertical,
            wrapText: options.wrapText,
          }
        : undefined,
    fill: options.fill ?? undefined,
  }
  return style
}

function valueCell(
  value: string | number | null | undefined,
  style?: XlsxStyle,
): XlsxCellObject {
  return { value, style }
}

function blankCell(style?: XlsxStyle): XlsxCellObject {
  return { value: null, style }
}

function formulaCell(
  formula: string,
  value: number | string | null,
  style?: XlsxStyle,
): XlsxCellObject {
  return { formula, value, style }
}

function lineValue(line: SummaryLine | undefined): [number, number, number] {
  if (!line) return [0, 0, 0]
  return [round2(line.bank), round2(line.cash), round2(line.total)]
}

const SECTION_TITLES: Record<string, string> = {
  capital: 'CAPITAL EXPENDITURE CASH OUTFLOW',
  programme: 'PROGRAMME EXPENDITURE OUTFLOW',
  recurrent: 'REVENUE EXPENDITURE OUTFLOW ',
  remittance: 'REMITTANCES',
}

function statementLines(summary: MonthlySummary, sections: string[]): SummaryLine[] {
  return summary.lines
    .filter((line) => sections.includes(line.section))
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
}

function isFundTransferLine(line: SummaryLine): boolean {
  const name = line.name.toLowerCase()
  return name.includes('bank withdrawal') || name.includes('cash lodgement')
}

function formatBandMoney(value: number): string {
  return `N${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
}

function percentLabel(rate: number): string {
  return `${Number((rate * 100).toFixed(4))}%`
}

function numberLiteral(value: number): string {
  return String(Number(value.toFixed(6)))
}

function buildStatementSheet(
  summary: MonthlySummary,
  context: { scopeName: string; branchAreaName?: string; year: string },
): XlsxSheet {
  const isArea = summary.scope_type === 'area'
  const title = isArea
    ? 'AREA MONTHLY FINANCIAL STATEMENT'
    : 'BRANCH MONTHLY FINANCIAL STATEMENT'
  const label = isArea ? 'AREA' : 'BRANCH'
  const moneyFmt = isArea ? STATEMENT_ZERO_FMT : BRANCH_MONEY_FMT
  const totalFill = 'FFE5DFEC'
  // Keep style creation explicit; Ebrima 10 is the workbook template font.
  const titleCellStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
    horizontal: 'center',
  })
  const labelStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
  })
  const sectionStyle = (align: 'center' | undefined, horizontalText = false) =>
    cellStyle({
      font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      numFmt: horizontalText ? moneyFmt : undefined,
      border: thinBorder('thin'),
      horizontal: align,
    })
  const lineTextStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, color: 'FF000000' },
    border: thinBorder('thin'),
  })
  const lineNumberStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, color: 'FF000000' },
    numFmt: moneyFmt,
    border: thinBorder('thin'),
  })
  const totalNumberStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, color: 'FF000000' },
    numFmt: moneyFmt,
    border: thinBorder('thin'),
    fill: totalFill,
  })
  const boldTextStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
    border: thinBorder('thin'),
  })
  const boldInputNumberStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
    numFmt: moneyFmt,
    border: thinBorder('thin'),
  })
  const boldNumberStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
    numFmt: moneyFmt,
    border: thinBorder('thin'),
    fill: totalFill,
  })
  const plainStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
  })
  const plainNormalStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, color: 'FF000000' },
  })

  const matrix: XlsxCellValue[][] = []
  const nextRow = () => matrix.length + 1
  const pushRow = (row: XlsxCellValue[]) => {
    matrix.push(row)
    return matrix.length
  }
  const pushBlankRow = () => pushRow([])
  const styledHeaderRow = (
    values: Array<string | null>,
    options?: { numericCols?: number[] },
  ) => {
    pushRow(
      values.map((value, index) => {
        const numeric = options?.numericCols?.includes(index + 1)
        return valueCell(
          value ?? '',
          cellStyle({
            font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
            numFmt: numeric ? moneyFmt : undefined,
            border: thinBorder('thin'),
            horizontal: index === 1 ? 'center' : undefined,
          }),
        )
      }),
    )
  }

  // Title block (merged C1:D1 and C2:D2 like the Treasury template).
  pushRow([
    blankCell(),
    blankCell(),
    valueCell('APOSTOLIC FAITH CHURCH WECA HQTS', titleCellStyle),
    blankCell(),
    blankCell(),
    blankCell(),
  ])
  pushRow([
    blankCell(),
    blankCell(),
    valueCell(title, titleCellStyle),
    blankCell(),
    blankCell(),
    blankCell(),
  ])
  const label3 = isArea ? 'AREA:' : 'BRANCH:'
  const label4 = isArea ? 'AREA HQ:' : 'AREA:'
  pushRow([
    blankCell(),
    valueCell(label3, labelStyle),
    valueCell(context.scopeName, plainNormalStyle),
    valueCell(
      isArea ? 'YEAR   ' : 'YEAR:',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
        numFmt: moneyFmt,
      }),
    ),
    valueCell(context.year, plainNormalStyle),
    blankCell(),
  ])
  pushRow([
    blankCell(),
    valueCell(label4, labelStyle),
    valueCell(context.branchAreaName ?? '', plainNormalStyle),
    valueCell(
      'MONTH:',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
        numFmt: moneyFmt,
      }),
    ),
    valueCell(monthLabel(summary.period_month), plainNormalStyle),
    blankCell(),
  ])
  styledHeaderRow(
    ['CODE/SAGE', 'CODE Q/B', 'DESCRIPTION', isArea ? 'BANK ' : 'BANK', 'CASH ', 'TOTAL'],
    { numericCols: [4, 5, 6] },
  )

  const pushSectionHeader = (letter: string, titleText: string) => {
    pushRow([
      valueCell(letter, sectionStyle('center')),
      valueCell(letter, sectionStyle('center')),
      valueCell(titleText, sectionStyle(undefined)),
      blankCell(sectionStyle(undefined, true)),
      blankCell(sectionStyle(undefined, true)),
      blankCell(sectionStyle(undefined, true)),
    ])
  }

  const addStatementLine = (line: {
    sage_code?: string | null
    qb_code?: string | null
    name: string
    bank: number
    cash: number
    bold?: boolean
  }) => {
    const rowNumber = nextRow()
    const bank = round2(line.bank)
    const cash = round2(line.cash)
    const total = round2(bank + cash)
    const textStyle = line.bold ? boldTextStyle : lineTextStyle
    const numberStyle = line.bold ? boldInputNumberStyle : lineNumberStyle
    const totalStyle = line.bold ? boldNumberStyle : totalNumberStyle
    pushRow([
      valueCell(line.sage_code ?? '', textStyle),
      valueCell(line.qb_code ?? '', textStyle),
      valueCell(line.name, textStyle),
      valueCell(bank, numberStyle),
      valueCell(cash, numberStyle),
      formulaCell(
        isArea ? `=+D${rowNumber}+E${rowNumber}` : `=D${rowNumber}+E${rowNumber}`,
        total,
        totalStyle,
      ),
    ])
    return rowNumber
  }

  const pushSectionTotal = (
    labelText: string,
    firstLineRow: number,
    lastLineRow: number,
    values: { bank: number; cash: number; total: number },
  ) => {
    const rowNumber = nextRow()
    const hasRange = lastLineRow >= firstLineRow
    const dFormula = hasRange ? `=SUM(D${firstLineRow}:D${lastLineRow})` : undefined
    const eFormula = hasRange ? `=SUM(E${firstLineRow}:E${lastLineRow})` : undefined
    const fFormula = hasRange
      ? isArea
        ? `=SUM(F${firstLineRow}:F${lastLineRow})`
        : `=D${rowNumber}+E${rowNumber}`
      : undefined
    pushRow([
      blankCell(boldTextStyle),
      blankCell(boldTextStyle),
      valueCell(labelText, boldTextStyle),
      dFormula
        ? formulaCell(dFormula, round2(values.bank), boldNumberStyle)
        : valueCell(round2(values.bank), boldNumberStyle),
      eFormula
        ? formulaCell(eFormula, round2(values.cash), boldNumberStyle)
        : valueCell(round2(values.cash), boldNumberStyle),
      fFormula
        ? formulaCell(fFormula, round2(values.total), boldNumberStyle)
        : valueCell(round2(values.total), boldNumberStyle),
    ])
    return rowNumber
  }

  // Section A — cash inflow.
  pushSectionHeader('A', 'CASH  INFLOW')
  addStatementLine({
    sage_code: '',
    qb_code: '',
    name: 'Balance Brought Forward ',
    bank: summary.totals.opening_bank,
    cash: summary.totals.opening_cash,
    bold: true,
  })
  const incomeLines = statementLines(summary, ['income'])
  const regularIncome = incomeLines.filter((line) => !isFundTransferLine(line))
  const fundTransferLines = incomeLines.filter(isFundTransferLine)
  let incomeBank = 0
  let incomeCash = 0
  for (const line of regularIncome) {
    const [bank, cash] = lineValue(line)
    incomeBank = round2(incomeBank + bank)
    incomeCash = round2(incomeCash + cash)
    addStatementLine({
      sage_code: line.sage_code,
      qb_code: line.qb_code,
      name: line.name,
      bank,
      cash,
    })
  }
  if (isArea) {
    const intercompany = statementLines(summary, ['intercompany'])
    if (intercompany.length > 0) {
      pushRow([
        blankCell(lineTextStyle),
        blankCell(lineTextStyle),
        valueCell('Inter-Company', boldTextStyle),
        blankCell(lineNumberStyle),
        blankCell(lineNumberStyle),
        blankCell(lineNumberStyle),
      ])
      for (const line of intercompany) {
        const [bank, cash] = lineValue(line)
        incomeBank = round2(incomeBank + bank)
        incomeCash = round2(incomeCash + cash)
        addStatementLine({
          sage_code: line.sage_code,
          qb_code: line.qb_code,
          name: line.name,
          bank,
          cash,
        })
      }
      pushBlankRow()
    }
  }
  if (fundTransferLines.length > 0) {
    pushRow([
      blankCell(lineTextStyle),
      blankCell(lineTextStyle),
      valueCell('Fund Transfers', boldTextStyle),
      blankCell(lineNumberStyle),
      blankCell(lineNumberStyle),
      blankCell(lineNumberStyle),
    ])
    for (const line of fundTransferLines) {
      const [bank, cash] = lineValue(line)
      incomeBank = round2(incomeBank + bank)
      incomeCash = round2(incomeCash + cash)
      addStatementLine({
        sage_code: line.sage_code,
        qb_code: line.qb_code,
        name: line.name,
        bank,
        cash,
      })
    }
  }
  const bankIn = round2(summary.totals.opening_bank + summary.totals.bank_inflow)
  const cashIn = round2(summary.totals.opening_cash + summary.totals.cash_inflow)
  const totalInflowRow = nextRow()
  pushRow([
    blankCell(boldTextStyle),
    blankCell(boldTextStyle),
    valueCell('TOTAL CASH INFLOW ', boldTextStyle),
    formulaCell(`=SUM(D6:D${totalInflowRow - 1})`, bankIn, boldNumberStyle),
    formulaCell(`=SUM(E6:E${totalInflowRow - 1})`, cashIn, boldNumberStyle),
    formulaCell(
      isArea
        ? `=SUM(F6:F${totalInflowRow - 1})`
        : `=D${totalInflowRow}+E${totalInflowRow}`,
      round2(bankIn + cashIn),
      boldNumberStyle,
    ),
  ])
  if (isArea) pushBlankRow()

  // Sections B/C/D — expenditure.
  const sectionTotals: Record<string, { row: number; first: number; last: number }> = {}
  for (const [letter, section] of [
    ['B', 'capital'],
    ['C', 'programme'],
    ['D', 'recurrent'],
  ] as const) {
    pushSectionHeader(letter, SECTION_TITLES[section]!)
    const lines = statementLines(summary, [section])
    const first = nextRow()
    let bankSum = 0
    let cashSum = 0
    for (const line of lines) {
      const [bank, cash] = lineValue(line)
      bankSum = round2(bankSum + bank)
      cashSum = round2(cashSum + cash)
      addStatementLine({
        sage_code: line.sage_code,
        qb_code: line.qb_code,
        name: line.name,
        bank,
        cash,
      })
    }
    const last = matrix.length
    const totalRow = pushSectionTotal(`TOTAL ${SECTION_TITLES[section]}`, first, last, {
      bank: bankSum,
      cash: cashSum,
      total: round2(bankSum + cashSum),
    })
    sectionTotals[section] = { row: totalRow, first, last }
    if (isArea) pushBlankRow()
  }

  // Section E — remittances.
  pushSectionHeader('E', SECTION_TITLES.remittance!)
  const remittanceLines = statementLines(summary, ['remittance'])
  const remFirst = nextRow()
  let remBank = 0
  let remCash = 0
  for (const line of remittanceLines) {
    const [bank, cash] = lineValue(line)
    remBank = round2(remBank + bank)
    remCash = round2(remCash + cash)
    addStatementLine({
      sage_code: line.sage_code,
      qb_code: line.qb_code,
      name: line.name,
      bank,
      cash,
    })
  }
  const remLast = matrix.length
  const totalRemRow = pushSectionTotal('TOTAL CASH REMITTANCE  ', remFirst, remLast, {
    bank: remBank,
    cash: remCash,
    total: round2(remBank + remCash),
  })
  // Recompute section totals from the source lines to keep formulas self-checking.
  const sectionSum = (section: string) =>
    statementLines(summary, [section]).reduce(
      (acc, line) => {
        const [bank, cash] = lineValue(line)
        return { bank: round2(acc.bank + bank), cash: round2(acc.cash + cash) }
      },
      { bank: 0, cash: 0 },
    )
  const cap = sectionSum('capital')
  const pro = sectionSum('programme')
  const rev = sectionSum('recurrent')
  const totalOutflowBank = round2(cap.bank + pro.bank + rev.bank + remBank)
  const totalOutflowCash = round2(cap.cash + pro.cash + rev.cash + remCash)
  const totalOutflow = round2(totalOutflowBank + totalOutflowCash)
  const totalOutflowRow = nextRow()
  pushRow([
    blankCell(boldTextStyle),
    blankCell(boldTextStyle),
    valueCell('TOTAL EXPENDITURE  OUTFLOW (B+C+D+ E) ', boldTextStyle),
    formulaCell(
      `=${
        isArea ? '+' : ''
      }D${sectionTotals.capital!.row}+D${sectionTotals.programme!.row}+D${sectionTotals.recurrent!.row}+D${totalRemRow}`,
      totalOutflowBank,
      boldNumberStyle,
    ),
    formulaCell(
      `=${
        isArea ? '+' : ''
      }E${sectionTotals.capital!.row}+E${sectionTotals.programme!.row}+E${sectionTotals.recurrent!.row}+E${totalRemRow}`,
      totalOutflowCash,
      boldNumberStyle,
    ),
    formulaCell(
      isArea
        ? `=+F${sectionTotals.capital!.row}+F${sectionTotals.programme!.row}+F${sectionTotals.recurrent!.row}+F${totalRemRow}`
        : `=D${totalOutflowRow}+E${totalOutflowRow}`,
      totalOutflow,
      boldNumberStyle,
    ),
  ])
  const closingBank = round2(bankIn - totalOutflowBank)
  const closingCash = round2(cashIn - totalOutflowCash)
  const closingRow = nextRow()
  pushRow([
    blankCell(boldTextStyle),
    blankCell(boldTextStyle),
    valueCell('BALANCE CARRIED FORWARD (A-(B+C+D+E)) ', boldTextStyle),
    formulaCell(
      `=${isArea ? '+' : ''}D${totalInflowRow}-D${totalOutflowRow}`,
      closingBank,
      boldNumberStyle,
    ),
    formulaCell(
      `=${isArea ? '+' : ''}E${totalInflowRow}-E${totalOutflowRow}`,
      closingCash,
      boldNumberStyle,
    ),
    formulaCell(
      isArea
        ? `=+F${totalInflowRow}-F${totalOutflowRow}`
        : `=D${closingRow}+E${closingRow}`,
      round2(closingBank + closingCash),
      boldNumberStyle,
    ),
  ])

  if (isArea) {
    pushBlankRow()
    pushBlankRow()
  }
  // Bank accounts and signatures — keep the exact template wording/spacing.
  pushRow([
    blankCell(),
    blankCell(),
    valueCell('                    COMPLETE THE SECTION MONTHLY ', plainStyle),
    blankCell(),
    blankCell(),
    blankCell(),
  ])
  pushRow([
    blankCell(),
    valueCell('BANK ACCOUNTS ', plainStyle),
    blankCell(),
    blankCell(),
    blankCell(),
    blankCell(),
  ])
  pushRow([
    blankCell(),
    valueCell(
      'Please list any current, deposit or savings accounts etc with account name and balance ',
      plainNormalStyle,
    ),
    blankCell(),
    blankCell(),
    blankCell(),
    blankCell(),
  ])
  pushRow([
    blankCell(),
    valueCell('NAME OF BANK ', plainNormalStyle),
    blankCell(),
    blankCell(),
    valueCell(
      'AMOUNT=N= ',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
        numFmt: moneyFmt,
      }),
    ),
    blankCell(),
  ])
  const configuredAccounts = summary.bank_accounts ?? []
  const accountStart = nextRow()
  if (configuredAccounts.length > 0) {
    configuredAccounts.forEach((account, index) => {
      const accountLabel = `${account.bank_name} — ${account.account_name}${account.account_number ? ` — A/C ${account.account_number}` : ''}`
      pushRow([
        blankCell(),
        valueCell(
          `${index + 1}) ${accountLabel}`,
          cellStyle({
            font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
          }),
        ),
        blankCell(),
        blankCell(),
        valueCell(
          round2(account.opening_balance ?? 0),
          cellStyle({
            font: { name: 'Ebrima', size: 10, color: 'FF000000' },
            numFmt: moneyFmt,
            fill: totalFill,
          }),
        ),
        blankCell(),
      ])
    })
  } else {
    pushRow([
      blankCell(),
      valueCell(
        'No branch bank account details configured in the portal',
        cellStyle({
          font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
        }),
      ),
      blankCell(),
      blankCell(),
      blankCell(
        cellStyle({
          font: { name: 'Ebrima', size: 10, color: 'FF000000' },
          numFmt: moneyFmt,
          fill: totalFill,
        }),
      ),
      blankCell(),
    ])
  }
  const cashInHandRow = nextRow()
  pushRow([
    blankCell(),
    valueCell(
      'CASH IN HAND…...................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    blankCell(),
    valueCell(
      round2(summary.totals.closing_cash),
      cellStyle({
        font: { name: 'Ebrima', size: 10, color: 'FF000000' },
        numFmt: moneyFmt,
        fill: totalFill,
      }),
    ),
    blankCell(),
  ])
  const bankAccountOpeningTotal = configuredAccounts.reduce(
    (total, account) => round2(total + round2(account.opening_balance ?? 0)),
    0,
  )
  pushRow([
    blankCell(),
    valueCell(
      'TOTAL BALANCE AVAILABLE ….....................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    blankCell(),
    formulaCell(
      `=SUM(E${accountStart}:E${cashInHandRow})`,
      round2(bankAccountOpeningTotal + round2(summary.totals.closing_cash)),
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
        numFmt: moneyFmt,
        fill: totalFill,
        border: { bottom: borderSide('medium') },
      }),
    ),
    blankCell(),
  ])
  pushBlankRow()
  pushRow([
    blankCell(),
    valueCell(
      'G. Sec/Treasurer…................................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    valueCell(
      'Branch Pastor….....….........................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    blankCell(),
  ])
  pushBlankRow()
  pushRow([
    blankCell(),
    valueCell(
      'Signature…...........................................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    valueCell(
      'Signature…........................................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    blankCell(),
  ])
  pushRow([
    blankCell(),
    valueCell(
      'Date…...................................................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    valueCell(
      'Date…................................................',
      cellStyle({
        font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
      }),
    ),
    blankCell(),
    blankCell(),
  ])
  const noteLines = isArea
    ? [
        '(To be prepared in duplicate immediately after the close of the month. Mail Original to',
        'WECA and retain the second copy in your file) ',
      ]
    : [
        '(To be prepared in triplicate immediately after the close of the month. Mail Original and   ',
        ' duplicate to your Area Headquarters and retain the third copy in your file) ',
      ]
  for (const note of noteLines) {
    pushRow([
      blankCell(),
      valueCell(
        note,
        cellStyle({
          font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
        }),
      ),
      blankCell(),
      blankCell(),
      blankCell(),
      blankCell(),
    ])
  }

  const lastRow = matrix.length
  const widths = isArea
    ? { 1: 15.29, 2: 14.57, 3: 41.86, 4: 17.14, 5: 16.71, 6: 19.29 }
    : { 1: 17.71, 2: 12.71, 3: 43.14, 4: 17.71, 5: 17.71, 6: 17.71 }
  return {
    name: label,
    matrix,
    widths,
    merges: ['C1:D1', 'C2:D2'],
    freezePane: undefined,
    showGridLines: false,
    tabColor: isArea ? 'FF00B050' : 'FFFF0000',
    printArea: `$A$1:$F$${lastRow}`,
    orientation: 'portrait',
    paperSize: 9,
    margins: { left: 0.45, right: 0.2, top: 0.4, bottom: 0.12, header: 0.3, footer: 0.3 },
  }
}

export function buildFinanceWorkbook(args: {
  summaries: MonthlySummary[]
  months: string[]
  scopeType: 'branch' | 'zone' | 'area'
  consolidated?: MonthlySummary[]
  branchSummaries?: MonthlySummary[]
  branchNames?: Map<string, string>
  areaName?: string
}): Buffer {
  const { summaries, months, scopeType } = args
  const areaDisplay = cleanAreaName(args.areaName ?? '')
  const used = new Set<string>()
  const sheets: XlsxSheet[] = []
  const monthList =
    months.length > 0 ? months : [...new Set(summaries.map((s) => s.period_month))].sort()
  const singleMonth = monthList.length === 1
  const monthPart = (month: string) => (singleMonth ? '' : shortMonthLabel(month))
  const sheetName = (base: string, month?: string) => {
    const parts = [base, month && monthPart(month) ? monthPart(month) : ''].filter(
      Boolean,
    )
    return uniqueSheetName(parts.join(' '), used)
  }

  const branchByMonth = new Map<string, MonthlySummary[]>()
  for (const summary of summaries.filter((row) => row.scope_type === 'branch')) {
    const list = branchByMonth.get(summary.period_month) ?? []
    list.push(summary)
    branchByMonth.set(summary.period_month, list)
  }
  const consolidatedRows = summaries.filter(
    (row) =>
      row.is_consolidated && row.scope_type === (scopeType === 'area' ? 'area' : 'zone'),
  )

  if (scopeType === 'zone' || scopeType === 'area') {
    for (const month of monthList) {
      const consolidated = consolidatedRows.find((row) => row.period_month === month)
      if (consolidated) {
        const sheet = buildStatementSheet(consolidated, {
          scopeName: cleanAreaName(consolidated.scope_name),
          branchAreaName: areaDisplay || cleanAreaName(consolidated.scope_name),
          year: month.slice(0, 4),
        })
        sheet.name =
          scopeType === 'zone'
            ? sheetName('CONSOLIDATED', month)
            : sheetName('AREA', month)
        sheets.push(sheet)
      }
    }
  }

  const branchRows = summaries.filter((row) => row.scope_type === 'branch')
  const branchIds = [...new Set(branchRows.map((row) => row.scope_id))]
  if (scopeType === 'branch' && branchIds.length === 1) {
    const branchId = branchIds[0]!
    for (const month of monthList) {
      const row = branchRows.find(
        (entry) => entry.scope_id === branchId && entry.period_month === month,
      )
      if (!row) continue
      const sheet = buildStatementSheet(row, {
        scopeName: row.scope_name,
        branchAreaName: areaDisplay || row.zone_name || '',
        year: month.slice(0, 4),
      })
      sheet.name = singleMonth
        ? uniqueSheetName('BRANCH', used)
        : sheetName(shortMonthLabel(month))
      sheets.push(sheet)
    }
  } else {
    for (const month of monthList) {
      const rows = branchByMonth.get(month) ?? []
      for (const row of rows.sort((a, b) => a.scope_name.localeCompare(b.scope_name))) {
        const sheet = buildStatementSheet(row, {
          scopeName: row.scope_name,
          branchAreaName:
            areaDisplay || args.branchNames?.get(row.scope_id) || row.zone_name || '',
          year: month.slice(0, 4),
        })
        sheet.name = sheetName(row.scope_name, month)
        sheets.push(sheet)
      }
    }
  }

  if (sheets.length === 0) {
    const fallbackSummary: MonthlySummary =
      summaries[0] ??
      ({
        scope_type: scopeType === 'branch' ? 'branch' : scopeType,
        scope_id: '',
        scope_name: 'No data',
        period_month: months[0] ?? new Date().toISOString().slice(0, 7),
        is_consolidated: false,
        formula_version: 'weca-2026-01',
        lines: [],
        tithes_offerings: { bank: 0, cash: 0, total: 0 },
        weekly_inflows: [],
        bank_accounts: [],
        mf: null,
        mf_low: 0,
        mf_high: 0,
        area_retained: 0,
        savings_retained: 0,
        intervention_due: 0,
        faith_city: 0,
        total_due: 0,
        totals: {
          opening_bank: 0,
          opening_cash: 0,
          bank_inflow: 0,
          cash_inflow: 0,
          total_inflow: 0,
          bank_expenditure: 0,
          cash_expenditure: 0,
          total_expenditure: 0,
          bank_remittance: 0,
          cash_remittance: 0,
          total_remittance: 0,
          bank_outflow: 0,
          cash_outflow: 0,
          total_outflow: 0,
          closing_bank: 0,
          closing_cash: 0,
          closing_total: 0,
        },
        attendance: {
          total: 0,
          expected_weeks: 0,
          weeks_present: 0,
          incomplete: false,
          missing_dates: [],
          missing_weeks: [],
        },
        remittance: {
          expected_weeks: 0,
          captured_weeks: 0,
          confirmed_weeks: 0,
          missing_weeks: [],
          pending_approval_weeks: [],
          no_entry_weeks: [],
          incomplete: false,
          weeks: [],
        },
        branch_settings: { pays_intervention: false },
        flags: [],
      } as MonthlySummary)
    const empty = buildStatementSheet(fallbackSummary, {
      scopeName: 'No data',
      branchAreaName: areaDisplay,
      year: months[0]?.slice(0, 4) ?? '',
    })
    empty.name = uniqueSheetName(scopeType === 'area' ? 'AREA' : 'BRANCH', used)
    sheets.push(empty)
  }
  return buildXlsx(sheets)
}

function summaryTextStyle(
  size = 12,
  bold = false,
  border?: XlsxStyle['border'],
  horizontal?: NonNullable<XlsxStyle['alignment']>['horizontal'],
  vertical: NonNullable<XlsxStyle['alignment']>['vertical'] = 'center',
  numFmt?: string,
  wrapText = false,
): XlsxStyle {
  return {
    font: { name: 'Arial', size, bold, color: 'FF000000' },
    border,
    alignment: { horizontal, vertical, wrapText: wrapText || undefined },
    numFmt,
  }
}

export function buildMonthlySummaryWorkbook(
  summaries: MonthlySummary[],
  months: string[],
  options: {
    rules: WecaFormulaRules
    scopeType?: 'branch' | 'zone' | 'area'
    scopeName?: string
    areaName?: string
    overseerName?: string
    overseerActing?: boolean
    treasurerName?: string
    treasurerActing?: boolean
    downloadDate?: string
  },
): Buffer {
  const { rules } = options
  const sheets: XlsxSheet[] = []
  const used = new Set<string>()
  const monthList =
    months.length > 0
      ? months
      : [...new Set(summaries.map((row) => row.period_month))].sort()
  const lowMin = Number(rules.mf_low_min)
  const highMin = Number(rules.mf_high_min)
  const lowRate = Number(rules.mf_low_rate)
  const highRate = Number(rules.mf_high_rate)
  const areaRate = Number(rules.area_rate)
  const savingsRate = Number(rules.savings_rate)
  const interventionRate = Number(rules.intervention_rate ?? 0)
  const lowUpper = round2(highMin - 0.01)

  for (const month of monthList) {
    const [year, monthNo] = month.split('-').map(Number)
    const allRows = summaries
      .filter((row) => row.scope_type === 'branch' && row.period_month === month)
      .sort(
        (a, b) =>
          String(a.zone_name ?? 'zz').localeCompare(String(b.zone_name ?? 'zz')) ||
          a.scope_name.localeCompare(b.scope_name),
      )
    const filteredRows = allRows.filter(
      (row) =>
        row.attendance.total !== 0 ||
        row.tithes_offerings.total !== 0 ||
        row.mf_low !== 0 ||
        row.mf_high !== 0 ||
        row.intervention_due !== 0 ||
        row.area_retained !== 0 ||
        row.savings_retained !== 0 ||
        row.faith_city !== 0 ||
        row.totals.total_inflow !== 0 ||
        row.totals.total_outflow !== 0,
    )
    const rows = filteredRows.length > 0 ? filteredRows : allRows
    const consolidated = summaries.find(
      (row) =>
        row.is_consolidated &&
        row.period_month === month &&
        row.scope_type === (options.scopeType === 'area' ? 'area' : 'zone'),
    )
    const areaName =
      options.areaName ??
      options.scopeName ??
      consolidated?.scope_name ??
      rows[0]?.zone_name ??
      rows[0]?.scope_name ??
      'ALL AREAS'
    const displayArea =
      cleanAreaName(areaName) || cleanAreaName(options.scopeName) || 'Lagos North'

    const matrix: XlsxCellValue[][] = []
    const merges: string[] = ['A1:K1', 'A2:K2']
    const pushRow = (row: XlsxCellValue[]) => {
      matrix.push(row)
      return matrix.length
    }
    const pushBlank = (cells = 11) =>
      pushRow(Array.from({ length: cells }, () => blankCell()))

    // Rows 1-2: merged titles.
    pushRow([
      valueCell(
        'APOSTOLIC FAITH CHURCH – WECA HEADQUARTERS',
        summaryTextStyle(14, true, undefined, 'center', 'center'),
      ),
      ...Array.from({ length: 10 }, () => blankCell()),
    ])
    pushRow([
      valueCell(
        'MONTHLY SUMMARY',
        summaryTextStyle(12, true, undefined, 'center', 'center'),
      ),
      ...Array.from({ length: 10 }, () => blankCell()),
    ])
    // Row 3 blank (6pt), row 4 area/month/year, row 5 blank (3pt).
    pushBlank()
    pushRow([
      valueCell(
        `AREA: ${String(displayArea).toUpperCase()}`,
        summaryTextStyle(14, true, undefined, undefined, 'center'),
      ),
      blankCell(),
      blankCell(),
      blankCell(),
      valueCell(
        `MONTH: ${monthName(month).toUpperCase()}`,
        summaryTextStyle(14, true, undefined, undefined, 'center'),
      ),
      blankCell(),
      blankCell(),
      valueCell(
        `YEAR: ${year}`,
        summaryTextStyle(14, true, undefined, undefined, 'center'),
      ),
      blankCell(),
      blankCell(),
      blankCell(),
    ])
    pushBlank()

    // Header row 6.
    const headerBorder = (left: 'medium' | 'thin', right: 'medium' | 'thin' | 'none') =>
      sideBorder({ left, right, top: 'medium', bottom: 'medium' })
    pushRow([
      valueCell(
        'ZONES',
        summaryTextStyle(
          12,
          true,
          headerBorder('medium', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        '',
        summaryTextStyle(
          12,
          true,
          headerBorder('thin', 'none'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        'BRANCHES',
        summaryTextStyle(
          12,
          true,
          headerBorder('thin', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        'TOTAL MONTHLY ATTENDANCE',
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        'TOTAL MONTHLY TITHE & OFFERING INCOME',
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        `${percentLabel(lowRate)} MF\n(${formatBandMoney(lowMin)} – ${formatBandMoney(lowUpper)})`,
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        `${percentLabel(highRate)} MF\n(${formatBandMoney(highMin)} AND ABOVE)`,
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        `${percentLabel(interventionRate)} INTERVENTION FUND`,
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        `${percentLabel(areaRate)} AREA PROJECTS`,
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'none'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        `${percentLabel(savingsRate)} SAVINGS FUND`,
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'none'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
      valueCell(
        'FAITH CITY PROJECT',
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'medium'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
    ])
    // Row 7: naira sign row.
    const nairaBorder = (left: 'medium' | 'thin', right: 'medium' | 'thin' | 'none') =>
      sideBorder({ left, right, top: 'medium', bottom: 'none' })
    pushRow([
      blankCell(
        summaryTextStyle(12, false, nairaBorder('medium', 'thin'), undefined, 'center'),
      ),
      blankCell(
        summaryTextStyle(12, false, nairaBorder('thin', 'none'), undefined, 'center'),
      ),
      blankCell(
        summaryTextStyle(12, false, nairaBorder('thin', 'thin'), undefined, 'center'),
      ),
      blankCell(
        summaryTextStyle(12, false, nairaBorder('thin', 'thin'), undefined, 'center'),
      ),
      valueCell(
        '₦',
        summaryTextStyle(12, true, nairaBorder('thin', 'thin'), 'center', 'center'),
      ),
      valueCell(
        '₦ ',
        summaryTextStyle(12, true, nairaBorder('thin', 'thin'), 'center', 'center'),
      ),
      valueCell(
        '₦ ',
        summaryTextStyle(12, true, nairaBorder('thin', 'thin'), 'center', 'center'),
      ),
      valueCell(
        '₦ ',
        summaryTextStyle(12, true, nairaBorder('thin', 'thin'), 'center', 'center'),
      ),
      valueCell(
        '₦ ',
        summaryTextStyle(12, true, nairaBorder('thin', 'none'), 'center', 'center'),
      ),
      valueCell(
        '₦ ',
        summaryTextStyle(12, true, nairaBorder('thin', 'none'), 'center', 'center'),
      ),
      valueCell(
        '₦',
        summaryTextStyle(
          12,
          true,
          nairaBorder('thin', 'medium'),
          'center',
          'center',
          SUMMARY_MONEY_FMT,
        ),
      ),
    ])

    const firstDataRow = matrix.length + 1
    let currentZone = ''
    let zoneStartRow = 0
    let zoneLastRow = 0
    let zoneIndex = 0
    const totals = {
      attendance: 0,
      tithes: 0,
      mfLow: 0,
      mfHigh: 0,
      intervention: 0,
      area: 0,
      savings: 0,
      faith: 0,
    }
    const closeZone = () => {
      if (zoneStartRow > 0 && zoneLastRow > zoneStartRow) {
        merges.push(`A${zoneStartRow}:A${zoneLastRow}`)
      }
    }

    rows.forEach((row, index) => {
      const zone = String(row.zone_name ?? '—')
      if (zone !== currentZone) {
        closeZone()
        currentZone = zone
        zoneIndex = 0
        zoneStartRow = matrix.length + 1
      }
      zoneIndex += 1
      const nextRow = rows[index + 1]
      const nextZone = nextRow ? String(nextRow.zone_name ?? '—') : null
      const isZoneLast = nextZone !== zone
      zoneLastRow = matrix.length + 1
      const isZoneFirst = zoneIndex === 1
      const rowNumber = matrix.length + 1
      const topBorder: 'medium' | 'thin' = isZoneFirst ? 'medium' : 'thin'
      const bottomBorder: 'medium' | 'thin' = isZoneLast ? 'medium' : 'thin'
      const rowBorder = (left: 'medium' | 'thin', right: 'medium' | 'thin' | 'none') =>
        sideBorder({ left, right, top: topBorder, bottom: bottomBorder })
      const attendance = round2(row.attendance.total)
      const tithes = round2(row.tithes_offerings.total)
      const mfLowValue = round2(row.mf_low)
      const mfHighValue = round2(row.mf_high)
      const intervention = round2(row.intervention_due)
      const areaValue = round2(row.area_retained)
      const savingsValue = round2(row.savings_retained)
      const faith = round2(row.faith_city)
      totals.attendance = round2(totals.attendance + attendance)
      totals.tithes = round2(totals.tithes + tithes)
      totals.mfLow = round2(totals.mfLow + mfLowValue)
      totals.mfHigh = round2(totals.mfHigh + mfHighValue)
      totals.intervention = round2(totals.intervention + intervention)
      totals.area = round2(totals.area + areaValue)
      totals.savings = round2(totals.savings + savingsValue)
      totals.faith = round2(totals.faith + faith)
      const lowFormula = `=IF(AND(E${rowNumber}>=${numberLiteral(lowMin)},E${rowNumber}<=${numberLiteral(lowUpper)}),E${rowNumber}*${numberLiteral(lowRate)},"")`
      const highFormula = `=IF(E${rowNumber}>=${numberLiteral(highMin)},E${rowNumber}*${numberLiteral(highRate)},"")`
      const interventionFormula = `=IF(E${rowNumber}>0,E${rowNumber}*${numberLiteral(interventionRate)},"")`
      const areaFormula = `=IF(E${rowNumber}>0,E${rowNumber}*${numberLiteral(areaRate)},"")`
      const savingsFormula = `=IF(E${rowNumber}>0,E${rowNumber}*${numberLiteral(savingsRate)},"")`
      const paysIntervention = row.branch_settings.pays_intervention === true
      pushRow([
        valueCell(
          isZoneFirst ? zone : '',
          summaryTextStyle(
            13,
            true,
            rowBorder('medium', 'thin'),
            undefined,
            'center',
            undefined,
            true,
          ),
        ),
        valueCell(
          zoneIndex,
          summaryTextStyle(13, false, rowBorder('thin', 'thin'), 'center', 'center'),
        ),
        valueCell(
          row.scope_name,
          summaryTextStyle(12, false, rowBorder('thin', 'thin'), 'left', 'center'),
        ),
        valueCell(
          attendance,
          summaryTextStyle(
            12,
            false,
            rowBorder('thin', 'thin'),
            'right',
            'center',
            SUMMARY_ATT_FMT,
          ),
        ),
        valueCell(
          tithes,
          summaryTextStyle(
            12,
            false,
            rowBorder('thin', 'thin'),
            'right',
            'center',
            SUMMARY_MONEY_FMT,
          ),
        ),
        formulaCell(
          lowFormula,
          mfLowValue > 0 ? mfLowValue : '',
          summaryTextStyle(
            12,
            false,
            rowBorder('thin', 'thin'),
            'right',
            'center',
            SUMMARY_MONEY_FMT,
          ),
        ),
        formulaCell(
          highFormula,
          mfHighValue > 0 ? mfHighValue : '',
          summaryTextStyle(
            12,
            false,
            rowBorder('thin', 'thin'),
            'right',
            'center',
            SUMMARY_MONEY_FMT,
          ),
        ),
        paysIntervention
          ? formulaCell(
              interventionFormula,
              intervention > 0 ? intervention : '',
              summaryTextStyle(
                12,
                false,
                rowBorder('thin', 'thin'),
                'right',
                'center',
                SUMMARY_MONEY_FMT,
              ),
            )
          : blankCell(
              summaryTextStyle(
                12,
                false,
                rowBorder('thin', 'thin'),
                'right',
                'center',
                SUMMARY_MONEY_FMT,
              ),
            ),
        formulaCell(
          areaFormula,
          areaValue > 0 ? areaValue : '',
          summaryTextStyle(
            12,
            false,
            rowBorder('thin', 'none'),
            'right',
            'center',
            SUMMARY_MONEY_FMT,
          ),
        ),
        formulaCell(
          savingsFormula,
          savingsValue > 0 ? savingsValue : '',
          summaryTextStyle(
            12,
            false,
            rowBorder('thin', 'none'),
            'right',
            'center',
            SUMMARY_MONEY_FMT,
          ),
        ),
        faith > 0
          ? valueCell(
              faith,
              summaryTextStyle(
                12,
                false,
                rowBorder('thin', 'medium'),
                'right',
                'center',
                SUMMARY_MONEY_FMT,
              ),
            )
          : blankCell(
              summaryTextStyle(
                12,
                false,
                rowBorder('thin', 'medium'),
                'right',
                'center',
                SUMMARY_MONEY_FMT,
              ),
            ),
      ])
    })
    closeZone()
    const lastDataRow = matrix.length
    const hasRows = lastDataRow >= firstDataRow
    const sumFormula = (col: string) =>
      hasRows ? `=SUM(${col}${firstDataRow}:${col}${lastDataRow})` : undefined
    const totalBorder = (left: 'medium' | 'thin', right: 'medium' | 'thin' | 'none') =>
      sideBorder({ left, right, top: 'medium', bottom: 'medium' })
    const totalRow = matrix.length + 1
    const totalStyle = (
      font = 13,
      bold = true,
      border?: XlsxStyle['border'],
      horizontal?: NonNullable<XlsxStyle['alignment']>['horizontal'],
      numFmt?: string,
    ) => summaryTextStyle(font, bold, border, horizontal, 'center', numFmt)
    pushRow([
      valueCell('TOTAL', totalStyle(13, true, totalBorder('medium', 'thin'))),
      blankCell(totalStyle(13, true, totalBorder('thin', 'thin'))),
      blankCell(totalStyle(13, true, totalBorder('thin', 'thin'))),
      sumFormula('D')
        ? formulaCell(
            sumFormula('D')!,
            totals.attendance,
            totalStyle(13, true, totalBorder('thin', 'thin'), 'center', SUMMARY_ATT_FMT),
          )
        : valueCell(
            totals.attendance,
            totalStyle(13, true, totalBorder('thin', 'thin'), 'center', SUMMARY_ATT_FMT),
          ),
      sumFormula('E')
        ? formulaCell(
            sumFormula('E')!,
            totals.tithes,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          )
        : valueCell(
            totals.tithes,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          ),
      sumFormula('F')
        ? formulaCell(
            sumFormula('F')!,
            totals.mfLow,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          )
        : valueCell(
            totals.mfLow,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          ),
      sumFormula('G')
        ? formulaCell(
            sumFormula('G')!,
            totals.mfHigh,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          )
        : valueCell(
            totals.mfHigh,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          ),
      sumFormula('H')
        ? formulaCell(
            sumFormula('H')!,
            totals.intervention,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          )
        : valueCell(
            totals.intervention,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          ),
      sumFormula('I')
        ? formulaCell(
            sumFormula('I')!,
            totals.area,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          )
        : valueCell(
            totals.area,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          ),
      sumFormula('J')
        ? formulaCell(
            sumFormula('J')!,
            totals.savings,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          )
        : valueCell(
            totals.savings,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'thin'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          ),
      sumFormula('K')
        ? formulaCell(
            sumFormula('K')!,
            totals.faith,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'medium'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          )
        : valueCell(
            totals.faith,
            totalStyle(
              13,
              true,
              totalBorder('thin', 'medium'),
              undefined,
              SUMMARY_MONEY_FMT,
            ),
          ),
    ])
    void totalRow
    pushBlank()
    pushBlank()
    pushBlank()

    // Summary block with full-line boxed labels and amounts.
    const summaryRow = matrix.length + 1
    const summaryBoxBorder = () =>
      sideBorder({ left: 'thin', right: 'thin', top: 'thin', bottom: 'thin' })
    const summaryLabelStyle = (bold = false) =>
      summaryTextStyle(12, bold, summaryBoxBorder(), 'left', 'center')
    const summaryValueStyle = (bold = true) =>
      summaryTextStyle(12, bold, summaryBoxBorder(), 'right', 'center', '#,##0.00')
    const summaryEdgeBlank = () =>
      blankCell(summaryTextStyle(12, false, summaryBoxBorder()))
    const pushSummaryLine = (cells: XlsxCellValue[]) => {
      const rowNumber = matrix.length + 1
      merges.push(`A${rowNumber}:D${rowNumber}`)
      const normalized = [...cells]
      normalized[1] = summaryEdgeBlank()
      normalized[2] = summaryEdgeBlank()
      normalized[3] = summaryEdgeBlank()
      pushRow(normalized)
    }
    pushSummaryLine([
      valueCell('SUMMARY', summaryLabelStyle(true)),
      summaryEdgeBlank(),
      summaryEdgeBlank(),
      summaryEdgeBlank(),
      valueCell('₦', summaryTextStyle(12, true, summaryBoxBorder(), 'center', 'center')),
      ...Array.from({ length: 6 }, () => blankCell()),
    ])
    const summaryRows: Array<{
      label: string
      col: string
      value: number
      bold?: boolean
    }> = [
      {
        label: `MF- ${formatBandMoney(lowMin)}-${formatBandMoney(lowUpper)} @ ${percentLabel(lowRate)} CONTRIBUTION`,
        col: 'F',
        value: totals.mfLow,
      },
      {
        label: `MF- ${formatBandMoney(highMin)} and Above @ ${percentLabel(highRate)} CONTRIBUTION`,
        col: 'G',
        value: totals.mfHigh,
      },
      {
        label: `INTERVENTION – ${percentLabel(interventionRate)} CONTRIBUTION`,
        col: 'H',
        value: totals.intervention,
      },
      { label: 'FAITH CITY PROJECT', col: 'K', value: totals.faith },
    ]
    for (const entry of summaryRows) {
      pushSummaryLine([
        valueCell(entry.label, summaryLabelStyle()),
        blankCell(),
        blankCell(),
        blankCell(),
        formulaCell(`=${entry.col}${totalRow}`, entry.value, summaryValueStyle()),
        ...Array.from({ length: 6 }, () => blankCell()),
      ])
    }
    const summaryTotalValue = round2(
      summaryRows.reduce((total, entry) => total + entry.value, 0),
    )
    pushSummaryLine([
      valueCell('TOTAL REMITTANCE DUE', summaryLabelStyle(true)),
      blankCell(),
      blankCell(),
      blankCell(),
      formulaCell(
        `=SUM(E${summaryRow + 1}:E${summaryRow + summaryRows.length})`,
        summaryTotalValue,
        summaryValueStyle(true),
      ),
      ...Array.from({ length: 6 }, () => blankCell()),
    ])
    pushBlank()
    pushBlank()
    const signatureStyle = (bold: boolean) =>
      summaryTextStyle(12, bold, undefined, 'center', undefined)
    const signatureNameStyle = (bold: boolean) =>
      summaryTextStyle(12, bold, undefined, 'left', undefined)
    const signatureDate =
      options.downloadDate?.trim() ||
      new Intl.DateTimeFormat('en-NG', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Africa/Lagos',
      }).format(new Date())
    const overseerLabel = `${options.overseerActing ? 'Acting ' : ''}Overseer – Name: ${options.overseerName?.trim() || '—'}`
    const treasurerLabel = `${options.treasurerActing ? 'Acting ' : ''}Treasurer – Name: ${options.treasurerName?.trim() || '—'}`
    pushRow([
      valueCell(overseerLabel, signatureNameStyle(true)),
      ...Array.from({ length: 4 }, () => blankCell()),
      valueCell(treasurerLabel, signatureNameStyle(true)),
      ...Array.from({ length: 5 }, () => blankCell()),
    ])
    pushRow([
      valueCell(' ', signatureStyle(true)),
      ...Array.from({ length: 10 }, () => blankCell()),
    ])
    pushRow([
      valueCell(
        '– Signature……………………………….….…….',
        summaryTextStyle(12, false, undefined, 'left', 'center'),
      ),
      ...Array.from({ length: 4 }, () => blankCell()),
      valueCell(
        '– Signature……………………..…..……………….',
        summaryTextStyle(12, true, undefined, 'left', 'center'),
      ),
      ...Array.from({ length: 5 }, () => blankCell()),
    ])
    pushBlank()
    pushRow([
      valueCell(
        `– Date……………………………………..……….. ${signatureDate}`,
        summaryTextStyle(12, false, undefined, 'left', 'center'),
      ),
      ...Array.from({ length: 4 }, () => blankCell()),
      valueCell(
        `– Date…………………………………….………….. ${signatureDate}`,
        summaryTextStyle(12, true, undefined, 'left', 'center'),
      ),
      ...Array.from({ length: 5 }, () => blankCell()),
    ])

    const rowHeights: Record<number, number> = { 1: 18.75, 2: 14.25, 3: 6, 5: 3 }
    const sheetName = uniqueSheetName(
      MONTH_NAMES[(monthNo ?? 1) - 1] ?? String(monthNo ?? 1),
      used,
    )
    sheets.push({
      name: sheetName,
      matrix,
      widths: {
        1: 12.25,
        2: 6.13,
        3: 16.63,
        4: 16.38,
        5: 28.5,
        6: 20.38,
        7: 16.5,
        8: 21.38,
        9: 14.63,
        10: 13,
        11: 16.63,
      },
      merges,
      rowHeights,
      defaultRowHeight: 15.75,
      freezePane: 'D1',
      showGridLines: false,
      orientation: 'landscape',
      paperSize: 9,
      centerHorizontally: true,
      margins: {
        left: 0.2362204724,
        right: 0.2362204724,
        top: 0.4615623705,
        bottom: 0.5077186075,
        header: 0,
        footer: 0,
      },
    })
  }
  if (sheets.length === 0) {
    sheets.push({
      name: 'SUMMARY',
      matrix: [['MONTHLY SUMMARY'], ['No monthly data in this selection']],
      widths: { 1: 40 },
    })
  }
  return buildXlsx(sheets)
}

export interface YearlyStatementBranch {
  id: string
  name: string
}

export interface YearlyStatementProfile {
  areaName: string
  overseerName: string
  overseerActing?: boolean
  treasurerName: string
  treasurerActing?: boolean
}

interface YearlySummaryMetrics {
  attendance: number
  tithes: number
  mfLow: number
  mfHigh: number
  intervention: number
  area: number
  savings: number
  faith: number
  totalDue: number
  remittancePaid: number
  balanceDue: number
  inflow: number
  outflow: number
  closingBank: number
  closingCash: number
  closingTotal: number
}

function emptyYearlyMetrics(): YearlySummaryMetrics {
  return {
    attendance: 0,
    tithes: 0,
    mfLow: 0,
    mfHigh: 0,
    intervention: 0,
    area: 0,
    savings: 0,
    faith: 0,
    totalDue: 0,
    remittancePaid: 0,
    balanceDue: 0,
    inflow: 0,
    outflow: 0,
    closingBank: 0,
    closingCash: 0,
    closingTotal: 0,
  }
}

function addYearlyMetrics(target: YearlySummaryMetrics, summary: MonthlySummary): void {
  target.attendance = round2(target.attendance + Number(summary.attendance.total ?? 0))
  target.tithes = round2(target.tithes + Number(summary.tithes_offerings.total ?? 0))
  target.mfLow = round2(target.mfLow + Number(summary.mf_low ?? 0))
  target.mfHigh = round2(target.mfHigh + Number(summary.mf_high ?? 0))
  target.intervention = round2(
    target.intervention + Number(summary.intervention_due ?? 0),
  )
  target.area = round2(target.area + Number(summary.area_retained ?? 0))
  target.savings = round2(target.savings + Number(summary.savings_retained ?? 0))
  target.faith = round2(target.faith + Number(summary.faith_city ?? 0))
  target.totalDue = round2(target.totalDue + Number(summary.total_due ?? 0))
  target.remittancePaid = round2(
    target.remittancePaid + Number(summary.totals.total_remittance ?? 0),
  )
  target.inflow = round2(target.inflow + Number(summary.totals.total_inflow ?? 0))
  target.outflow = round2(target.outflow + Number(summary.totals.total_outflow ?? 0))
  target.closingBank = round2(
    target.closingBank + Number(summary.totals.closing_bank ?? 0),
  )
  target.closingCash = round2(
    target.closingCash + Number(summary.totals.closing_cash ?? 0),
  )
  target.closingTotal = round2(
    target.closingTotal + Number(summary.totals.closing_total ?? 0),
  )
  target.balanceDue = round2(target.totalDue - target.remittancePaid)
}

function lagosSignatureDate(value?: string): string {
  return (
    value?.trim() ||
    new Intl.DateTimeFormat('en-NG', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Africa/Lagos',
    }).format(new Date())
  )
}

function buildYearlySummarySheet(args: {
  name: string
  title: string
  branchLabel: string
  year: number
  metricsByMonth: YearlySummaryMetrics[]
  profile: YearlyStatementProfile
  tabColor: string
  downloadDate?: string
}): XlsxSheet {
  const { year, metricsByMonth, profile } = args
  const months = Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
  )
  const monthColumns = ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M']
  const displayArea = cleanAreaName(profile.areaName) || 'Lagos North'
  const signatureDate = lagosSignatureDate(args.downloadDate)
  const overseerLabel = `${profile.overseerActing ? 'Acting ' : ''}Overseer – Name: ${profile.overseerName?.trim() || '—'}`
  const treasurerLabel = `${profile.treasurerActing ? 'Acting ' : ''}Treasurer – Name: ${profile.treasurerName?.trim() || '—'}`
  const matrix: XlsxCellValue[][] = []
  const merges: string[] = ['A1:N1', 'A2:N2', 'A4:C4', 'D4:H4', 'I4:N4']
  const pushRow = (row: XlsxCellValue[]) => {
    matrix.push(row)
    return matrix.length
  }
  const blanks = (count: number) => Array.from({ length: count }, () => blankCell())
  const titleStyle = (size: number) =>
    summaryTextStyle(size, true, undefined, 'center', 'center')
  pushRow([
    valueCell('APOSTOLIC FAITH CHURCH – WECA HEADQUARTERS', titleStyle(14)),
    ...blanks(13),
  ])
  pushRow([valueCell(args.title, titleStyle(12)), ...blanks(13)])
  pushRow(blanks(14))
  pushRow([
    valueCell(
      `AREA: ${String(displayArea).toUpperCase()}`,
      summaryTextStyle(12, true, undefined, 'center', 'center'),
    ),
    blankCell(),
    blankCell(),
    valueCell(
      `BRANCH: ${String(args.branchLabel).toUpperCase()}`,
      summaryTextStyle(12, true, undefined, 'center', 'center'),
    ),
    blankCell(),
    blankCell(),
    blankCell(),
    blankCell(),
    valueCell(`YEAR: ${year}`, summaryTextStyle(12, true, undefined, 'center', 'center')),
    ...blanks(5),
  ])
  pushRow(blanks(14))

  const headerBorder = (left: 'medium' | 'thin', right: 'medium' | 'thin' | 'none') =>
    sideBorder({ left, right, top: 'medium', bottom: 'medium' })
  pushRow([
    valueCell(
      'DESCRIPTION',
      summaryTextStyle(
        11,
        true,
        headerBorder('medium', 'thin'),
        'center',
        'center',
        undefined,
        true,
      ),
    ),
    ...months.map((month) =>
      valueCell(
        monthName(month).toUpperCase(),
        summaryTextStyle(
          11,
          true,
          headerBorder('thin', 'thin'),
          'center',
          'center',
          undefined,
          true,
        ),
      ),
    ),
    valueCell(
      'ANNUAL TOTAL',
      summaryTextStyle(
        11,
        true,
        headerBorder('thin', 'medium'),
        'center',
        'center',
        undefined,
        true,
      ),
    ),
  ])
  pushRow([
    blankCell(summaryTextStyle(11, false, sideBorder({ left: 'medium', right: 'thin' }))),
    ...Array.from({ length: 12 }, () =>
      valueCell(
        '₦',
        summaryTextStyle(
          11,
          true,
          sideBorder({ left: 'thin', right: 'thin', bottom: 'thin' }),
          'center',
          'center',
        ),
      ),
    ),
    valueCell(
      '₦',
      summaryTextStyle(
        11,
        true,
        sideBorder({ left: 'thin', right: 'medium', bottom: 'thin' }),
        'center',
        'center',
      ),
    ),
  ])

  const cellBorder = () =>
    sideBorder({ left: 'thin', right: 'thin', top: 'thin', bottom: 'thin' })
  const labelStyle = () => summaryTextStyle(11, false, cellBorder(), 'left', 'center')
  const moneyStyle = () =>
    summaryTextStyle(11, false, cellBorder(), 'right', 'center', SUMMARY_MONEY_FMT)
  const countStyle = () =>
    summaryTextStyle(11, false, cellBorder(), 'right', 'center', SUMMARY_ATT_FMT)
  const totalMoneyStyle = () =>
    summaryTextStyle(11, true, cellBorder(), 'right', 'center', SUMMARY_MONEY_FMT)
  const totalCountStyle = () =>
    summaryTextStyle(11, true, cellBorder(), 'right', 'center', SUMMARY_ATT_FMT)
  const sectionStyle = () =>
    summaryTextStyle(
      11,
      true,
      sideBorder({ left: 'medium', right: 'medium', top: 'thin', bottom: 'thin' }),
      'left',
      'center',
    )
  const rowMap: Record<string, number> = {}
  const pushSection = (title: string): void => {
    const rowNo = matrix.length + 1
    merges.push(`A${rowNo}:N${rowNo}`)
    pushRow([valueCell(title, sectionStyle()), ...blanks(13)])
  }
  const pushMetric = (
    key: keyof YearlySummaryMetrics,
    label: string,
    options: {
      format?: 'money' | 'count'
      totalMode?: 'sum' | 'last'
      bold?: boolean
    } = {},
  ): void => {
    const rowNo = matrix.length + 1
    rowMap[key] = rowNo
    const isCount = options.format === 'count'
    const style = isCount ? countStyle : moneyStyle
    const totalStyle = isCount ? totalCountStyle : totalMoneyStyle
    const values = metricsByMonth.map((metrics) => round2(metrics[key]))
    const totalValue =
      options.totalMode === 'last'
        ? (values[values.length - 1] ?? 0)
        : round2(values.reduce((sum, value) => sum + value, 0))
    pushRow([
      valueCell(label, labelStyle()),
      ...values.map((value) => valueCell(value, style())),
      options.totalMode === 'last'
        ? formulaCell(`=M${rowNo}`, totalValue, totalStyle())
        : formulaCell(`=SUM(B${rowNo}:M${rowNo})`, totalValue, totalStyle()),
    ])
  }

  pushSection('ATTENDANCE')
  pushMetric('attendance', 'Total Monthly Attendance', { format: 'count' })

  pushSection('TITHES, OFFERINGS & REMITTANCES')
  pushMetric('tithes', 'Total Tithe & Offering Income')
  pushMetric('mfLow', 'Missionary Fund – 20% Contribution')
  pushMetric('mfHigh', 'Missionary Fund – 10% Contribution')
  pushMetric('intervention', 'Intervention Fund – 10% Contribution')
  pushMetric('area', 'Area Projects – 5%')
  pushMetric('savings', 'Savings Fund – 5%')
  pushMetric('faith', 'Faith City Project')
  {
    const rowNo = matrix.length + 1
    rowMap.totalDue = rowNo
    const values = metricsByMonth.map((metrics) => round2(metrics.totalDue))
    pushRow([
      valueCell('TOTAL REMITTANCE DUE', labelStyle()),
      ...values.map((value, index) => {
        const col = monthColumns[index]!
        return formulaCell(
          `=${col}${rowMap.mfLow}+${col}${rowMap.mfHigh}+${col}${rowMap.intervention}+${col}${rowMap.faith}`,
          value,
          moneyStyle(),
        )
      }),
      formulaCell(
        `=SUM(B${rowNo}:M${rowNo})`,
        round2(values.reduce((sum, value) => sum + value, 0)),
        totalMoneyStyle(),
      ),
    ])
  }
  pushMetric('remittancePaid', 'Remittance Paid / Recorded')
  {
    const rowNo = matrix.length + 1
    rowMap.balanceDue = rowNo
    const values = metricsByMonth.map((metrics) => round2(metrics.balanceDue))
    pushRow([
      valueCell('BALANCE DUE', labelStyle()),
      ...values.map((value, index) => {
        const col = monthColumns[index]!
        return formulaCell(
          `=${col}${rowMap.totalDue}-${col}${rowMap.remittancePaid}`,
          value,
          moneyStyle(),
        )
      }),
      formulaCell(
        `=SUM(B${rowNo}:M${rowNo})`,
        round2(values.reduce((sum, value) => sum + value, 0)),
        totalMoneyStyle(),
      ),
    ])
  }

  pushSection('CASH POSITION')
  pushMetric('inflow', 'Total Cash Inflow')
  pushMetric('outflow', 'Total Expenditure Outflow')
  pushMetric('closingBank', 'Closing Bank Balance', { totalMode: 'last' })
  pushMetric('closingCash', 'Closing Cash Balance', { totalMode: 'last' })
  {
    const rowNo = matrix.length + 1
    rowMap.closingTotal = rowNo
    const values = metricsByMonth.map((metrics) => round2(metrics.closingTotal))
    pushRow([
      valueCell('CLOSING TOTAL BALANCE', labelStyle()),
      ...values.map((value, index) => {
        const col = monthColumns[index]!
        return formulaCell(
          `=${col}${rowMap.closingBank}+${col}${rowMap.closingCash}`,
          value,
          moneyStyle(),
        )
      }),
      formulaCell(`=M${rowNo}`, values[values.length - 1] ?? 0, totalMoneyStyle()),
    ])
  }

  pushRow(blanks(14))
  pushRow(blanks(14))
  const summaryRow = matrix.length + 1
  const boxBorder = () =>
    sideBorder({ left: 'thin', right: 'thin', top: 'thin', bottom: 'thin' })
  const boxLabelStyle = (bold = false) =>
    summaryTextStyle(11, bold, boxBorder(), 'left', 'center')
  const boxValueStyle = (bold = true) =>
    summaryTextStyle(11, bold, boxBorder(), 'right', 'center', '#,##0.00')
  const pushBoxLine = (
    rowNumber: number,
    label: string,
    amount: XlsxCellValue,
    bold = false,
  ): void => {
    merges.push(`A${rowNumber}:D${rowNumber}`)
    const blankStyle = summaryTextStyle(11, false, boxBorder())
    pushRow([
      valueCell(label, boxLabelStyle(bold)),
      blankCell(blankStyle),
      blankCell(blankStyle),
      blankCell(blankStyle),
      amount,
      ...blanks(9),
    ])
  }
  pushBoxLine(
    summaryRow,
    'SUMMARY',
    valueCell('₦', summaryTextStyle(11, true, boxBorder(), 'center', 'center')),
    true,
  )
  const summaryItems: Array<{
    label: string
    key: keyof typeof rowMap
    bold?: boolean
    total?: boolean
  }> = [
    { label: 'TOTAL TITHE & OFFERING INCOME', key: 'tithes' },
    { label: 'TOTAL REMITTANCE DUE', key: 'totalDue' },
    { label: 'TOTAL CASH INFLOW', key: 'inflow' },
    { label: 'TOTAL EXPENDITURE OUTFLOW', key: 'outflow' },
    { label: 'YEAR-END TOTAL BALANCE', key: 'closingTotal', bold: true, total: true },
  ]
  for (const item of summaryItems) {
    const rowNo = matrix.length + 1
    const values = metricsByMonth.map((metrics) =>
      round2(metrics[item.key as keyof YearlySummaryMetrics]),
    )
    const value = item.total
      ? (values[values.length - 1] ?? 0)
      : round2(values.reduce((sum, entry) => sum + entry, 0))
    pushBoxLine(
      rowNo,
      item.label,
      formulaCell(`=N${rowMap[item.key]!}`, value, boxValueStyle(item.bold === true)),
      item.bold === true,
    )
  }

  pushRow(blanks(14))
  pushRow(blanks(14))
  const signatureLeft = (bold: boolean) =>
    summaryTextStyle(11, bold, undefined, 'left', undefined)
  pushRow([
    valueCell(overseerLabel, signatureLeft(true)),
    ...blanks(6),
    valueCell(treasurerLabel, signatureLeft(true)),
    ...blanks(6),
  ])
  pushRow([valueCell(' ', signatureLeft(true)), ...blanks(13)])
  pushRow([
    valueCell('– Signature……………………………….….…….', signatureLeft(false)),
    ...blanks(6),
    valueCell('– Signature……………………..…..……………….', signatureLeft(false)),
    ...blanks(6),
  ])
  pushRow(blanks(14))
  pushRow([
    valueCell(`– Date……………………………………..……….. ${signatureDate}`, signatureLeft(false)),
    ...blanks(6),
    valueCell(`– Date…………………………………….………….. ${signatureDate}`, signatureLeft(false)),
    ...blanks(6),
  ])

  const widths: Record<number, number> = { 1: 38 }
  for (let col = 2; col <= 13; col += 1) widths[col] = 15.5
  widths[14] = 18.5
  return {
    name: args.name,
    matrix,
    widths,
    merges,
    rowHeights: { 1: 18.75, 2: 14.25, 3: 6, 4: 20, 5: 4, 6: 24, 7: 16 },
    defaultRowHeight: 15.75,
    freezePane: 'B8',
    showGridLines: false,
    tabColor: args.tabColor,
    orientation: 'landscape',
    paperSize: 9,
    centerHorizontally: true,
    margins: {
      left: 0.2362204724,
      right: 0.2362204724,
      top: 0.4615623705,
      bottom: 0.5077186075,
      header: 0,
      footer: 0,
    },
  }
}

export function buildYearlySummaryWorkbook(args: {
  year: number
  summaries: MonthlySummary[]
  branches: YearlyStatementBranch[]
  profile: YearlyStatementProfile
  downloadDate?: string
}): Buffer {
  const { year, summaries } = args
  const months = Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
  )
  const metricsForRows = (rows: MonthlySummary[]): YearlySummaryMetrics[] =>
    months.map((month) => {
      const metrics = emptyYearlyMetrics()
      for (const row of rows) {
        if (row.scope_type === 'branch' && row.period_month.slice(0, 7) === month) {
          addYearlyMetrics(metrics, row)
        }
      }
      return metrics
    })
  const used = new Set<string>()
  const sheets: XlsxSheet[] = []
  const consolidationMetrics = months.map((_, index) => {
    const metrics = emptyYearlyMetrics()
    for (const branch of args.branches) {
      const branchRows = summaries.filter((row) => row.scope_id === branch.id)
      const branchMetrics = metricsForRows(branchRows)[index]!
      for (const key of Object.keys(metrics) as Array<keyof YearlySummaryMetrics>) {
        metrics[key] = round2(metrics[key] + branchMetrics[key])
      }
    }
    metrics.balanceDue = round2(metrics.totalDue - metrics.remittancePaid)
    return metrics
  })
  sheets.push(
    buildYearlySummarySheet({
      name: uniqueSheetName('CONSOLIDATION', used),
      title: 'CONSOLIDATED YEARLY SUMMARY',
      branchLabel: `ALL BRANCHES (${args.branches.length})`,
      year,
      metricsByMonth: consolidationMetrics,
      profile: args.profile,
      tabColor: 'FF00B050',
      downloadDate: args.downloadDate,
    }),
  )
  for (const branch of args.branches) {
    const branchRows = summaries.filter(
      (row) => row.scope_type === 'branch' && row.scope_id === branch.id,
    )
    sheets.push(
      buildYearlySummarySheet({
        name: uniqueSheetName(branch.name, used),
        title: 'CONSOLIDATED YEARLY SUMMARY',
        branchLabel: branch.name,
        year,
        metricsByMonth: metricsForRows(branchRows),
        profile: args.profile,
        tabColor: 'FFFF0000',
        downloadDate: args.downloadDate,
      }),
    )
  }
  if (sheets.length === 0) {
    sheets.push({
      name: 'YEARLY SUMMARY',
      matrix: [['CONSOLIDATED YEARLY SUMMARY'], ['No branches in this selection']],
      widths: { 1: 42 },
    })
  }
  return buildXlsx(sheets)
}

// ---------------------------------------------------------------------------
// Yearly financial statement (exact Cash/Bank + chart-of-account template).
// ---------------------------------------------------------------------------

interface StatementLineMeta {
  key: string
  sage: string | null
  qb: string | null
  name: string
  section: string
  sortOrder: number
}

interface StatementLineValues {
  bank: number
  cash: number
}

interface PreparedStatementData {
  opening: Map<string, StatementLineValues>
  months: Array<Map<string, StatementLineValues>>
  openingBank: number
  openingCash: number
}

const STATEMENT_SECTION_ORDER: Record<string, number> = {
  income: 1,
  intercompany: 2,
  capital: 3,
  programme: 4,
  recurrent: 5,
  remittance: 6,
}

const STATEMENT_MONTH_COLS = [
  ['G', 'H', 'I'],
  ['J', 'K', 'L'],
  ['M', 'N', 'O'],
  ['P', 'Q', 'R'],
  ['S', 'T', 'U'],
  ['V', 'W', 'X'],
  ['Y', 'Z', 'AA'],
  ['AB', 'AC', 'AD'],
  ['AE', 'AF', 'AG'],
  ['AH', 'AI', 'AJ'],
  ['AK', 'AL', 'AM'],
  ['AN', 'AO', 'AP'],
] as const
const STATEMENT_NUM_FMT = '#,##0;\\(#,##0\\);"-"'

function statementCol(index: number): string {
  let value = index
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

function statementLineKey(line: {
  account_id?: string | null
  sage_code?: string | null
  qb_code?: string | null
  name?: string | null
}): string {
  return (
    (line.account_id ? String(line.account_id) : '') ||
    `${String(line.sage_code ?? '')}|${String(line.qb_code ?? '')}|${String(line.name ?? '')}`
  )
}

function addStatementLineValue(
  map: Map<string, StatementLineValues>,
  key: string,
  line: { bank?: unknown; cash?: unknown },
): void {
  const current = map.get(key) ?? { bank: 0, cash: 0 }
  current.bank = round2(current.bank + Number(line.bank ?? 0))
  current.cash = round2(current.cash + Number(line.cash ?? 0))
  map.set(key, current)
}

function prepareStatementData(
  rows: MonthlySummary[],
  year: number,
): PreparedStatementData {
  const prevMonthKey = `${year - 1}-12`
  const currentMonths = Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
  )
  const opening = new Map<string, StatementLineValues>()
  const months = Array.from({ length: 12 }, () => new Map<string, StatementLineValues>())
  const currentRows = rows
    .filter((row) => currentMonths.includes(row.period_month.slice(0, 7)))
    .sort((a, b) => a.period_month.localeCompare(b.period_month))
  const firstCurrent = currentRows[0]
  const priorDecember = rows.find(
    (row) => row.scope_type === 'branch' && row.period_month.slice(0, 7) === prevMonthKey,
  )
  const openingBank = priorDecember
    ? Number(priorDecember.totals.opening_bank ?? 0)
    : Number(firstCurrent?.totals.opening_bank ?? 0)
  const openingCash = priorDecember
    ? Number(priorDecember.totals.opening_cash ?? 0)
    : Number(firstCurrent?.totals.opening_cash ?? 0)
  for (const summary of rows) {
    if (summary.scope_type !== 'branch') continue
    const monthKey = summary.period_month.slice(0, 7)
    const isOpening = monthKey === prevMonthKey
    const monthIndex = currentMonths.indexOf(monthKey)
    if (!isOpening && monthIndex < 0) continue
    const target = isOpening ? opening : months[monthIndex]!
    for (const line of summary.lines) {
      addStatementLineValue(target, statementLineKey(line), line)
    }
  }
  return {
    opening,
    months,
    openingBank: round2(openingBank),
    openingCash: round2(openingCash),
  }
}

function mergePreparedStatementData(
  items: PreparedStatementData[],
): PreparedStatementData {
  const opening = new Map<string, StatementLineValues>()
  const months = Array.from({ length: 12 }, () => new Map<string, StatementLineValues>())
  let openingBank = 0
  let openingCash = 0
  for (const item of items) {
    openingBank = round2(openingBank + item.openingBank)
    openingCash = round2(openingCash + item.openingCash)
    for (const [key, value] of item.opening) {
      const current = opening.get(key) ?? { bank: 0, cash: 0 }
      current.bank = round2(current.bank + value.bank)
      current.cash = round2(current.cash + value.cash)
      opening.set(key, current)
    }
    item.months.forEach((map, index) => {
      for (const [key, value] of map) {
        const current = months[index]!.get(key) ?? { bank: 0, cash: 0 }
        current.bank = round2(current.bank + value.bank)
        current.cash = round2(current.cash + value.cash)
        months[index]!.set(key, current)
      }
    })
  }
  return { opening, months, openingBank, openingCash }
}

function accountLineMetaFrom(summaries: MonthlySummary[]): StatementLineMeta[] {
  const map = new Map<string, StatementLineMeta>()
  for (const summary of summaries) {
    for (const line of summary.lines) {
      const key = statementLineKey(line)
      if (!map.has(key)) {
        map.set(key, {
          key,
          sage: line.sage_code ?? null,
          qb: line.qb_code ?? null,
          name: String(line.name ?? ''),
          section: String(line.section ?? ''),
          sortOrder: Number(line.sort_order ?? 0),
        })
      }
    }
  }
  return [...map.values()].sort(
    (a, b) =>
      (STATEMENT_SECTION_ORDER[a.section] ?? 99) -
        (STATEMENT_SECTION_ORDER[b.section] ?? 99) ||
      a.sortOrder - b.sortOrder ||
      a.name.localeCompare(b.name),
  )
}

function isTransferAccountName(name: string): boolean {
  const normalized = name.toLowerCase()
  return normalized.includes('bank withdrawal') || normalized.includes('cash lodgement')
}

function isBankWithdrawalName(name: string): boolean {
  return name.toLowerCase().includes('bank withdrawal')
}

type StatementRowPlan =
  | { kind: 'section'; id: string; letter: string; title: string }
  | { kind: 'bf'; id: string }
  | { kind: 'subheading'; id: string; title: string }
  | { kind: 'line'; id: string; account: StatementLineMeta }
  | { kind: 'total'; id: string; title: string; firstId: string; lastId: string }
  | { kind: 'outflowTotal'; id: string }
  | { kind: 'closing'; id: string }
  | { kind: 'blank'; id: string }
  | { kind: 'note'; id: string; text: string }

function buildYearlyFinancialStatementSheet(args: {
  sheetName: string
  title: string
  branchLabel: string
  year: number
  profile: YearlyStatementProfile
  data: PreparedStatementData
  accounts: StatementLineMeta[]
  tabColor: string
}): XlsxSheet {
  const { year, data, accounts } = args
  const areaName = cleanAreaName(args.profile.areaName) || 'Lagos North'
  const plan: StatementRowPlan[] = []
  let seq = 0
  type StatementPlanInput =
    | { id?: string; kind: 'section'; letter: string; title: string }
    | { id?: string; kind: 'bf' }
    | { id?: string; kind: 'subheading'; title: string }
    | { id?: string; kind: 'line'; account: StatementLineMeta }
    | { id?: string; kind: 'total'; title: string; firstId: string; lastId: string }
    | { id?: string; kind: 'outflowTotal' }
    | { id?: string; kind: 'closing' }
    | { id?: string; kind: 'blank' }
    | { id?: string; kind: 'note'; text: string }
  const addPlan = (row: StatementPlanInput): string => {
    const id = row.id ?? `r${seq++}`
    plan.push({ ...row, id } as StatementRowPlan)
    return id
  }
  const income = accounts.filter(
    (account) => account.section === 'income' && !isTransferAccountName(account.name),
  )
  const transfers = accounts.filter(
    (account) => account.section === 'income' && isTransferAccountName(account.name),
  )
  const intercompany = accounts.filter((account) => account.section === 'intercompany')
  const capital = accounts.filter((account) => account.section === 'capital')
  const programme = accounts.filter((account) => account.section === 'programme')
  const recurrent = accounts.filter((account) => account.section === 'recurrent')
  const remittance = accounts.filter((account) => account.section === 'remittance')

  addPlan({ kind: 'section', id: 'secA', letter: 'A', title: 'CASH  INFLOW' })
  addPlan({ kind: 'bf', id: 'bf' })
  for (const account of income) addPlan({ kind: 'line', account })
  if (intercompany.length > 0) {
    addPlan({ kind: 'subheading', title: 'Inter-Company' })
    for (const account of intercompany) addPlan({ kind: 'line', account })
  }
  if (transfers.length > 0) {
    addPlan({ kind: 'blank' })
    addPlan({ kind: 'subheading', title: 'Fund Transfers' })
    for (const account of transfers) addPlan({ kind: 'line', account })
  }
  const totalInflowFirst = 'bf'
  const totalInflowLast = plan[plan.length - 1]!.id
  addPlan({
    kind: 'total',
    id: 'totalInflow',
    title: 'TOTAL CASH INFLOW',
    firstId: totalInflowFirst,
    lastId: totalInflowLast,
  })
  addPlan({ kind: 'blank' })

  const sectionTotals: Array<{ letter: string; title: string; totalId: string }> = []
  for (const [letter, sectionTitle, lines] of [
    ['B', 'CAPITAL EXPENDITURE CASH OUTFLOW', capital],
    ['C', 'PROGRAMME EXPENDITURE OUTFLOW', programme],
    ['D', 'REVENUE EXPENDITURE OUTFLOW', recurrent],
    ['E', 'CASH REMITTANCE TO WECA', remittance],
  ] as const) {
    addPlan({ kind: 'section', letter, title: sectionTitle })
    const lineIds: string[] = []
    for (const account of lines) lineIds.push(addPlan({ kind: 'line', account }))
    const totalId = `total${letter}`
    if (lineIds.length > 0) {
      addPlan({
        kind: 'total',
        id: totalId,
        title: `TOTAL ${sectionTitle}`,
        firstId: lineIds[0]!,
        lastId: lineIds[lineIds.length - 1]!,
      })
    } else {
      addPlan({
        kind: 'total',
        id: totalId,
        title: `TOTAL ${sectionTitle}`,
        firstId: '',
        lastId: '',
      })
    }
    sectionTotals.push({ letter, title: sectionTitle, totalId })
    addPlan({ kind: 'blank' })
  }
  addPlan({ kind: 'outflowTotal', id: 'totalOutflow' })
  addPlan({ kind: 'closing', id: 'closing' })
  addPlan({ kind: 'blank' })
  addPlan({
    kind: 'note',
    text: 'Note: Opening column is the prior December rollover; each month Balance B/F links to the previous month Closing Balance.',
  })
  addPlan({
    kind: 'note',
    text: 'Note: Bank withdrawal cash side is the opposite of the bank movement; shaded cells are source figures.',
  })

  const rowNumbers = new Map<string, number>()
  plan.forEach((item, index) => rowNumbers.set(item.id, 8 + index))
  const totalInflowRow = rowNumbers.get('totalInflow')!
  const totalOutflowRow = rowNumbers.get('totalOutflow')!
  const closingRow = rowNumbers.get('closing')!

  const fillHeader = 'FF1F4E78'
  const fillInput = 'FFFFF2CC'
  const fillTotal = 'FFEDEDED'
  const fillSection = 'FFD9E1F2'
  const fillGreen = 'FFE2EFDA'
  const fillClosing = 'FFFCE4D6'
  const font = (bold = false, color = 'FF000000', size = 10) => ({
    name: 'Arial',
    size,
    bold,
    color,
  })
  const baseText = cellStyle({ font: font(), border: thinBorder('thin') })
  const boldText = cellStyle({ font: font(true), border: thinBorder('thin') })
  const inputStyle = cellStyle({
    font: font(false, 'FF0000FF'),
    fill: fillInput,
    numFmt: STATEMENT_NUM_FMT,
    border: thinBorder('thin'),
  })
  const totalCellStyle = cellStyle({
    font: font(true),
    fill: fillTotal,
    numFmt: STATEMENT_NUM_FMT,
    border: thinBorder('thin'),
  })
  const plainNumericStyle = cellStyle({
    font: font(),
    numFmt: STATEMENT_NUM_FMT,
    border: thinBorder('thin'),
  })
  const plainBoldNumericStyle = cellStyle({
    font: font(true),
    numFmt: STATEMENT_NUM_FMT,
    border: thinBorder('thin'),
  })
  const headerStyle = cellStyle({
    font: font(true, 'FFFFFFFF'),
    fill: fillHeader,
    border: thinBorder('thin'),
    horizontal: 'center',
    vertical: 'center',
    wrapText: true,
  })
  const sectionLetterStyle = cellStyle({
    font: font(true),
    fill: fillSection,
    border: thinBorder('thin'),
  })
  const sectionOpeningStyle = cellStyle({
    font: font(true),
    fill: fillTotal,
    border: thinBorder('thin'),
  })
  const sectionGroupStyle = cellStyle({
    font: font(true),
    fill: fillSection,
    border: thinBorder('thin'),
  })
  const greenText = cellStyle({
    font: font(true),
    fill: fillGreen,
    border: thinBorder('thin'),
  })
  const greenNumeric = cellStyle({
    font: font(true),
    fill: fillGreen,
    numFmt: STATEMENT_NUM_FMT,
    border: thinBorder('thin'),
  })
  const closingStyle = cellStyle({
    font: font(true),
    fill: fillClosing,
    numFmt: STATEMENT_NUM_FMT,
    border: {
      top: borderSide('thin'),
      bottom: { style: 'double', color: 'FF000000' },
    },
  })
  const closingTextStyle = cellStyle({
    font: font(true),
    fill: fillClosing,
    border: {
      top: borderSide('thin'),
      bottom: { style: 'double', color: 'FF000000' },
    },
  })
  const infoLabelStyle = cellStyle({ font: font(true) })
  const infoInputStyle = cellStyle({
    font: font(true, 'FF0000FF'),
    fill: fillInput,
  })
  const instructionStyle = cellStyle({ font: font() })

  const matrix: XlsxCellValue[][] = []
  const merges: string[] = []
  const rowFromMap = new Map<number, XlsxCellValue[]>()
  const setCell = (rowNo: number, col: number, value: XlsxCellValue): void => {
    let row = rowFromMap.get(rowNo)
    if (!row) {
      row = Array.from({ length: 45 }, () => undefined)
      rowFromMap.set(rowNo, row)
    }
    row[col - 1] = value
  }
  const ensureRow = (rowNo: number): XlsxCellValue[] => {
    let row = rowFromMap.get(rowNo)
    if (!row) {
      row = Array.from({ length: 45 }, () => undefined)
      rowFromMap.set(rowNo, row)
    }
    return row
  }
  // Header rows 1-7.
  setCell(
    1,
    1,
    valueCell(
      'APOSTOLIC FAITH CHURCH WECA HQTS',
      cellStyle({ font: font(true, 'FF000000', 13) }),
    ),
  )
  setCell(2, 1, valueCell(args.title, cellStyle({ font: font(true) })))
  setCell(3, 1, valueCell('AREA:', infoLabelStyle))
  setCell(3, 2, valueCell(String(areaName).toUpperCase(), infoInputStyle))
  setCell(3, 4, valueCell('YEAR:', infoLabelStyle))
  setCell(3, 5, valueCell(year, infoInputStyle))
  setCell(4, 1, valueCell('BRANCH:', infoLabelStyle))
  setCell(4, 2, valueCell(String(args.branchLabel).toUpperCase(), infoInputStyle))
  setCell(2, 7, valueCell('HOW TO USE:', infoLabelStyle))
  setCell(
    3,
    7,
    valueCell(
      'Type figures only in the shaded cells with blue text. Balance B/F, all totals, the cash side of Bank withdrawal and Balance C/F are formulas.',
      instructionStyle,
    ),
  )
  setCell(
    4,
    7,
    valueCell(
      "Each month's Balance B/F = previous month's Balance C/F (Bank and Cash separately). Opening column = the December statement supplied.",
      instructionStyle,
    ),
  )
  setCell(6, 1, valueCell('CODE/SAGE', headerStyle))
  setCell(6, 2, valueCell('CODE Q/B', headerStyle))
  setCell(6, 3, valueCell('DESCRIPTION', headerStyle))
  merges.push('A6:A7', 'B6:B7', 'C6:C7')
  const groupHeaderScroll = [
    `OPENING - DECEMBER ${year - 1}`,
    ...Array.from(
      { length: 12 },
      (_, index) =>
        `${monthName(`${year}-${String(index + 1).padStart(2, '0')}`).toUpperCase()} ${year}`,
    ),
    `YEAR TOTAL ${year}`,
  ]
  for (let group = 0; group < 14; group += 1) {
    const bankCol = 4 + group * 3
    const cashCol = bankCol + 1
    const totalCol = bankCol + 2
    const startLetter = statementCol(bankCol)
    const endLetter = statementCol(totalCol)
    merges.push(`${startLetter}6:${endLetter}6`)
    setCell(6, bankCol, valueCell(groupHeaderScroll[group]!, headerStyle))
    setCell(6, cashCol, blankCell(headerStyle))
    setCell(6, totalCol, blankCell(headerStyle))
    setCell(7, bankCol, valueCell('BANK', headerStyle))
    setCell(7, cashCol, valueCell('CASH', headerStyle))
    setCell(7, totalCol, valueCell('TOTAL', headerStyle))
  }
  const headerEndRow = 7
  for (let row = 1; row <= headerEndRow; row += 1) {
    const cells = ensureRow(row).map((value) => value ?? blankCell())
    for (let col = 1; col <= 45; col += 1) {
      if (cells[col - 1] === undefined || cells[col - 1] === null)
        cells[col - 1] = blankCell()
    }
    matrix[row - 1] = cells
  }

  // Prepare per-group per-line values and group flows.
  const lineValueForGroup = (accountKey: string, group: number): StatementLineValues => {
    if (group === 0) return data.opening.get(accountKey) ?? { bank: 0, cash: 0 }
    if (group <= 12)
      return data.months[group - 1]?.get(accountKey) ?? { bank: 0, cash: 0 }
    let bank = 0
    let cash = 0
    for (let month = 0; month < 12; month += 1) {
      const value = data.months[month]?.get(accountKey) ?? { bank: 0, cash: 0 }
      bank = round2(bank + value.bank)
      cash = round2(cash + value.cash)
    }
    return { bank, cash }
  }

  const rowById = (id: string): number => rowNumbers.get(id)!
  // Values for Balance B/F and closing chain, cached in group order.
  const bfValues: StatementLineValues[] = []
  const closingValues: StatementLineValues[] = []
  const totalInflowValues: StatementLineValues[] = []
  const totalOutflowValues: StatementLineValues[] = []
  for (let group = 0; group < 13; group += 1) {
    const bf =
      group === 0
        ? { bank: data.openingBank, cash: data.openingCash }
        : { bank: closingValues[group - 1]!.bank, cash: closingValues[group - 1]!.cash }
    bfValues[group] = bf
    const inflowBank = round2(
      bf.bank +
        [...income, ...intercompany, ...transfers].reduce((sum, account) => {
          const value = lineValueForGroup(account.key, group)
          return round2(sum + value.bank)
        }, 0),
    )
    const inflowCash = round2(
      bf.cash +
        [...income, ...intercompany, ...transfers].reduce((sum, account) => {
          const value = lineValueForGroup(account.key, group)
          const cash = isBankWithdrawalName(account.name) ? -value.bank : value.cash
          return round2(sum + cash)
        }, 0),
    )
    totalInflowValues[group] = { bank: inflowBank, cash: inflowCash }
    const outflowBank = round2(
      [...capital, ...programme, ...recurrent, ...remittance].reduce((sum, account) => {
        return round2(sum + lineValueForGroup(account.key, group).bank)
      }, 0),
    )
    const outflowCash = round2(
      [...capital, ...programme, ...recurrent, ...remittance].reduce((sum, account) => {
        return round2(sum + lineValueForGroup(account.key, group).cash)
      }, 0),
    )
    totalOutflowValues[group] = { bank: outflowBank, cash: outflowCash }
    closingValues[group] = {
      bank: round2(inflowBank - outflowBank),
      cash: round2(inflowCash - outflowCash),
    }
  }
  bfValues[13] = { bank: bfValues[1]!.bank, cash: bfValues[1]!.cash }
  totalInflowValues[13] = {
    bank: round2(
      bfValues[13]!.bank +
        [...income, ...intercompany, ...transfers].reduce(
          (sum, account) => round2(sum + lineValueForGroup(account.key, 13).bank),
          0,
        ),
    ),
    cash: round2(
      bfValues[13]!.cash +
        [...income, ...intercompany, ...transfers].reduce((sum, account) => {
          const value = lineValueForGroup(account.key, 13)
          return round2(
            sum + (isBankWithdrawalName(account.name) ? -value.bank : value.cash),
          )
        }, 0),
    ),
  }
  totalOutflowValues[13] = {
    bank: round2(
      [...capital, ...programme, ...recurrent, ...remittance].reduce(
        (sum, account) => round2(sum + lineValueForGroup(account.key, 13).bank),
        0,
      ),
    ),
    cash: round2(
      [...capital, ...programme, ...recurrent, ...remittance].reduce(
        (sum, account) => round2(sum + lineValueForGroup(account.key, 13).cash),
        0,
      ),
    ),
  }
  closingValues[13] = {
    bank: round2(totalInflowValues[13]!.bank - totalOutflowValues[13]!.bank),
    cash: round2(totalInflowValues[13]!.cash - totalOutflowValues[13]!.cash),
  }

  const monthBankCols = STATEMENT_MONTH_COLS.map((columns) => columns[0])
  const monthCashCols = STATEMENT_MONTH_COLS.map((columns) => columns[1])

  plan.forEach((item, index) => {
    const rowNo = 8 + index
    if (item.kind === 'section') {
      const cells = Array.from({ length: 45 }, (_, colIndex) => {
        const col = colIndex + 1
        if (col === 1 || col === 2) return valueCell(item.letter, sectionLetterStyle)
        if (col === 3) return valueCell(item.title, sectionLetterStyle)
        const group = Math.floor((col - 4) / 3)
        return blankCell(group === 0 ? sectionOpeningStyle : sectionGroupStyle)
      })
      rowFromMap.set(rowNo, cells)
      return
    }
    if (item.kind === 'blank') {
      rowFromMap.set(
        rowNo,
        Array.from({ length: 45 }, () => blankCell(baseText)),
      )
      return
    }
    if (item.kind === 'note') {
      const cells = Array.from({ length: 45 }, () => blankCell())
      cells[2] = valueCell(item.text, cellStyle({ font: font(false, 'FF000000', 9) }))
      rowFromMap.set(rowNo, cells)
      return
    }
    if (item.kind === 'subheading') {
      const cells = Array.from({ length: 45 }, () => blankCell(baseText))
      cells[2] = valueCell(item.title, boldText)
      rowFromMap.set(rowNo, cells)
      return
    }
    if (item.kind === 'bf') {
      const cells = Array.from({ length: 45 }, () => blankCell(baseText))
      cells[2] = valueCell('Balance Brought Forward', boldText)
      for (let group = 0; group < 14; group += 1) {
        const bankCol = 4 + group * 3
        const cashCol = bankCol + 1
        const totalCol = bankCol + 2
        const bankLetter = statementCol(bankCol)
        const cashLetter = statementCol(cashCol)
        const bankValue = bfValues[group]!.bank
        const cashValue = bfValues[group]!.cash
        if (group === 0) {
          cells[bankCol - 1] = valueCell(bankValue, inputStyle)
          cells[cashCol - 1] = valueCell(cashValue, inputStyle)
          cells[totalCol - 1] = formulaCell(
            `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
            round2(bankValue + cashValue),
            totalCellStyle,
          )
        } else if (group <= 12) {
          const previousGroup = group - 1
          const previousClosingBank = statementCol(4 + previousGroup * 3)
          const previousClosingCash = statementCol(5 + previousGroup * 3)
          cells[bankCol - 1] = formulaCell(
            `=${previousClosingBank}${closingRow}`,
            bankValue,
            plainBoldNumericStyle,
          )
          cells[cashCol - 1] = formulaCell(
            `=${previousClosingCash}${closingRow}`,
            cashValue,
            plainBoldNumericStyle,
          )
          cells[totalCol - 1] = formulaCell(
            `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
            round2(bankValue + cashValue),
            plainBoldNumericStyle,
          )
        } else {
          cells[bankCol - 1] = formulaCell(`=G${rowNo}`, bankValue, plainNumericStyle)
          cells[cashCol - 1] = formulaCell(`=H${rowNo}`, cashValue, plainNumericStyle)
          cells[totalCol - 1] = formulaCell(
            `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
            round2(bankValue + cashValue),
            plainNumericStyle,
          )
        }
      }
      rowFromMap.set(rowNo, cells)
      return
    }
    if (item.kind === 'line') {
      const cells = Array.from({ length: 45 }, () => blankCell(baseText))
      cells[0] = valueCell(item.account.sage ?? '', baseText)
      cells[1] = valueCell(item.account.qb ?? '', baseText)
      cells[2] = valueCell(item.account.name, baseText)
      const bankWithdrawal = isBankWithdrawalName(item.account.name)
      for (let group = 0; group < 14; group += 1) {
        const bankCol = 4 + group * 3
        const cashCol = bankCol + 1
        const totalCol = bankCol + 2
        const bankLetter = statementCol(bankCol)
        const cashLetter = statementCol(cashCol)
        const value = lineValueForGroup(item.account.key, group)
        if (group === 13) {
          const bankFormula = `=${monthBankCols.map((col) => `${col}${rowNo}`).join('+')}`
          const cashFormula = `=${monthCashCols.map((col) => `${col}${rowNo}`).join('+')}`
          const totalValue = round2(value.bank + value.cash)
          cells[bankCol - 1] = formulaCell(bankFormula, value.bank, plainNumericStyle)
          cells[cashCol - 1] = formulaCell(cashFormula, value.cash, plainNumericStyle)
          cells[totalCol - 1] = formulaCell(
            `=${statementCol(bankCol)}${rowNo}+${statementCol(cashCol)}${rowNo}`,
            totalValue,
            plainNumericStyle,
          )
        } else {
          if (bankWithdrawal) {
            cells[bankCol - 1] = valueCell(value.bank, inputStyle)
            cells[cashCol - 1] = formulaCell(
              `=-${bankLetter}${rowNo}`,
              round2(-value.bank),
              inputStyle,
            )
            cells[totalCol - 1] = formulaCell(
              `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
              round2(value.bank - value.bank),
              totalCellStyle,
            )
          } else {
            cells[bankCol - 1] = valueCell(value.bank, inputStyle)
            cells[cashCol - 1] = valueCell(value.cash, inputStyle)
            cells[totalCol - 1] = formulaCell(
              `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
              round2(value.bank + value.cash),
              totalCellStyle,
            )
          }
        }
      }
      rowFromMap.set(rowNo, cells)
      return
    }
    if (item.kind === 'total') {
      const cells = Array.from({ length: 45 }, () => blankCell(greenText))
      const firstRow = item.firstId ? rowById(item.firstId) : null
      const lastRow = item.lastId ? rowById(item.lastId) : null
      cells[0] = blankCell(greenText)
      cells[1] = blankCell(greenText)
      cells[2] = valueCell(item.title, greenText)
      for (let group = 0; group < 14; group += 1) {
        const bankCol = 4 + group * 3
        const cashCol = bankCol + 1
        const totalCol = bankCol + 2
        const bankLetter = statementCol(bankCol)
        const cashLetter = statementCol(cashCol)
        let bankValue = 0
        let cashValue = 0
        if (item.id === 'totalInflow') {
          bankValue =
            group === 13 ? totalInflowValues[13]!.bank : totalInflowValues[group]!.bank
          cashValue =
            group === 13 ? totalInflowValues[13]!.cash : totalInflowValues[group]!.cash
        } else {
          const sectionLetter = item.id.slice(-1)
          const sections: Record<string, StatementLineMeta[]> = {
            B: capital,
            C: programme,
            D: recurrent,
            E: remittance,
          }
          const sectionAccounts = sections[sectionLetter] ?? []
          for (const account of sectionAccounts) {
            const value = lineValueForGroup(account.key, group)
            bankValue = round2(bankValue + value.bank)
            cashValue = round2(
              cashValue + (isBankWithdrawalName(account.name) ? -value.bank : value.cash),
            )
          }
        }
        const firstCellRow = firstRow
        const lastCellRow = lastRow
        if (firstCellRow && lastCellRow) {
          cells[bankCol - 1] = formulaCell(
            `=SUM(${bankLetter}${firstCellRow}:${bankLetter}${lastCellRow})`,
            bankValue,
            greenNumeric,
          )
          cells[cashCol - 1] = formulaCell(
            `=SUM(${cashLetter}${firstCellRow}:${cashLetter}${lastCellRow})`,
            cashValue,
            greenNumeric,
          )
        } else {
          cells[bankCol - 1] = valueCell(bankValue, greenNumeric)
          cells[cashCol - 1] = valueCell(cashValue, greenNumeric)
        }
        cells[totalCol - 1] = formulaCell(
          `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
          round2(bankValue + cashValue),
          greenNumeric,
        )
      }
      rowFromMap.set(rowNo, cells)
      return
    }
    if (item.kind === 'outflowTotal') {
      const cells = Array.from({ length: 45 }, () => blankCell(greenText))
      cells[2] = valueCell('TOTAL EXPENDITURE OUTFLOW (B+C+D+E)', greenText)
      const totals = sectionTotals.map((section) => rowById(section.totalId))
      for (let group = 0; group < 14; group += 1) {
        const bankCol = 4 + group * 3
        const cashCol = bankCol + 1
        const totalCol = bankCol + 2
        const bankLetter = statementCol(bankCol)
        const cashLetter = statementCol(cashCol)
        const bankValue = totalOutflowValues[group]!.bank
        const cashValue = totalOutflowValues[group]!.cash
        cells[bankCol - 1] = formulaCell(
          `=${totals.map((row) => `${bankLetter}${row}`).join('+')}`,
          bankValue,
          greenNumeric,
        )
        cells[cashCol - 1] = formulaCell(
          `=${totals.map((row) => `${cashLetter}${row}`).join('+')}`,
          cashValue,
          greenNumeric,
        )
        cells[totalCol - 1] = formulaCell(
          `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
          round2(bankValue + cashValue),
          greenNumeric,
        )
      }
      rowFromMap.set(rowNo, cells)
      return
    }
    if (item.kind === 'closing') {
      const cells = Array.from({ length: 45 }, () => blankCell(closingTextStyle))
      cells[2] = valueCell('BALANCE CARRIED FORWARD  A-(B+C+D+E)', closingTextStyle)
      for (let group = 0; group < 14; group += 1) {
        const bankCol = 4 + group * 3
        const cashCol = bankCol + 1
        const totalCol = bankCol + 2
        const bankLetter = statementCol(bankCol)
        const cashLetter = statementCol(cashCol)
        const bankValue = closingValues[group]!.bank
        const cashValue = closingValues[group]!.cash
        cells[bankCol - 1] = formulaCell(
          `=${bankLetter}${totalInflowRow}-${bankLetter}${totalOutflowRow}`,
          bankValue,
          closingStyle,
        )
        cells[cashCol - 1] = formulaCell(
          `=${cashLetter}${totalInflowRow}-${cashLetter}${totalOutflowRow}`,
          cashValue,
          closingStyle,
        )
        cells[totalCol - 1] = formulaCell(
          `=${bankLetter}${rowNo}+${cashLetter}${rowNo}`,
          round2(bankValue + cashValue),
          closingStyle,
        )
      }
      rowFromMap.set(rowNo, cells)
      return
    }
  })

  // Assemble matrix in row order (1..max row).
  const lastRow = 8 + plan.length - 1
  for (let row = 1; row <= lastRow; row += 1) {
    const cells = rowFromMap.get(row) ?? Array.from({ length: 45 }, () => blankCell())
    const padded = Array.from({ length: 45 }, (_, index) => cells[index] ?? blankCell())
    matrix[row - 1] = padded
  }

  const widths: Record<number, number> = { 1: 11, 2: 10, 3: 44 }
  for (let col = 4; col <= 45; col += 1) widths[col] = 13
  return {
    name: args.sheetName,
    matrix: matrix.slice(0, lastRow),
    widths,
    merges,
    rowHeights: { 1: 16.8, 6: 30 },
    defaultRowHeight: 15,
    freezePane: 'D8',
    showGridLines: false,
    tabColor: args.tabColor,
    orientation: 'landscape',
    paperSize: 9,
    centerHorizontally: true,
    margins: {
      left: 0.2362204724,
      right: 0.2362204724,
      top: 0.4615623705,
      bottom: 0.5077186075,
      header: 0,
      footer: 0,
    },
  }
}

export function buildYearlyFinancialStatementWorkbook(args: {
  year: number
  summaries: MonthlySummary[]
  branches: YearlyStatementBranch[]
  profile: YearlyStatementProfile
}): Buffer {
  const { year, summaries } = args
  const used = new Set<string>()
  const sheets: XlsxSheet[] = []
  const accounts = accountLineMetaFrom(summaries)
  const preparedByBranch = args.branches.map((branch) => {
    const branchRows = summaries.filter(
      (row) => row.scope_type === 'branch' && row.scope_id === branch.id,
    )
    return { branch, rows: branchRows, data: prepareStatementData(branchRows, year) }
  })
  const consolidatedData = mergePreparedStatementData(
    preparedByBranch.map((entry) => entry.data),
  )
  sheets.push(
    buildYearlyFinancialStatementSheet({
      sheetName: uniqueSheetName('CONSOLIDATION', used),
      title: 'CONSOLIDATED YEARLY FINANCIAL STATEMENT - JANUARY TO DECEMBER',
      branchLabel: `ALL BRANCHES (${args.branches.length})`,
      year,
      profile: args.profile,
      data: consolidatedData,
      accounts,
      tabColor: 'FF00B050',
    }),
  )
  for (const entry of preparedByBranch) {
    sheets.push(
      buildYearlyFinancialStatementSheet({
        sheetName: uniqueSheetName(entry.branch.name, used),
        title: 'BRANCH YEARLY FINANCIAL STATEMENT - JANUARY TO DECEMBER',
        branchLabel: entry.branch.name,
        year,
        profile: args.profile,
        data: entry.data,
        accounts,
        tabColor: 'FFFF0000',
      }),
    )
  }
  return buildXlsx(sheets)
}

// ---------------------------------------------------------------------------
// Professional budget variance workbook (all chart-of-account lines).
// ---------------------------------------------------------------------------

export interface BudgetComparisonRow {
  account: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  budget: number
  actual: number
  annualized: number
  variance: number
  variance_pct: number | null
  interpretation: string
}

export interface BudgetWorkbookScope {
  id: string
  aggregate?: boolean
  branch_budgets?: number
  scope_type: string
  scope_id: string
  scope_name: string | null
  fiscal_year: number
  status: string
  notes?: string | null
  comparison: {
    quarters: number[]
    months_selected: number[]
    rows: BudgetComparisonRow[]
    totals: { budget: number; actual: number; annualized: number } | null
  }
}

const BUDGET_SECTION_ORDER: Record<string, number> = {
  income: 1,
  intercompany: 2,
  capital: 3,
  programme: 4,
  recurrent: 5,
  remittance: 6,
}

const BUDGET_SECTION_LABELS: Record<string, string> = {
  income: 'Income',
  intercompany: 'Inter-Company',
  capital: 'Capital Expenditure',
  programme: 'Programme Expenditure',
  recurrent: 'Revenue Expenditure',
  remittance: 'Remittance',
}

function budgetMoney(value: number): string {
  return `₦${round2(value).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function budgetExplanation(row: BudgetComparisonRow, total = false): string {
  if (row.budget === 0 && row.actual === 0) {
    return 'No budget or actual recorded for this account.'
  }
  if (row.budget === 0) {
    return `Actual activity of ${budgetMoney(row.actual)} recorded with no budget allocated.`
  }
  if (Math.abs(row.variance) < 0.005) {
    return 'Annualized actual is on budget.'
  }
  const direction = row.variance > 0 ? 'above' : 'below'
  const pct =
    row.variance_pct === null
      ? ''
      : ` (${(Math.abs(row.variance_pct) * 100).toFixed(1)}%)`
  return `${total ? 'Overall ' : ''}${row.interpretation}: annualized actual is ${budgetMoney(Math.abs(row.variance))} ${direction} budget${pct}.`
}

export function buildBudgetVarianceWorkbook(args: {
  budget: BudgetWorkbookScope
  profile: YearlyStatementProfile
  quarterLabels: string
  downloadDate?: string
}): Buffer {
  const { budget, profile } = args
  const rows = [...budget.comparison.rows].sort(
    (a, b) =>
      (BUDGET_SECTION_ORDER[a.section] ?? 99) - (BUDGET_SECTION_ORDER[b.section] ?? 99) ||
      String(a.sage_code ?? a.qb_code ?? '').localeCompare(
        String(b.sage_code ?? b.qb_code ?? ''),
      ) ||
      a.name.localeCompare(b.name),
  )
  const totals =
    budget.comparison.totals ??
    rows.reduce(
      (sum, row) => ({
        budget: round2(sum.budget + row.budget),
        actual: round2(sum.actual + row.actual),
        annualized: round2(sum.annualized + row.annualized),
      }),
      { budget: 0, actual: 0, annualized: 0 },
    )
  const totalVariance = round2(totals.annualized - totals.budget)
  const totalVariancePct = totals.budget > 0 ? totalVariance / totals.budget : null
  const favourableCount = rows.filter((row) => row.interpretation === 'Favourable').length
  const adverseCount = rows.filter((row) => row.interpretation === 'Adverse').length
  const areaName = cleanAreaName(profile.areaName) || 'Lagos North'
  const signatureDate = lagosSignatureDate(args.downloadDate)

  const headerFill = 'FF1F4E78'
  const totalFill = 'FFE2EFDA'
  const goodFill = 'FFE2EFDA'
  const badFill = 'FFFCE4D6'
  const neutralFill = 'FFEDEDED'
  const summaryLabelFill = 'FFD9E1F2'
  const moneyFmt = '#,##0.00;[Red](#,##0.00);"-";@'
  const signedMoneyFmt = '#,##0.00;[Red](#,##0.00);"-";@'
  const percentFmt = '0.0%;[Red](0.0%);"-";@'
  const font = (size = 10, bold = false, color = 'FF000000') => ({
    name: 'Arial',
    size,
    bold,
    color,
  })
  const baseBorder = thinBorder('thin')
  const textStyle = cellStyle({ font: font(), border: baseBorder })
  const headerStyle = cellStyle({
    font: font(10, true, 'FFFFFFFF'),
    fill: headerFill,
    border: baseBorder,
    horizontal: 'center',
    vertical: 'center',
    wrapText: true,
  })
  const numberStyle = cellStyle({
    font: font(),
    border: baseBorder,
    numFmt: moneyFmt,
    horizontal: 'right',
  })
  const varianceStyle = cellStyle({
    font: font(),
    border: baseBorder,
    numFmt: signedMoneyFmt,
    horizontal: 'right',
  })
  const percentStyle = cellStyle({
    font: font(),
    border: baseBorder,
    numFmt: percentFmt,
    horizontal: 'right',
  })
  const centerStyle = cellStyle({
    font: font(),
    border: baseBorder,
    horizontal: 'center',
  })

  const matrix: XlsxCellValue[][] = []
  const merges: string[] = []
  const rowsCount = 11
  const pushRow = (cells: XlsxCellValue[]) => {
    matrix.push([
      ...cells,
      ...Array.from({ length: Math.max(0, rowsCount - cells.length) }, () => blankCell()),
    ])
  }
  const titleStyle = cellStyle({
    font: font(14, true),
    horizontal: 'center',
    vertical: 'center',
  })
  const subtitleStyle = cellStyle({
    font: font(12, true),
    horizontal: 'center',
    vertical: 'center',
  })
  const infoStyle = cellStyle({
    font: font(10, true),
    horizontal: 'center',
    vertical: 'center',
  })
  pushRow([valueCell('APOSTOLIC FAITH CHURCH – WECA HEADQUARTERS', titleStyle)])
  merges.push('A1:K1')
  pushRow([valueCell('BUDGET VARIANCE ANALYSIS', subtitleStyle)])
  merges.push('A2:K2')
  pushRow([])
  const scopeLabel =
    budget.scope_type === 'zone'
      ? `ZONE: ${String(budget.scope_name ?? budget.scope_id).toUpperCase()}`
      : budget.scope_type === 'area'
        ? `AREA: ${String(areaName).toUpperCase()}`
        : `BRANCH: ${String(budget.scope_name ?? budget.scope_id).toUpperCase()}`
  const infoRow = matrix.length + 1
  pushRow([
    valueCell(`AREA: ${String(areaName).toUpperCase()}`, infoStyle),
    blankCell(),
    blankCell(),
    valueCell(scopeLabel, infoStyle),
    blankCell(),
    blankCell(),
    valueCell(`YEAR: ${budget.fiscal_year}`, infoStyle),
    blankCell(),
    valueCell(`PERIOD: ${args.quarterLabels.toUpperCase()}`, infoStyle),
    blankCell(),
    blankCell(),
  ])
  merges.push(
    `A${infoRow}:C${infoRow}`,
    `D${infoRow}:F${infoRow}`,
    `G${infoRow}:H${infoRow}`,
    `I${infoRow}:K${infoRow}`,
  )
  pushRow([])
  pushRow([])

  // Summary cards.
  const summaryLabelRow = matrix.length + 1
  const summaryValueRow = summaryLabelRow + 1
  const summaryLabelStyle = cellStyle({
    font: font(9, true, 'FF1F4E78'),
    fill: summaryLabelFill,
    border: baseBorder,
    horizontal: 'center',
    vertical: 'center',
    wrapText: true,
  })
  const summaryValueStyle = cellStyle({
    font: font(11, true),
    fill: totalFill,
    border: baseBorder,
    horizontal: 'center',
    vertical: 'center',
    numFmt: moneyFmt,
  })
  const summaryPercentStyle = cellStyle({
    font: font(11, true),
    fill: totalFill,
    border: baseBorder,
    horizontal: 'center',
    vertical: 'center',
    numFmt: percentFmt,
  })
  const summaryIntStyle = cellStyle({
    font: font(11, true),
    fill: totalFill,
    border: baseBorder,
    horizontal: 'center',
    vertical: 'center',
    numFmt: '0',
  })
  const summaryCards: Array<{
    label: string
    start: number
    end: number
    value: XlsxCellValue
    style: XlsxStyle
  }> = [
    {
      label: 'FULL-YEAR BUDGET',
      start: 1,
      end: 2,
      value: valueCell(totals.budget, summaryValueStyle),
      style: summaryValueStyle,
    },
    {
      label: 'ACTUAL TO DATE',
      start: 3,
      end: 4,
      value: valueCell(totals.actual, summaryValueStyle),
      style: summaryValueStyle,
    },
    {
      label: 'ANNUALIZED FORECAST',
      start: 5,
      end: 6,
      value: valueCell(totals.annualized, summaryValueStyle),
      style: summaryValueStyle,
    },
    {
      label: 'FORECAST VARIANCE',
      start: 7,
      end: 8,
      value: valueCell(totalVariance, summaryValueStyle),
      style: summaryValueStyle,
    },
    {
      label: 'VARIANCE %',
      start: 9,
      end: 9,
      value:
        totalVariancePct === null
          ? valueCell('—', summaryValueStyle)
          : valueCell(totalVariancePct, summaryPercentStyle),
      style: summaryPercentStyle,
    },
    {
      label: 'FAVOURABLE / ADVERSE',
      start: 10,
      end: 11,
      value: valueCell(`${favourableCount} / ${adverseCount}`, summaryIntStyle),
      style: summaryIntStyle,
    },
  ]
  const labelRow: XlsxCellValue[] = Array.from({ length: rowsCount }, () =>
    blankCell(summaryLabelStyle),
  )
  const valueRow: XlsxCellValue[] = Array.from({ length: rowsCount }, () =>
    blankCell(summaryValueStyle),
  )
  for (const card of summaryCards) {
    labelRow[card.start - 1] = valueCell(card.label, summaryLabelStyle)
    for (let col = card.start + 1; col <= card.end; col += 1) {
      labelRow[col - 1] = blankCell(summaryLabelStyle)
    }
    valueRow[card.start - 1] = card.value
    for (let col = card.start + 1; col <= card.end; col += 1) {
      valueRow[col - 1] = blankCell(card.style)
    }
    if (card.end > card.start) {
      merges.push(
        `${statementCol(card.start)}${summaryLabelRow}:${statementCol(card.end)}${summaryLabelRow}`,
        `${statementCol(card.start)}${summaryValueRow}:${statementCol(card.end)}${summaryValueRow}`,
      )
    }
  }
  pushRow(labelRow)
  pushRow(valueRow)
  pushRow([])

  const headerRow = matrix.length + 1
  pushRow([
    valueCell('SECTION', headerStyle),
    valueCell('CODE/SAGE', headerStyle),
    valueCell('CODE Q/B', headerStyle),
    valueCell('CHART OF ACCOUNT / DESCRIPTION', headerStyle),
    valueCell('FULL-YEAR BUDGET (₦)', headerStyle),
    valueCell('ACTUAL TO DATE (₦)', headerStyle),
    valueCell('ANNUALIZED ACTUAL (₦)', headerStyle),
    valueCell('VARIANCE (₦)', headerStyle),
    valueCell('VARIANCE %', headerStyle),
    valueCell('INTERPRETATION', headerStyle),
    valueCell('VARIANCE EXPLANATION', headerStyle),
  ])
  const firstDataRow = matrix.length + 1
  for (const row of rows) {
    const interp = row.interpretation || '—'
    const interpFill =
      interp === 'Favourable' ? goodFill : interp === 'Adverse' ? badFill : neutralFill
    const interpStyle = cellStyle({
      font: font(
        10,
        true,
        interp === 'Favourable'
          ? 'FF006100'
          : interp === 'Adverse'
            ? 'FF9C0006'
            : 'FF000000',
      ),
      fill: interpFill,
      border: baseBorder,
      horizontal: 'center',
    })
    pushRow([
      valueCell(BUDGET_SECTION_LABELS[row.section] ?? row.section, textStyle),
      valueCell(row.sage_code ?? '', centerStyle),
      valueCell(row.qb_code ?? '', centerStyle),
      valueCell(row.name, textStyle),
      valueCell(round2(row.budget), numberStyle),
      valueCell(round2(row.actual), numberStyle),
      valueCell(round2(row.annualized), numberStyle),
      valueCell(round2(row.variance), varianceStyle),
      row.variance_pct === null
        ? valueCell('—', centerStyle)
        : valueCell(row.variance_pct, percentStyle),
      valueCell(interp, interpStyle),
      valueCell(budgetExplanation(row), textStyle),
    ])
  }
  const lastDataRow = matrix.length
  const hasRows = lastDataRow >= firstDataRow
  const totalRow = matrix.length + 1
  const totalTextStyle = cellStyle({
    font: font(10, true),
    fill: totalFill,
    border: baseBorder,
    horizontal: 'right',
  })
  const totalLeftStyle = cellStyle({
    font: font(10, true),
    fill: totalFill,
    border: baseBorder,
    horizontal: 'left',
  })
  const totalNumberStyle = cellStyle({
    font: font(10, true),
    fill: totalFill,
    border: baseBorder,
    numFmt: moneyFmt,
    horizontal: 'right',
  })
  const totalPercentStyle = cellStyle({
    font: font(10, true),
    fill: totalFill,
    border: baseBorder,
    numFmt: percentFmt,
    horizontal: 'right',
  })
  const totalInterpretationStyle = cellStyle({
    font: font(10, true),
    fill: totalFill,
    border: baseBorder,
    horizontal: 'center',
  })
  const totalInterpretation =
    Math.abs(totalVariance) < 0.005
      ? 'On budget'
      : totalVariance >= 0
        ? 'Favourable'
        : 'Adverse'
  pushRow([
    valueCell('TOTAL', totalLeftStyle),
    blankCell(totalTextStyle),
    blankCell(totalTextStyle),
    valueCell('Total across all chart-of-account lines', totalLeftStyle),
    hasRows
      ? formulaCell(
          `=SUM(E${firstDataRow}:E${lastDataRow})`,
          totals.budget,
          totalNumberStyle,
        )
      : valueCell(totals.budget, totalNumberStyle),
    hasRows
      ? formulaCell(
          `=SUM(F${firstDataRow}:F${lastDataRow})`,
          totals.actual,
          totalNumberStyle,
        )
      : valueCell(totals.actual, totalNumberStyle),
    hasRows
      ? formulaCell(
          `=SUM(G${firstDataRow}:G${lastDataRow})`,
          totals.annualized,
          totalNumberStyle,
        )
      : valueCell(totals.annualized, totalNumberStyle),
    formulaCell(`=G${totalRow}-E${totalRow}`, totalVariance, totalNumberStyle),
    totals.budget > 0
      ? formulaCell(
          `=H${totalRow}/E${totalRow}`,
          totalVariancePct ?? 0,
          totalPercentStyle,
        )
      : valueCell('—', totalTextStyle),
    valueCell(totalInterpretation, totalInterpretationStyle),
    valueCell(
      budgetExplanation(
        {
          account: 'TOTAL',
          sage_code: null,
          qb_code: null,
          name: 'Total',
          section: 'total',
          budget: totals.budget,
          actual: totals.actual,
          annualized: totals.annualized,
          variance: totalVariance,
          variance_pct: totalVariancePct,
          interpretation: totalInterpretation,
        },
        true,
      ),
      totalLeftStyle,
    ),
  ])
  merges.push(`A${totalRow}:C${totalRow}`)

  pushRow([])
  pushRow([
    valueCell(
      `Generated ${signatureDate} · Budget status: ${budget.status}${budget.notes ? ` · Notes: ${budget.notes}` : ''}`,
      cellStyle({ font: font(9, false, 'FF595959'), vertical: 'center' }),
    ),
  ])
  merges.push(`A${matrix.length}:K${matrix.length}`)

  return buildXlsx([
    {
      name: 'Budget Variance',
      matrix,
      widths: {
        1: 20,
        2: 12,
        3: 12,
        4: 42,
        5: 17,
        6: 17,
        7: 19,
        8: 17,
        9: 12,
        10: 16,
        11: 60,
      },
      merges,
      rowHeights: { 1: 22, 2: 18, [headerRow]: 30 },
      defaultRowHeight: 16,
      freezePane: `E${headerRow + 1}`,
      showGridLines: false,
      tabColor: 'FF00B050',
      orientation: 'landscape',
      paperSize: 9,
      centerHorizontally: true,
      margins: {
        left: 0.2362204724,
        right: 0.2362204724,
        top: 0.4615623705,
        bottom: 0.5077186075,
        header: 0,
        footer: 0,
      },
    },
  ])
}
