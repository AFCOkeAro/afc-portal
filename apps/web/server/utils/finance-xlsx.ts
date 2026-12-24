import type { MonthlySummary, SummaryLine } from './finance-summary'
import { buildXlsx, type XlsxCellValue, type XlsxSheet } from './xlsx'

const SECTION_TITLES: Record<string, string> = {
  income: 'CASH  INFLOW',
  intercompany: 'Inter-Company',
  capital: 'CAPITAL EXPENDITURE CASH OUTFLOW',
  programme: 'PROGRAMME EXPENDITURE OUTFLOW',
  recurrent: 'REVENUE EXPENDITURE OUTFLOW',
  remittance: 'REMITTANCES',
}

function monthLabel(month: string): string {
  const [year, monthNo] = month.split('-').map(Number)
  return new Date(Date.UTC(year!, monthNo! - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function shortMonthLabel(month: string): string {
  const [year, monthNo] = month.split('-').map(Number)
  return new Date(Date.UTC(year!, monthNo! - 1, 1)).toLocaleString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  let base = String(raw || 'Sheet')
    .replaceAll('[', ' ')
    .replaceAll(']', ' ')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28)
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

function money(value: unknown, digits = 2): number {
  const number = Number(value ?? 0)
  if (!Number.isFinite(number)) return 0
  const factor = 10 ** digits
  return Math.round((number + Number.EPSILON) * factor) / factor
}

function lineValue(line: SummaryLine | undefined): [number, number, number] {
  if (!line) return [0, 0, 0]
  return [money(line.bank), money(line.cash), money(line.total)]
}

function addLineRow(
  matrix: XlsxCellValue[][],
  line: SummaryLine | undefined,
  fallback: { sage?: string; qb?: string; name: string },
): void {
  const [bank, cash, total] = lineValue(line)
  matrix.push([
    line?.sage_code ?? fallback.sage ?? '',
    line?.qb_code ?? fallback.qb ?? '',
    line?.name ?? fallback.name,
    bank,
    cash,
    total,
  ])
}

function sectionRows(
  summary: MonthlySummary,
  sections: string[],
  includeZero = true,
): Array<{ section: string; lines: SummaryLine[] }> {
  return sections.map((section) => ({
    section,
    lines: summary.lines
      .filter(
        (line) =>
          line.section === section &&
          (includeZero || line.total !== 0 || line.bank !== 0 || line.cash !== 0),
      )
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
  }))
}

function buildWorkbookSheet(
  summary: MonthlySummary,
  context: { scopeName: string; branchAreaName?: string; year: string },
): XlsxSheet {
  const isArea = summary.scope_type === 'area'
  const title = isArea
    ? 'AREA MONTHLY FINANCIAL STATEMENT'
    : 'BRANCH MONTHLY FINANCIAL STATEMENT'
  const label = isArea ? 'AREA' : 'BRANCH'
  const matrix: XlsxCellValue[][] = []
  matrix.push([null, null, 'APOSTOLIC FAITH CHURCH WECA HQTS'])
  matrix.push([null, null, title])
  matrix.push([null, `${label}:`, context.scopeName, 'YEAR:', context.year])
  matrix.push([
    null,
    'AREA:',
    context.branchAreaName ?? '',
    'MONTH:',
    monthLabel(summary.period_month),
  ])
  matrix.push(['CODE/SAGE', 'CODE Q/B', 'DESCRIPTION', 'BANK', 'CASH', 'TOTAL'])

  // Section A — cash inflow, including opening balance and fund transfers.
  matrix.push(['A', 'A', 'CASH  INFLOW'])
  matrix.push([
    '',
    '',
    'Balance Brought Forward',
    money(summary.totals.opening_bank),
    money(summary.totals.opening_cash),
    money(summary.totals.opening_bank + summary.totals.opening_cash),
  ])
  const inflowSections = isArea ? ['income', 'intercompany'] : ['income']
  const inflowRows: Array<{
    line?: SummaryLine
    fallback?: { sage?: string; qb?: string; name: string }
  }> = []
  let sectionStarted = false
  for (const group of sectionRows(summary, inflowSections)) {
    if (group.section === 'intercompany') {
      matrix.push(['', '', 'Inter-Company'])
    }
    for (const line of group.lines) {
      addLineRow(matrix, line, { name: line.name })
      inflowRows.push({ line })
    }
    if (group.section === 'income' && !sectionStarted) sectionStarted = true
  }
  // Include visible accounts that were filtered out (zero-valued) in full
  // template exports when lines are present only for non-zero summary rows.
  if (summary.lines.length === 0) {
    matrix.push(['', '', 'Tithes & Offering', 0, 0, 0])
  }
  const bankIn = money(summary.totals.opening_bank + summary.totals.bank_inflow)
  const cashIn = money(summary.totals.opening_cash + summary.totals.cash_inflow)
  matrix.push(['', '', 'TOTAL CASH INFLOW ', bankIn, cashIn, money(bankIn + cashIn)])

  // Section B/C/D — expenditure sections.
  const expenseTotals: Record<string, { bank: number; cash: number; total: number }> = {}
  for (const section of ['capital', 'programme', 'recurrent']) {
    matrix.push(['', '', SECTION_TITLES[section] ?? section.toUpperCase()])
    const bankStart = matrix.length
    for (const line of summary.lines
      .filter((row) => row.section === section)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))) {
      addLineRow(matrix, line, { name: line.name })
    }
    const bank = money(
      summary.totals[
        section === 'recurrent'
          ? 'bank_expenditure'
          : ('bank_expenditure' as keyof MonthlySummary['totals'])
      ],
    )
    // Compute section values from its own lines so the sheet is self-checking.
    const sectionLines = summary.lines.filter((row) => row.section === section)
    const sBank = money(sectionLines.reduce((t, row) => t + row.bank, 0))
    const sCash = money(sectionLines.reduce((t, row) => t + row.cash, 0))
    // For recurrent, exclude capital/programme from the total; each section
    // is summed independently.
    matrix.push([
      '',
      '',
      `TOTAL ${SECTION_TITLES[section]}`,
      sBank,
      sCash,
      money(sBank + sCash),
    ])
    expenseTotals[section] = { bank: sBank, cash: sCash, total: money(sBank + sCash) }
    void bankStart
    void bank
  }

  // Section E — remittances.
  matrix.push(['E', 'E', 'REMITTANCES'])
  const remittanceLines = summary.lines.filter((row) => row.section === 'remittance')
  for (const line of remittanceLines.sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
  )) {
    addLineRow(matrix, line, { name: line.name })
  }
  const remBank = money(remittanceLines.reduce((t, row) => t + row.bank, 0))
  const remCash = money(remittanceLines.reduce((t, row) => t + row.cash, 0))
  matrix.push([
    '',
    '',
    'TOTAL CASH REMITTANCE  ',
    remBank,
    remCash,
    money(remBank + remCash),
  ])
  const totalOutBank = money(
    Object.values(expenseTotals).reduce((t, row) => t + row.bank, 0) + remBank,
  )
  const totalOutCash = money(
    Object.values(expenseTotals).reduce((t, row) => t + row.cash, 0) + remCash,
  )
  matrix.push([
    '',
    '',
    'TOTAL EXPENDITURE  OUTFLOW (B+C+D+E) ',
    totalOutBank,
    totalOutCash,
    money(totalOutBank + totalOutCash),
  ])
  matrix.push([
    '',
    '',
    'BALANCE CARRIED FORWARD (A-(B+C+D+E)) ',
    money(bankIn - totalOutBank),
    money(cashIn - totalOutCash),
    money(bankIn + cashIn - totalOutBank - totalOutCash),
  ])

  matrix.push([])
  matrix.push(['', '', 'COMPLETE THE SECTION MONTHLY'])
  matrix.push(['', '', 'BANK ACCOUNTS '])
  matrix.push(['', 'BANK', 'ACCOUNT NAME / NUMBER', 'OPENING BALANCE', '', ''])
  const configuredAccounts = summary.bank_accounts ?? []
  if (configuredAccounts.length > 0) {
    for (const account of configuredAccounts) {
      matrix.push([
        '',
        account.bank_name,
        `${account.account_name}${account.account_number ? ` · ${account.account_number}` : ''}`,
        money(account.opening_balance ?? 0),
        '',
        '',
      ])
    }
  } else {
    matrix.push(['', '', 'No bank account configured for this scope', '', '', ''])
  }
  matrix.push([
    '',
    '',
    'Balance brought forward (auto)',
    '',
    '',
    money(summary.totals.opening_bank),
  ])
  matrix.push([
    '',
    '',
    'Bank inflow less outflow (auto)',
    '',
    '',
    money(summary.totals.closing_bank),
  ])
  matrix.push(['', '', 'Cash in hand', '', '', money(summary.totals.closing_cash)])
  matrix.push([
    '',
    '',
    'TOTAL BALANCE AVAILABLE',
    '',
    '',
    money(summary.totals.closing_total),
  ])
  matrix.push([
    '',
    '',
    'Attendance (devotional monthly total)',
    '',
    '',
    summary.attendance.total,
  ])
  matrix.push([
    '',
    '',
    'Attendance weeks present / expected',
    '',
    `${summary.attendance.weeks_present}/${summary.attendance.expected_weeks}`,
    '',
  ])
  matrix.push([
    '',
    '',
    'Weekly remittance weeks captured / expected',
    '',
    `${summary.remittance.captured_weeks}/${summary.remittance.expected_weeks}`,
    '',
  ])
  matrix.push([
    '',
    '',
    'Flags',
    '',
    summary.flags.length ? summary.flags.join(', ') : 'complete',
    '',
  ])
  matrix.push([])
  matrix.push(['', '', 'G. Sec/Treasurer', '', 'Branch Pastor', ''])
  matrix.push(['', '', 'Signature', '', 'Signature', ''])
  matrix.push(['', '', 'Date', '', 'Date', ''])
  matrix.push(['', '', 'Prepared in duplicate after the close of the month.'])
  matrix.push([
    '',
    '',
    'Generated by AFC Portal — WECA 2026 formula',
    '',
    summary.formula_version,
    '',
  ])

  const widths: Record<number, number> = { 1: 14, 2: 12, 3: 46, 4: 16, 5: 16, 6: 16 }
  return { name: 'BRANCH', matrix, widths }
}

export function buildFinanceWorkbook(args: {
  summaries: MonthlySummary[]
  months: string[]
  scopeType: 'branch' | 'zone' | 'area'
  consolidated?: MonthlySummary[]
  branchSummaries?: MonthlySummary[]
  branchNames?: Map<string, string>
}): Buffer {
  const { summaries, months, scopeType } = args
  const used = new Set<string>()
  const sheets: XlsxSheet[] = []
  const monthList =
    months.length > 0 ? months : [...new Set(summaries.map((s) => s.period_month))].sort()
  const singleMonth = monthList.length === 1

  const monthPart = (month: string) => (singleMonth ? '' : shortMonthLabel(month))
  const sheetName = (base: string, month?: string) => {
    const parts = [base, month && monthPart(month) ? monthPart(month) : '']
      .filter(Boolean)
      .join(' ')
    return sanitizeSheetName(parts, used)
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
        const sheet = buildWorkbookSheet(consolidated, {
          scopeName: consolidated.scope_name,
          branchAreaName: consolidated.scope_name,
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

  // Every branch in scope gets its own branch-template sheet, per month.
  const branchRows = summaries.filter((row) => row.scope_type === 'branch')
  const branchIds = [...new Set(branchRows.map((row) => row.scope_id))]
  if (scopeType === 'branch' && branchIds.length === 1) {
    const branchId = branchIds[0]!
    for (const month of monthList) {
      const row = branchRows.find(
        (entry) => entry.scope_id === branchId && entry.period_month === month,
      )
      if (!row) continue
      const sheet = buildWorkbookSheet(row, {
        scopeName: row.scope_name,
        branchAreaName: '',
        year: month.slice(0, 4),
      })
      sheet.name = singleMonth
        ? sanitizeSheetName('BRANCH', used)
        : sheetName(shortMonthLabel(month))
      sheets.push(sheet)
    }
  } else {
    for (const month of monthList) {
      const rows = branchByMonth.get(month) ?? []
      for (const row of rows.sort((a, b) => a.scope_name.localeCompare(b.scope_name))) {
        const sheet = buildWorkbookSheet(row, {
          scopeName: row.scope_name,
          branchAreaName: args.branchNames?.get(row.scope_id) ?? '',
          year: month.slice(0, 4),
        })
        sheet.name = sheetName(row.scope_name, month)
        sheets.push(sheet)
      }
    }
  }

  if (sheets.length === 0) {
    const empty = buildWorkbookSheet(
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
        } as MonthlySummary),
      { scopeName: 'No data', year: months[0]?.slice(0, 4) ?? '' },
    )
    empty.name = sanitizeSheetName(scopeType === 'area' ? 'AREA' : 'BRANCH', used)
    sheets.push(empty)
  }
  return buildXlsx(sheets)
}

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

/**
 * Consolidated monthly financial summary workbook matching the linked Google
 * Sheet: one sheet per month with zones/branches, attendance, Tithes & Offering,
 * 10%/20% MF bands, intervention, area projects, savings and Faith City.
 */
export function buildMonthlySummaryWorkbook(
  summaries: MonthlySummary[],
  months: string[],
): Buffer {
  const sheets: XlsxSheet[] = []
  const used = new Set<string>()
  const monthList =
    months.length > 0
      ? months
      : [...new Set(summaries.map((row) => row.period_month))].sort()
  for (const month of monthList) {
    const [year, monthNo] = month.split('-').map(Number)
    const rows = summaries
      .filter((row) => row.scope_type === 'branch' && row.period_month === month)
      .sort(
        (a, b) =>
          String(a.zone_name ?? '').localeCompare(String(b.zone_name ?? '')) ||
          a.scope_name.localeCompare(b.scope_name),
      )
    const matrix: XlsxCellValue[][] = []
    matrix.push(['APOSTOLIC FAITH CHURCH – WECA HEADQUARTERS'])
    matrix.push(['MONTHLY SUMMARY'])
    matrix.push([
      'AREA',
      rows[0]?.zone_name ? 'ALL AREAS' : 'ALL AREAS',
      'MONTH',
      MONTH_NAMES[(monthNo ?? 1) - 1] ?? month,
      'YEAR',
      String(year ?? ''),
    ])
    matrix.push([
      'ZONES',
      '#',
      'BRANCHES',
      'TOTAL MONTHLY ATTENDANCE',
      'TOTAL MONTHLY TITHE & OFFERING INCOME',
      '10% MF (N25,000 – N74,999.99)',
      '20% MF (N75,000 AND ABOVE)',
      '10% INTERVENTION FUND',
      '5% AREA PROJECTS',
      '5% SAVINGS FUND',
      'FAITH CITY PROJECT',
    ])
    matrix.push(['', '', '', '', '₦', '₦', '₦', '₦', '₦', '₦', '₦'])
    let currentZone = ''
    let zoneIndex = 0
    const totals = new Array<number>(8).fill(0)
    for (const row of rows) {
      const zone = String(row.zone_name ?? '—')
      if (zone !== currentZone) {
        currentZone = zone
        zoneIndex = 0
      }
      zoneIndex += 1
      const values = [
        money(row.attendance.total),
        money(row.tithes_offerings.total),
        money(row.mf_low),
        money(row.mf_high),
        money(row.intervention_due),
        money(row.area_retained),
        money(row.savings_retained),
        money(row.faith_city),
      ]
      values.forEach((value, index) => {
        totals[index] = money(totals[index]! + value)
      })
      matrix.push([zoneIndex === 1 ? zone : '', zoneIndex, row.scope_name, ...values])
    }
    matrix.push(['TOTAL', rows.length, '', ...totals.map((value) => money(value))])
    matrix.push([])
    matrix.push(['SUMMARY'])
    matrix.push([
      'MF- N25,000-N74,999.99 @ 10% CONTRIBUTION',
      '',
      '',
      '',
      money(totals[2]!),
    ])
    matrix.push([
      'MF- N75,000 and Above @ 20% CONTRIBUTION',
      '',
      '',
      '',
      money(totals[3]!),
    ])
    matrix.push(['INTERVENTION – 10% CONTRIBUTION', '', '', '', money(totals[4]!)])
    const baseName = MONTH_NAMES[(monthNo ?? 1) - 1] ?? `${monthNo ?? 1}`
    let sheetName = baseName.slice(0, 31)
    let suffix = 2
    while (used.has(sheetName.toLowerCase())) {
      const next = `${baseName} ${suffix}`.slice(0, 31)
      sheetName = next
      suffix += 1
    }
    used.add(sheetName.toLowerCase())
    sheets.push({
      name: sheetName,
      matrix,
      widths: {
        1: 18,
        2: 6,
        3: 26,
        4: 16,
        5: 22,
        6: 24,
        7: 24,
        8: 20,
        9: 16,
        10: 16,
        11: 18,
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
