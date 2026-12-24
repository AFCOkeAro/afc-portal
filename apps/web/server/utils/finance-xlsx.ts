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
  const boldTextStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
    border: thinBorder('thin'),
  })
  const boldNumberStyle = cellStyle({
    font: { name: 'Ebrima', size: 10, bold: true, color: 'FF000000' },
    numFmt: moneyFmt,
    border: thinBorder('thin'),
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
    const numberStyle = line.bold ? boldNumberStyle : lineNumberStyle
    pushRow([
      valueCell(line.sage_code ?? '', textStyle),
      valueCell(line.qb_code ?? '', textStyle),
      valueCell(line.name, textStyle),
      valueCell(bank, numberStyle),
      valueCell(cash, numberStyle),
      formulaCell(
        isArea ? `=+D${rowNumber}+E${rowNumber}` : `=D${rowNumber}+E${rowNumber}`,
        total,
        numberStyle,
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
        branchAreaName: row.zone_name ?? '',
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
          branchAreaName: args.branchNames?.get(row.scope_id) ?? row.zone_name ?? '',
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
        '–\u00a0\u00a0\u00a0\u00a0 Signature……………………………….….…….',
        summaryTextStyle(12, false, undefined, 'left', 'center'),
      ),
      ...Array.from({ length: 4 }, () => blankCell()),
      valueCell(
        '      – Signature……………………..…..……………….',
        summaryTextStyle(12, true, undefined, 'left', 'center'),
      ),
      ...Array.from({ length: 5 }, () => blankCell()),
    ])
    pushBlank()
    pushRow([
      valueCell(
        `–\u00a0\u00a0\u00a0\u00a0 Date……………………………………..……….. ${signatureDate}`,
        summaryTextStyle(12, false, undefined, 'left', 'center'),
      ),
      ...Array.from({ length: 4 }, () => blankCell()),
      valueCell(
        `      – Date…………………………………….………….. ${signatureDate}`,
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

export function buildYearlyStatementWorkbook(args: {
  year: number
  summaries: MonthlySummary[]
  branches: YearlyStatementBranch[]
  profile: YearlyStatementProfile
}): Buffer {
  const { year, summaries, branches, profile } = args
  const months = Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
  )
  const monthColumns = ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M']
  const used = new Set<string>()
  const sheets: XlsxSheet[] = []
  const areaName = cleanAreaName(profile.areaName) || 'Lagos North'
  const overseerLabel = `${profile.overseerActing ? 'Acting ' : ''}Overseer – Name: ${profile.overseerName?.trim() || '—'}`
  const treasurerLabel = `${profile.treasurerActing ? 'Acting ' : ''}Treasurer – Name: ${profile.treasurerName?.trim() || '—'}`

  for (const branch of branches) {
    const branchMonths = new Map<string, MonthlySummary>()
    for (const summary of summaries) {
      if (summary.scope_type === 'branch' && summary.scope_id === branch.id) {
        branchMonths.set(summary.period_month.slice(0, 7), summary)
      }
    }
    const matrix: XlsxCellValue[][] = []
    const merges: string[] = ['A1:N1', 'A2:N2', 'A3:C3', 'D3:H3', 'I3:N3']
    const pushRow = (row: XlsxCellValue[]) => {
      matrix.push(row)
      return matrix.length
    }
    const pushBlank = () => pushRow(Array.from({ length: 14 }, () => blankCell()))
    const titleStyle = (size: number) =>
      summaryTextStyle(size, true, undefined, 'center', 'center')
    const infoStyle = summaryTextStyle(12, true, undefined, 'center', 'center')

    pushRow([
      valueCell('APOSTOLIC FAITH CHURCH – WECA HEADQUARTERS', titleStyle(14)),
      ...Array.from({ length: 13 }, () => blankCell()),
    ])
    pushRow([
      valueCell('CONSOLIDATED YEARLY STATEMENT', titleStyle(12)),
      ...Array.from({ length: 13 }, () => blankCell()),
    ])
    pushRow([
      valueCell(`AREA: ${String(areaName).toUpperCase()}`, infoStyle),
      blankCell(),
      blankCell(),
      valueCell(`BRANCH: ${String(branch.name).toUpperCase()}`, infoStyle),
      blankCell(),
      blankCell(),
      blankCell(),
      blankCell(),
      valueCell(`YEAR: ${year}`, infoStyle),
      ...Array.from({ length: 5 }, () => blankCell()),
    ])
    pushBlank()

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
      ...months.map((_, index) =>
        valueCell(
          monthName(months[index]!).toUpperCase(),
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
      blankCell(
        summaryTextStyle(11, false, sideBorder({ left: 'medium', right: 'thin' })),
      ),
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
      pushRow([
        valueCell(title, sectionStyle()),
        ...Array.from({ length: 13 }, () => blankCell()),
      ])
    }

    const pushMetric = (
      key: string,
      label: string,
      getter: (summary: MonthlySummary) => number,
      options: { format?: 'money' | 'count'; totalMode?: 'sum' | 'last' } = {},
    ): void => {
      const rowNo = matrix.length + 1
      rowMap[key] = rowNo
      const isCount = options.format === 'count'
      const style = isCount ? countStyle : moneyStyle
      const totalStyle = isCount ? totalCountStyle : totalMoneyStyle
      const values = months.map((month) => {
        const summary = branchMonths.get(month)
        return summary ? round2(getter(summary)) : 0
      })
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

    const pushFormulaMetric = (
      key: string,
      label: string,
      monthFormula: (column: string) => string,
      monthValue: (summary: MonthlySummary | undefined) => number,
      annualTotalMode: 'sum' | 'last' = 'sum',
    ): void => {
      const rowNo = matrix.length + 1
      rowMap[key] = rowNo
      const values = months.map((month, index) => {
        const col = monthColumns[index]!
        const summary = branchMonths.get(month)
        return {
          formula: monthFormula(col),
          value: round2(monthValue(summary)),
        }
      })
      const totalValue =
        annualTotalMode === 'last'
          ? (values[values.length - 1]?.value ?? 0)
          : round2(values.reduce((sum, entry) => sum + entry.value, 0))
      pushRow([
        valueCell(label, labelStyle()),
        ...values.map((entry) => formulaCell(entry.formula, entry.value, moneyStyle())),
        annualTotalMode === 'last'
          ? formulaCell(`=M${rowNo}`, totalValue, totalMoneyStyle())
          : formulaCell(`=SUM(B${rowNo}:M${rowNo})`, totalValue, totalMoneyStyle()),
      ])
    }

    pushSection('ATTENDANCE')
    pushMetric(
      'attendance',
      'Total Monthly Attendance',
      (summary) => summary.attendance.total,
      {
        format: 'count',
      },
    )

    pushSection('TITHES, OFFERINGS & REMITTANCES')
    pushMetric(
      'tithes',
      'Total Tithe & Offering Income',
      (summary) => summary.tithes_offerings.total,
    )
    pushMetric('mfLow', 'Missionary Fund – 20% Contribution', (summary) => summary.mf_low)
    pushMetric(
      'mfHigh',
      'Missionary Fund – 10% Contribution',
      (summary) => summary.mf_high,
    )
    pushMetric(
      'intervention',
      'Intervention Fund – 10% Contribution',
      (summary) => summary.intervention_due,
    )
    pushMetric('area', 'Area Projects – 5%', (summary) => summary.area_retained)
    pushMetric('savings', 'Savings Fund – 5%', (summary) => summary.savings_retained)
    pushMetric('faith', 'Faith City Project', (summary) => summary.faith_city)
    pushFormulaMetric(
      'totalDue',
      'TOTAL REMITTANCE DUE',
      (col) =>
        `=${col}${rowMap.mfLow}+${col}${rowMap.mfHigh}+${col}${rowMap.intervention}+${col}${rowMap.faith}`,
      (summary) => summary?.total_due ?? 0,
    )
    pushMetric(
      'remittancePaid',
      'Remittance Paid / Recorded',
      (summary) => summary.totals.total_remittance,
    )
    const balanceDueRow = matrix.length + 1
    rowMap.balanceDue = balanceDueRow
    {
      const totalDueRow = rowMap.totalDue!
      const paidRow = rowMap.remittancePaid!
      const values = months.map((month, index) => {
        const summary = branchMonths.get(month)
        const due = summary ? round2(summary.total_due) : 0
        const paid = summary ? round2(summary.totals.total_remittance) : 0
        return {
          formula: `=${monthColumns[index]}${totalDueRow}-${monthColumns[index]}${paidRow}`,
          value: round2(due - paid),
        }
      })
      const annualValue = round2(values.reduce((sum, entry) => sum + entry.value, 0))
      pushRow([
        valueCell('BALANCE DUE', labelStyle()),
        ...values.map((entry) => formulaCell(entry.formula, entry.value, moneyStyle())),
        formulaCell(
          `=SUM(B${balanceDueRow}:M${balanceDueRow})`,
          annualValue,
          totalMoneyStyle(),
        ),
      ])
    }

    pushSection('CASH POSITION')
    pushMetric('inflow', 'Total Cash Inflow', (summary) => summary.totals.total_inflow)
    pushMetric(
      'outflow',
      'Total Expenditure Outflow',
      (summary) => summary.totals.total_outflow,
    )
    pushMetric(
      'closingBank',
      'Closing Bank Balance',
      (summary) => summary.totals.closing_bank,
      {
        totalMode: 'last',
      },
    )
    pushMetric(
      'closingCash',
      'Closing Cash Balance',
      (summary) => summary.totals.closing_cash,
      {
        totalMode: 'last',
      },
    )
    {
      const bankRow = rowMap.closingBank!
      const cashRow = rowMap.closingCash!
      const closingTotalRow = matrix.length + 1
      rowMap.closingTotal = closingTotalRow
      const values = months.map((month, index) => {
        const summary = branchMonths.get(month)
        const bank = summary ? round2(summary.totals.closing_bank) : 0
        const cash = summary ? round2(summary.totals.closing_cash) : 0
        return {
          formula: `=${monthColumns[index]}${bankRow}+${monthColumns[index]}${cashRow}`,
          value: round2(bank + cash),
        }
      })
      const yearEnd = values[values.length - 1]?.value ?? 0
      pushRow([
        valueCell('CLOSING TOTAL BALANCE', labelStyle()),
        ...values.map((entry) => formulaCell(entry.formula, entry.value, moneyStyle())),
        formulaCell(`=M${closingTotalRow}`, yearEnd, totalMoneyStyle()),
      ])
    }

    pushBlank()
    pushBlank()
    const summaryRow = matrix.length + 1
    const boxBorder = () =>
      sideBorder({ left: 'thin', right: 'thin', top: 'thin', bottom: 'thin' })
    const boxLabelStyle = (bold = false) =>
      summaryTextStyle(11, bold, boxBorder(), 'left', 'center')
    const boxValueStyle = (bold = true) =>
      summaryTextStyle(11, bold, boxBorder(), 'center', 'center', '#,##0.00')
    const pushBoxLine = (
      rowNumber: number,
      label: string,
      amount: XlsxCellValue,
      bold = false,
    ): void => {
      merges.push(`A${rowNumber}:M${rowNumber}`)
      const blankStyle = summaryTextStyle(11, false, boxBorder())
      pushRow([
        valueCell(label, boxLabelStyle(bold)),
        ...Array.from({ length: 12 }, () => blankCell(blankStyle)),
        amount,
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
      key: string
      value: (summary: MonthlySummary | undefined) => number
      bold?: boolean
    }> = [
      {
        label: 'TOTAL TITHE & OFFERING INCOME',
        key: 'tithes',
        value: (summary) => summary?.tithes_offerings.total ?? 0,
      },
      {
        label: 'TOTAL REMITTANCE DUE',
        key: 'totalDue',
        value: (summary) => summary?.total_due ?? 0,
      },
      {
        label: 'TOTAL CASH INFLOW',
        key: 'inflow',
        value: (summary) => summary?.totals.total_inflow ?? 0,
      },
      {
        label: 'TOTAL EXPENDITURE OUTFLOW',
        key: 'outflow',
        value: (summary) => summary?.totals.total_outflow ?? 0,
      },
      {
        label: 'YEAR-END TOTAL BALANCE',
        key: 'closingTotal',
        value: (summary) => (summary ? summary.totals.closing_total : 0),
        bold: true,
      },
    ]
    for (let index = 0; index < summaryItems.length; index += 1) {
      const item = summaryItems[index]!
      const rowNo = matrix.length + 1
      const annualValue = months.reduce((sum, month) => {
        if (item.key === 'closingTotal') return sum
        const summary = branchMonths.get(month)
        return round2(sum + item.value(summary))
      }, 0)
      const value =
        item.key === 'closingTotal'
          ? (branchMonths.get(months[months.length - 1]!)?.totals.closing_total ?? 0)
          : annualValue
      pushBoxLine(
        rowNo,
        item.label,
        formulaCell(`=N${rowMap[item.key]!}`, value, boxValueStyle(item.bold === true)),
        item.bold === true,
      )
    }

    pushBlank()
    pushBlank()
    const signatureStyle = (bold: boolean) =>
      summaryTextStyle(11, bold, undefined, 'center', undefined)
    const blankBetween = (count: number) =>
      Array.from({ length: count }, () => blankCell())
    pushRow([
      valueCell(overseerLabel, signatureStyle(true)),
      ...blankBetween(6),
      valueCell(treasurerLabel, signatureStyle(true)),
      ...blankBetween(6),
    ])
    pushRow([valueCell(' ', signatureStyle(true)), ...blankBetween(13)])
    pushRow([
      valueCell(
        '– Signature……………………………….….…….',
        summaryTextStyle(11, false, undefined, 'left', 'center'),
      ),
      ...blankBetween(6),
      valueCell(
        '– Signature……………………..…..……………….',
        summaryTextStyle(11, true, undefined, 'left', 'center'),
      ),
      ...blankBetween(6),
    ])
    pushBlank()
    pushRow([
      valueCell(
        '– Date……………………………………..………..',
        summaryTextStyle(11, false, undefined, 'left', 'center'),
      ),
      ...blankBetween(6),
      valueCell(
        '– Date…………………………………….…………..',
        summaryTextStyle(11, true, undefined, 'left', 'center'),
      ),
      ...blankBetween(6),
    ])

    const widths: Record<number, number> = { 1: 38 }
    for (let col = 2; col <= 13; col += 1) widths[col] = 15.5
    widths[14] = 18.5
    sheets.push({
      name: uniqueSheetName(branch.name, used),
      matrix,
      widths,
      merges,
      rowHeights: { 1: 18.75, 2: 14.25, 3: 8, 4: 5 },
      defaultRowHeight: 15.75,
      freezePane: 'B7',
      showGridLines: false,
      tabColor: 'FFFF0000',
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
      name: 'YEARLY STATEMENT',
      matrix: [['CONSOLIDATED YEARLY STATEMENT'], ['No branches in this selection']],
      widths: { 1: 42 },
    })
  }
  return buildXlsx(sheets)
}
