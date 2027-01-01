import type { H3Event } from 'h3'
import type { FinanceQuarter } from '@afc/shared'
import { financeQuarterSetMonths, parseFinanceQuarters } from '@afc/shared'
import type { PortalScope } from './portal'
import { listItems } from './portal'
import { adminFetch } from './finance-templates'
import {
  CURRENT_WECA_FORMULA_VERSION,
  computeWecaMonthly,
  getCurrentWecaFormula,
  moneyNumber,
  parseFiscalYear,
  roundMoney,
} from './finance-real'

export interface SummaryLine {
  account_id: string | null
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  sort_order: number
  bank: number
  cash: number
  total: number
}

export interface AttendanceSummary {
  total: number
  expected_weeks: number
  weeks_present: number
  incomplete: boolean
  missing_dates: string[]
  missing_weeks: number[]
}

export interface RemittanceWeekStatus {
  week_no: number
  week_date: string
  status: string
  approval_status: string
  no_entry: boolean
  row_id: string | null
}

export interface RemittanceCompleteness {
  expected_weeks: number
  captured_weeks: number
  confirmed_weeks: number
  missing_weeks: number[]
  pending_approval_weeks: number[]
  no_entry_weeks: number[]
  incomplete: boolean
  weeks: RemittanceWeekStatus[]
}

export interface WeeklyInflowRow {
  week_no: number
  week_date: string
  bank: number
  cash: number
  tithes_total: number
  other_bank: number
  other_cash: number
  other_total: number
  total: number
  status: string
  approval_status: string
  no_entry: boolean
}

export interface BankAccountSummary {
  id?: string
  bank_name: string
  account_name: string
  account_number: string | null
  opening_balance?: number
}

export interface MonthlySummaryTotals {
  opening_bank: number
  opening_cash: number
  bank_inflow: number
  cash_inflow: number
  total_inflow: number
  bank_expenditure: number
  cash_expenditure: number
  total_expenditure: number
  bank_remittance: number
  cash_remittance: number
  total_remittance: number
  bank_outflow: number
  cash_outflow: number
  total_outflow: number
  closing_bank: number
  closing_cash: number
  closing_total: number
}

export interface MonthlySummary {
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  scope_name: string
  period_month: string
  is_consolidated: boolean
  formula_version: string
  zone_name?: string | null
  lines: SummaryLine[]
  tithes_offerings: { bank: number; cash: number; total: number }
  weekly_inflows: WeeklyInflowRow[]
  bank_accounts: BankAccountSummary[]
  mf: number | null
  mf_low: number
  mf_high: number
  area_retained: number
  savings_retained: number
  intervention_due: number
  faith_city: number
  total_due: number
  totals: MonthlySummaryTotals
  attendance: AttendanceSummary
  remittance: RemittanceCompleteness
  branch_settings: { pays_intervention: boolean }
  flags: string[]
  branch_count?: number
}

interface RawAccount {
  id: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  scope_level: string
  sort_order: number
  active: boolean
}

interface RawBranch {
  id: string
  name: string
  code?: string | null
  zone: string | null
  area: string | null
  zone_name?: string | null
}

interface RangeFinanceRows {
  weekly: Array<Record<string, unknown>>
  inflows: Array<Record<string, unknown>>
  expenses: Array<Record<string, unknown>>
  transfers: Array<Record<string, unknown>>
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export function todayDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}

export function dateKey(value: unknown): string {
  return String(value ?? '').slice(0, 10)
}

export function addDays(date: string, days: number): string {
  const parsed = new Date(`${dateKey(date)}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return dateKey(date)
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return parsed.toISOString().slice(0, 10)
}

export function monthKey(value: unknown): string {
  const raw = String(value ?? '')
  if (/^\d{4}-\d{2}/.test(raw)) return raw.slice(0, 7)
  return raw.slice(0, 7)
}

export function monthFirstDate(month: string): string {
  return `${month}-01`
}

export function daysInMonth(month: string): number {
  const [year, monthNo] = month.split('-').map(Number)
  return new Date(Date.UTC(year!, monthNo!, 0)).getUTCDate()
}

export function sundayDatesInMonth(month: string): string[] {
  const [year, monthNo] = month.split('-').map(Number)
  const days = daysInMonth(month)
  const dates: string[] = []
  for (let day = 1; day <= days; day += 1) {
    const date = new Date(Date.UTC(year!, monthNo! - 1, day))
    if (date.getUTCDay() === 0) {
      dates.push(`${month}-${String(day).padStart(2, '0')}`)
    }
  }
  return dates
}

/** Sundays that have occurred by today; future Sundays are not yet due. */
export function dueSundayDatesInMonth(month: string, now: Date = new Date()): string[] {
  const today = todayDateKey(now)
  return sundayDatesInMonth(month).filter((date) => date <= today)
}

/** Sunday of week N in the selected month (the first Sunday + 7*(n-1)). */
export function weekSundayForMonth(month: string, weekNo: number): string {
  const [year, monthNo] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year!, monthNo! - 1, 1))
  const offset = (7 - first.getUTCDay()) % 7
  const day = 1 + offset + (Math.max(1, weekNo) - 1) * 7
  const date = new Date(Date.UTC(year!, monthNo! - 1, day))
  return date.toISOString().slice(0, 10)
}

/** A week ends on the Saturday following its Sunday week date. */
export function weekEndFor(weekDate: string): string {
  return addDays(weekDate, 6)
}

export function isFutureDate(date: string, now: Date = new Date()): boolean {
  const key = dateKey(date)
  return DATE_KEY_RE.test(key) && key > todayDateKey(now)
}

/** Delayed past-week lodging: the week has ended before today. */
export function isLateWeekDate(weekDate: string, now: Date = new Date()): boolean {
  const key = dateKey(weekDate)
  if (!DATE_KEY_RE.test(key)) return false
  return todayDateKey(now) > weekEndFor(key)
}

export function canApproveLateWeek(scope: PortalScope): boolean {
  return (
    scope.isArea ||
    scope.roles.includes('super_admin') ||
    scope.roles.includes('area_admin') ||
    scope.roles.includes('zone_admin') ||
    scope.zoneIds.length > 0
  )
}

export function parseSummaryMonths(
  event: H3Event,
  yearFallback = new Date().getFullYear(),
): { year: number; months: string[] } {
  const query = getQuery(event)
  const year = parseFiscalYear(query.year, yearFallback)
  const rawMonth = typeof query.month === 'string' ? query.month.trim() : ''
  if (rawMonth) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Month must be YYYY-MM',
        data: { code: 'month_invalid' },
      })
    }
    return { year: Number(rawMonth.slice(0, 4)), months: [rawMonth] }
  }
  const rawMonths = typeof query.months === 'string' ? query.months.trim() : ''
  if (rawMonths) {
    const parsed = rawMonths
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    if (
      parsed.length === 0 ||
      parsed.some((month) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Months must be a comma list of YYYY-MM values',
        data: { code: 'month_invalid' },
      })
    }
    return { year, months: [...new Set(parsed)].sort() }
  }
  const quarters: FinanceQuarter[] = parseFinanceQuarters(query.quarters) ?? [1, 2, 3, 4]
  const months = financeQuarterSetMonths(quarters).map(
    (monthNo) => `${year}-${String(monthNo).padStart(2, '0')}`,
  )
  return { year, months }
}

async function loadRawFinanceRows(
  event: H3Event,
  scope: PortalScope,
  branchIds: string[],
): Promise<RangeFinanceRows> {
  const filter = { branch: { _in: branchIds } }
  const [weekly, inflows, expenses, transfers] = await Promise.all([
    listItems<Record<string, unknown>>(event, scope, 'finance_weekly_remittances', {
      filter,
      fields: [
        'id',
        'branch',
        'period_month',
        'week_no',
        'week_date',
        'bank_amount',
        'cash_amount',
        'tithes_offerings',
        'no_entry',
        'payments',
        'status',
        'approval_status',
        'late_approval_required',
        'late_reason',
        'approved_by',
        'approved_at',
        'notes',
      ],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_inflows', {
      filter: { scope_type: { _eq: 'branch' }, scope_id: { _in: branchIds } },
      fields: [
        'id',
        'scope_type',
        'scope_id',
        'period_month',
        'entry_date',
        'week_no',
        'account',
        'bank_amount',
        'cash_amount',
        'note',
      ],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_expenses', {
      filter: { scope_type: { _eq: 'branch' }, scope_id: { _in: branchIds } },
      fields: [
        'id',
        'scope_type',
        'scope_id',
        'period_month',
        'expense_date',
        'week_no',
        'account',
        'bank_amount',
        'cash_amount',
        'payee',
        'reference',
        'bank',
        'note',
        'status',
      ],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_transfers', {
      filter: { scope_type: { _eq: 'branch' }, scope_id: { _in: branchIds } },
      fields: [
        'id',
        'scope_type',
        'scope_id',
        'period_month',
        'transfer_date',
        'kind',
        'amount',
        'reference',
        'note',
      ],
      limit: -1,
    }),
  ])
  return {
    weekly: weekly.data,
    inflows: inflows.data,
    expenses: expenses.data,
    transfers: transfers.data,
  }
}

async function loadScopeScopedRows(
  event: H3Event,
  scope: PortalScope,
  scopeType: 'branch' | 'area',
  scopeId: string,
): Promise<RangeFinanceRows> {
  const [inflows, expenses, transfers] = await Promise.all([
    listItems<Record<string, unknown>>(event, scope, 'finance_inflows', {
      filter: { scope_type: { _eq: scopeType }, scope_id: { _eq: scopeId } },
      fields: ['*'],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_expenses', {
      filter: { scope_type: { _eq: scopeType }, scope_id: { _eq: scopeId } },
      fields: ['*'],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_transfers', {
      filter: { scope_type: { _eq: scopeType }, scope_id: { _eq: scopeId } },
      fields: ['*'],
      limit: -1,
    }),
  ])
  return {
    weekly: [],
    inflows: inflows.data,
    expenses: expenses.data,
    transfers: transfers.data,
  }
}

function lineMapKey(account: RawAccount): string {
  return `${account.id}`
}

function pushLine(
  map: Map<string, SummaryLine>,
  key: string,
  values: {
    account_id: string | null
    sage_code?: string | null
    qb_code?: string | null
    name: string
    section: string
    sort_order?: number
    bank?: number
    cash?: number
  },
): void {
  const current = map.get(key) ?? {
    account_id: values.account_id,
    sage_code: values.sage_code ?? null,
    qb_code: values.qb_code ?? null,
    name: values.name,
    section: values.section,
    sort_order: values.sort_order ?? 0,
    bank: 0,
    cash: 0,
    total: 0,
  }
  current.bank = roundMoney(current.bank + (values.bank ?? 0))
  current.cash = roundMoney(current.cash + (values.cash ?? 0))
  current.total = roundMoney(current.bank + current.cash)
  map.set(key, current)
}

function pushAccountLine(
  map: Map<string, SummaryLine>,
  account: RawAccount | undefined,
  fallbackName: string,
  section: string,
  bank: number,
  cash: number,
): void {
  if (!account) {
    pushLine(map, `manual:${section}:${fallbackName.toLowerCase()}`, {
      account_id: null,
      name: fallbackName,
      section,
      bank,
      cash,
      sort_order: 9000,
    })
    return
  }
  pushLine(map, lineMapKey(account), {
    account_id: account.id,
    sage_code: account.sage_code,
    qb_code: account.qb_code,
    name: account.name,
    section: account.section,
    sort_order: account.sort_order,
    bank,
    cash,
  })
}

function zeroLine(account: RawAccount): SummaryLine {
  return {
    account_id: account.id,
    sage_code: account.sage_code,
    qb_code: account.qb_code,
    name: account.name,
    section: account.section,
    sort_order: account.sort_order,
    bank: 0,
    cash: 0,
    total: 0,
  }
}

function accountsForTemplate(
  accounts: RawAccount[],
  level: 'branch' | 'area',
  sections: string[],
): RawAccount[] {
  return accounts
    .filter(
      (account) =>
        account.active &&
        (account.scope_level === level || account.scope_level === 'both') &&
        sections.includes(account.section),
    )
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
}

function findAccountByName(
  accounts: RawAccount[],
  level: 'branch' | 'area',
  matcher: (name: string) => boolean,
  section?: string,
): RawAccount | undefined {
  return accounts.find(
    (account) =>
      (account.scope_level === level || account.scope_level === 'both') &&
      (!section || account.section === section) &&
      matcher(account.name.trim().toLowerCase()),
  )
}

function weekRowsFor(
  rows: Array<Record<string, unknown>>,
  scopeId: string,
  month: string,
): Array<Record<string, unknown>> {
  return rows.filter(
    (row) => String(row.branch) === scopeId && monthKey(row.period_month) === month,
  )
}

function ordinaryWeeksFor(month: string): number {
  return dueSundayDatesInMonth(month).length
}

function remittanceCompleteness(
  weeklyRows: Array<Record<string, unknown>>,
  month: string,
): RemittanceCompleteness {
  const expected = ordinaryWeeksFor(month)
  const byWeek = new Map<number, Record<string, unknown>>()
  for (const row of weeklyRows) {
    const weekNo = Number(row.week_no)
    if (Number.isInteger(weekNo)) byWeek.set(weekNo, row)
  }
  const sundays = dueSundayDatesInMonth(month)
  const weeks: RemittanceWeekStatus[] = []
  const missing: number[] = []
  const pending: number[] = []
  const noEntries: number[] = []
  for (let weekNo = 1; weekNo <= expected; weekNo += 1) {
    const row = byWeek.get(weekNo)
    const weekDate = dateKey(row?.week_date) || (sundays[weekNo - 1] ?? '')
    const status = row ? String(row.status ?? 'draft') : 'missing'
    const approval = row ? String(row.approval_status ?? 'not_required') : 'not_required'
    const noEntry = row?.no_entry === true
    if (!row) missing.push(weekNo)
    if (row && approval === 'pending') pending.push(weekNo)
    if (row && noEntry) noEntries.push(weekNo)
    weeks.push({
      week_no: weekNo,
      week_date: weekDate,
      status,
      approval_status: approval,
      no_entry: noEntry,
      row_id: row?.id ? String(row.id) : null,
    })
  }
  const captured = weeks.filter((week) => week.row_id !== null).length
  const confirmed = weeks.filter((week) => week.status === 'confirmed').length
  return {
    expected_weeks: expected,
    captured_weeks: captured,
    confirmed_weeks: confirmed,
    missing_weeks: missing,
    pending_approval_weeks: pending,
    no_entry_weeks: noEntries,
    incomplete:
      missing.length > 0 ||
      pending.length > 0 ||
      weeks.some((week) => week.row_id !== null && week.status !== 'confirmed'),
    weeks,
  }
}

interface BranchMonthComputation {
  summary: MonthlySummary
  allLines: SummaryLine[]
  remittanceInputs: {
    mf: number
    intervention: number
    faithCity: number
  }
}

function buildBranchMonthSummary(args: {
  branch: RawBranch
  month: string
  weeklyRows: Array<Record<string, unknown>>
  inflows: Array<Record<string, unknown>>
  expenses: Array<Record<string, unknown>>
  transfers: Array<Record<string, unknown>>
  attendanceTotal: number
  presentAttendanceDates: Set<string>
  accounts: RawAccount[]
  formula: Awaited<ReturnType<typeof getCurrentWecaFormula>>
  paysIntervention: boolean
  openingBank: number
  openingCash: number
  fullLines: boolean
  bankAccounts?: BankAccountSummary[]
}): BranchMonthComputation {
  const {
    branch,
    month,
    weeklyRows,
    inflows,
    expenses,
    transfers,
    presentAttendanceDates,
    accounts,
    formula,
    paysIntervention,
    openingBank,
    openingCash,
    fullLines,
    bankAccounts = [],
  } = args
  const accountById = new Map(accounts.map((account) => [account.id, account]))
  const lines = new Map<string, SummaryLine>()

  const tithesAccount =
    findAccountByName(
      accounts,
      'branch',
      (name) => name === 'tithes & offering' || name === 'tithes & offerings',
      'income',
    ) ??
    findAccountByName(
      accounts,
      'branch',
      (name) => name.includes('tithes') && name.includes('offering'),
      'income',
    )
  let tithesBank = 0
  let tithesCash = 0
  for (const row of weeklyRows) {
    if (row.no_entry === true) continue
    const hasBank =
      row.bank_amount !== undefined &&
      row.bank_amount !== null &&
      String(row.bank_amount) !== ''
    const hasCash =
      row.cash_amount !== undefined &&
      row.cash_amount !== null &&
      String(row.cash_amount) !== ''
    const fallback = moneyNumber(row.tithes_offerings ?? 0)
    const bank = hasBank ? moneyNumber(row.bank_amount) : hasCash ? 0 : fallback
    const cash = hasCash ? moneyNumber(row.cash_amount) : hasBank ? 0 : 0
    tithesBank = roundMoney(tithesBank + bank)
    tithesCash = roundMoney(tithesCash + cash)
  }
  const tithesTotal = roundMoney(tithesBank + tithesCash)
  if (tithesTotal !== 0 || tithesBank !== 0 || tithesCash !== 0) {
    pushAccountLine(
      lines,
      tithesAccount,
      'Tithes & Offering',
      'income',
      tithesBank,
      tithesCash,
    )
  }

  for (const row of inflows) {
    const account = accountById.get(String(row.account))
    if (!account) continue
    const bank = roundMoney(moneyNumber(row.bank_amount))
    const cash = roundMoney(moneyNumber(row.cash_amount))
    if (bank === 0 && cash === 0) continue
    pushAccountLine(lines, account, account.name, account.section, bank, cash)
  }

  // Bank withdrawals and cash lodgements are fund transfers (net zero total,
  // bank/cash columns move in opposite directions).
  for (const row of transfers) {
    const amount = roundMoney(Math.max(0, moneyNumber(row.amount)))
    if (amount === 0) continue
    const kind = String(row.kind ?? '')
    if (kind === 'bank_withdrawal') {
      const account = findAccountByName(
        accounts,
        'branch',
        (name) => name === 'bank withdrawal' || name === 'bank withdrawals',
        'income',
      )
      pushAccountLine(lines, account, 'Bank withdrawal', 'income', -amount, amount)
    } else if (kind === 'cash_lodgement') {
      const account = findAccountByName(
        accounts,
        'branch',
        (name) => name.startsWith('cash lodgement'),
        'income',
      )
      pushAccountLine(lines, account, 'Cash Lodgements', 'income', amount, -amount)
    }
  }

  for (const row of expenses) {
    if (String(row.status ?? 'confirmed') === 'draft') continue
    const account = accountById.get(String(row.account))
    if (!account) continue
    const bank = roundMoney(moneyNumber(row.bank_amount))
    const cash = roundMoney(moneyNumber(row.cash_amount))
    if (bank === 0 && cash === 0) continue
    pushAccountLine(lines, account, account.name, account.section, bank, cash)
  }

  const rules = formula.rules
  // Faith City Project is the Igbesa Contribution income account (700101-BR /
  // 2011043); legacy weekly "faith_city" payments are recorded there as income.
  const igbesaAccount = findAccountByName(
    accounts,
    'branch',
    (name) => name.includes('igbesa') || name.includes('faith city'),
    'income',
  )
  let legacyFaithCity = 0
  for (const row of weeklyRows) {
    const payments = Array.isArray(row.payments)
      ? (row.payments as Array<Record<string, unknown>>)
      : []
    for (const payment of payments) {
      if (String(payment.type ?? '') === 'faith_city') {
        legacyFaithCity = roundMoney(
          legacyFaithCity + Math.max(0, moneyNumber(payment.amount)),
        )
      }
    }
  }
  if (legacyFaithCity > 0) {
    pushAccountLine(
      lines,
      igbesaAccount,
      'Igbesa Contribution / Faith City Project',
      'income',
      legacyFaithCity,
      0,
    )
  }
  const faithCityLine = igbesaAccount
    ? lines.get(lineMapKey(igbesaAccount))
    : [...lines.values()].find((line) => line.name.toLowerCase().includes('igbesa'))
  const faithCity = roundMoney(faithCityLine?.total ?? 0)
  const interventionRate = Number(rules.intervention_rate ?? 0)
  const interventionDue = paysIntervention
    ? roundMoney(tithesTotal * interventionRate)
    : 0
  const computation = computeWecaMonthly(
    tithesTotal,
    interventionDue,
    0,
    rules,
    formula.version,
  )
  const mf = computation.mf ?? 0
  const mfLow = mf > 0 && tithesTotal < rules.mf_high_min ? mf : 0
  const mfHigh = mf > 0 && tithesTotal >= rules.mf_high_min ? mf : 0

  if (mf > 0) {
    const highBand = tithesTotal >= rules.mf_high_min
    const mfAccount = findAccountByName(
      accounts,
      'branch',
      (name) =>
        highBand
          ? name.includes('20% missionary') || name.includes('20% mission')
          : name.includes('10% missionary') || name.includes('10% mission'),
      'remittance',
    )
    pushAccountLine(
      lines,
      mfAccount,
      highBand
        ? 'Branch 20% Missionary Transferred to Area'
        : 'Branch 10% Missionary Transferred to Area',
      'remittance',
      mf,
      0,
    )
  }
  if (interventionDue > 0) {
    const interventionAccount = findAccountByName(
      accounts,
      'branch',
      (name) =>
        (name.includes('intervention') && name.includes('remittance')) ||
        name.includes('10% intervention'),
      'remittance',
    )
    pushAccountLine(
      lines,
      interventionAccount ??
        findAccountByName(
          accounts,
          'branch',
          (name) => name.includes('intervention') && name.includes('fund'),
          'remittance',
        ),
      'Branch 10% Intervention Funds',
      'remittance',
      interventionDue,
      0,
    )
  }

  const ordered = [...lines.values()].sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
  )
  let allLines = ordered
  if (fullLines) {
    const branchAccounts = accountsForTemplate(accounts, 'branch', [
      'income',
      'capital',
      'programme',
      'recurrent',
      'remittance',
    ])
    allLines = branchAccounts.map((account) => {
      const current = lines.get(lineMapKey(account))
      return current ? current : zeroLine(account)
    })
    // Keep manual/synthetic lines (e.g. Faith City) that have no chart row.
    const chartIds = new Set(branchAccounts.map((account) => lineMapKey(account)))
    for (const line of ordered) {
      if (!line.account_id || !chartIds.has(line.account_id)) {
        if (line.total !== 0) allLines.push(line)
      }
    }
  }

  let bankInflow = 0
  let cashInflow = 0
  let bankExpenditure = 0
  let cashExpenditure = 0
  let bankRemittance = 0
  let cashRemittance = 0
  for (const line of ordered) {
    if (line.section === 'income' || line.section === 'intercompany') {
      bankInflow = roundMoney(bankInflow + line.bank)
      cashInflow = roundMoney(cashInflow + line.cash)
    } else if (line.section === 'remittance') {
      bankRemittance = roundMoney(bankRemittance + line.bank)
      cashRemittance = roundMoney(cashRemittance + line.cash)
    } else if (
      line.section === 'capital' ||
      line.section === 'programme' ||
      line.section === 'recurrent'
    ) {
      bankExpenditure = roundMoney(bankExpenditure + line.bank)
      cashExpenditure = roundMoney(cashExpenditure + line.cash)
    }
  }
  const bankOutflow = roundMoney(bankExpenditure + bankRemittance)
  const cashOutflow = roundMoney(cashExpenditure + cashRemittance)
  const closingBank = roundMoney(openingBank + bankInflow - bankOutflow)
  const closingCash = roundMoney(openingCash + cashInflow - cashOutflow)

  const weeklyInflMap = new Map<
    number,
    {
      bank: number
      cash: number
      otherBank: number
      otherCash: number
      row?: Record<string, unknown>
    }
  >()
  for (const row of weeklyRows) {
    const weekNo = Number(row.week_no ?? 0)
    if (!Number.isInteger(weekNo) || weekNo < 1) continue
    const entry = weeklyInflMap.get(weekNo) ?? {
      bank: 0,
      cash: 0,
      otherBank: 0,
      otherCash: 0,
    }
    entry.row = row
    if (row.no_entry !== true) {
      const hasBank =
        row.bank_amount !== undefined &&
        row.bank_amount !== null &&
        String(row.bank_amount) !== ''
      const hasCash =
        row.cash_amount !== undefined &&
        row.cash_amount !== null &&
        String(row.cash_amount) !== ''
      const fallback = moneyNumber(row.tithes_offerings ?? 0)
      entry.bank = roundMoney(
        entry.bank + (hasBank ? moneyNumber(row.bank_amount) : hasCash ? 0 : fallback),
      )
      entry.cash = roundMoney(entry.cash + (hasCash ? moneyNumber(row.cash_amount) : 0))
    }
    weeklyInflMap.set(weekNo, entry)
  }
  for (const row of inflows) {
    const weekNo = Number(row.week_no ?? 0)
    if (!Number.isInteger(weekNo) || weekNo < 1) continue
    const entry = weeklyInflMap.get(weekNo) ?? {
      bank: 0,
      cash: 0,
      otherBank: 0,
      otherCash: 0,
    }
    entry.otherBank = roundMoney(entry.otherBank + moneyNumber(row.bank_amount))
    entry.otherCash = roundMoney(entry.otherCash + moneyNumber(row.cash_amount))
    weeklyInflMap.set(weekNo, entry)
  }
  const maxWeek = Math.max(5, ...weeklyInflMap.keys())
  const weeklyInflows: WeeklyInflowRow[] = []
  for (let weekNo = 1; weekNo <= maxWeek; weekNo += 1) {
    const entry = weeklyInflMap.get(weekNo)
    const row = entry?.row
    weeklyInflows.push({
      week_no: weekNo,
      week_date: dateKey(row?.week_date) || weekSundayForMonth(month, weekNo),
      bank: roundMoney(entry?.bank ?? 0),
      cash: roundMoney(entry?.cash ?? 0),
      tithes_total: roundMoney((entry?.bank ?? 0) + (entry?.cash ?? 0)),
      other_bank: roundMoney(entry?.otherBank ?? 0),
      other_cash: roundMoney(entry?.otherCash ?? 0),
      other_total: roundMoney((entry?.otherBank ?? 0) + (entry?.otherCash ?? 0)),
      total: roundMoney(
        (entry?.bank ?? 0) +
          (entry?.cash ?? 0) +
          (entry?.otherBank ?? 0) +
          (entry?.otherCash ?? 0),
      ),
      status: row ? String(row.status ?? 'draft') : 'missing',
      approval_status: row
        ? String(row.approval_status ?? 'not_required')
        : 'not_required',
      no_entry: row?.no_entry === true,
    })
  }

  const attendance = attendanceCompleteness(month, presentAttendanceDates)
  const remittance = remittanceCompleteness(weeklyRows, month)
  const flags: string[] = []
  if (attendance.incomplete) flags.push('attendance_incomplete')
  if (remittance.incomplete) flags.push('remittance_incomplete')
  if (remittance.pending_approval_weeks.length > 0) flags.push('late_approval_pending')

  const summary: MonthlySummary = {
    scope_type: 'branch',
    scope_id: branch.id,
    scope_name: branch.name,
    zone_name: branch.zone_name ?? null,
    period_month: month,
    is_consolidated: false,
    formula_version: formula.version,
    lines: allLines,
    tithes_offerings: {
      bank: tithesBank,
      cash: tithesCash,
      total: tithesTotal,
    },
    weekly_inflows: weeklyInflows,
    bank_accounts: bankAccounts,
    mf: computation.mf,
    mf_low: mfLow,
    mf_high: mfHigh,
    area_retained: computation.area_retained,
    savings_retained: computation.savings_retained,
    intervention_due: interventionDue,
    faith_city: faithCity,
    total_due: computation.total_due,
    totals: {
      opening_bank: roundMoney(openingBank),
      opening_cash: roundMoney(openingCash),
      bank_inflow: bankInflow,
      cash_inflow: cashInflow,
      total_inflow: roundMoney(bankInflow + cashInflow),
      bank_expenditure: bankExpenditure,
      cash_expenditure: cashExpenditure,
      total_expenditure: roundMoney(bankExpenditure + cashExpenditure),
      bank_remittance: bankRemittance,
      cash_remittance: cashRemittance,
      total_remittance: roundMoney(bankRemittance + cashRemittance),
      bank_outflow: bankOutflow,
      cash_outflow: cashOutflow,
      total_outflow: roundMoney(bankOutflow + cashOutflow),
      closing_bank: closingBank,
      closing_cash: closingCash,
      closing_total: roundMoney(closingBank + closingCash),
    },
    attendance,
    remittance,
    branch_settings: { pays_intervention: paysIntervention },
    flags,
  }
  return {
    summary,
    allLines,
    remittanceInputs: {
      mf: mf,
      intervention: interventionDue,
      faithCity,
    },
  }
}

function attendanceCompleteness(
  month: string,
  presentDates: Set<string>,
): AttendanceSummary {
  const expectedDates = dueSundayDatesInMonth(month)
  const missingDates = expectedDates.filter((date) => !presentDates.has(date))
  return {
    total: 0,
    expected_weeks: expectedDates.length,
    weeks_present: expectedDates.length - missingDates.length,
    incomplete: missingDates.length > 0,
    missing_dates: missingDates,
    missing_weeks: missingDates.map((_, index) => index + 1),
  }
}

export interface MonthlySummaryOptions {
  year?: number
  months: string[]
  scopeType?: 'branch' | 'zone' | 'area'
  scopeId?: string
  branchId?: string
  fullLines?: boolean
  /** Return only the latest month that has recorded finance data. */
  latestOnly?: boolean
}

export interface MonthlySummaryResult {
  summaries: MonthlySummary[]
  branches: RawBranch[]
  formulaVersion: string
  months: string[]
}

interface LegacyMonthlyStatementRow {
  id: string
  scope_id: string
  period_month: string
  lines?: unknown
  reconciliation?: unknown
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function optionalLegacyMoney(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const amount = moneyNumber(value)
  return Number.isFinite(amount) ? roundMoney(Math.max(0, amount)) : null
}

/**
 * Historical months migrated from the simplified WECA monthly records live in
 * finance_monthly_statements (their original income/MF breakdown is preserved
 * in reconciliation.legacy). The new automatic summary reads the weekly tables,
 * so use the archived statement as a fallback when a branch/month has no live
 * weekly/inflow/expense/transfer rows yet. This keeps past monthly financial
 * summaries populated instead of showing ₦0 for every historical month.
 */
interface LegacyStatementLineAmounts {
  bank: number
  cash: number
  total: number
}

interface LegacyTithesAmounts {
  bank: number
  cash: number
  total: number
}

interface LegacyRemittanceValues {
  mf: number
  mfLow: number
  mfHigh: number
  interventionDue: number
  areaRetained: number
  savingsRetained: number
  faithCity: number
  totalDue: number
}

function legacyLineAmounts(rawLine: unknown): LegacyStatementLineAmounts {
  const entry = objectRecord(rawLine)
  const bank = moneyNumber(entry.bank)
  const cash = moneyNumber(entry.cash)
  const explicitTotal =
    entry.total === null || entry.total === undefined || entry.total === ''
      ? null
      : moneyNumber(entry.total)
  const total =
    bank === 0 && cash === 0 && explicitTotal !== null ? explicitTotal : bank + cash
  return {
    bank: bank === 0 && cash === 0 ? total : bank,
    cash: bank === 0 && cash === 0 ? 0 : cash,
    total,
  }
}

function parseLegacyStatementLines(
  statement: LegacyMonthlyStatementRow,
  accounts: RawAccount[],
): { lines: Map<string, SummaryLine>; statementIncome: number } {
  const accountById = new Map(accounts.map((account) => [account.id, account]))
  const lines = new Map<string, SummaryLine>()
  let statementIncome = 0
  for (const [accountId, rawLine] of Object.entries(objectRecord(statement.lines))) {
    const amounts = legacyLineAmounts(rawLine)
    if (amounts.total === 0 && amounts.bank === 0 && amounts.cash === 0) continue
    const account = accountById.get(accountId)
    if (account) {
      pushAccountLine(
        lines,
        account,
        account.name,
        account.section,
        amounts.bank,
        amounts.cash,
      )
      if (account.section === 'income' || account.section === 'intercompany') {
        statementIncome = roundMoney(statementIncome + amounts.total)
      }
      continue
    }
    pushLine(lines, `legacy:${accountId}`, {
      account_id: null,
      name: 'Historical monthly income',
      section: 'income',
      bank: amounts.bank,
      cash: amounts.cash,
      sort_order: 9000,
    })
    statementIncome = roundMoney(statementIncome + amounts.total)
  }
  return { lines, statementIncome }
}

function ensureLegacyTithesLine(
  lines: Map<string, SummaryLine>,
  legacyIncome: number,
  accounts: RawAccount[],
): LegacyTithesAmounts {
  const tithesAccount =
    findAccountByName(
      accounts,
      'branch',
      (name) => name === 'tithes & offering' || name === 'tithes & offerings',
      'income',
    ) ??
    findAccountByName(
      accounts,
      'branch',
      (name) => name.includes('tithes') && name.includes('offering'),
      'income',
    )
  let tithesLine = tithesAccount ? lines.get(lineMapKey(tithesAccount)) : undefined
  if (!tithesLine && legacyIncome > 0) {
    pushAccountLine(lines, tithesAccount, 'Tithes & Offering', 'income', legacyIncome, 0)
    if (tithesAccount) tithesLine = lines.get(lineMapKey(tithesAccount))
  }
  return {
    bank: roundMoney(tithesLine?.bank ?? (lines.size === 0 ? legacyIncome : 0)),
    cash: roundMoney(tithesLine?.cash ?? 0),
    total: roundMoney(tithesLine?.total ?? legacyIncome),
  }
}

function legacyRemittanceValues(
  legacy: Record<string, unknown>,
  tithesTotal: number,
  paysIntervention: boolean,
  formula: Awaited<ReturnType<typeof getCurrentWecaFormula>>,
): LegacyRemittanceValues {
  const rules = formula.rules
  const legacyMf = optionalLegacyMoney(legacy.computed_mf)
  const legacyIntervention = optionalLegacyMoney(legacy.computed_intervention)
  const interventionRate = Number(rules.intervention_rate ?? 0)
  const computedIntervention = paysIntervention
    ? roundMoney(tithesTotal * interventionRate)
    : 0
  const interventionDue = legacyIntervention ?? computedIntervention
  const base = computeWecaMonthly(tithesTotal, interventionDue, 0, rules, formula.version)
  const mf = legacyMf ?? base.mf ?? 0
  const faithCity = optionalLegacyMoney(legacy.computed_faith_city) ?? 0
  return {
    mf,
    mfLow: mf > 0 && tithesTotal < rules.mf_high_min ? mf : 0,
    mfHigh: mf > 0 && tithesTotal >= rules.mf_high_min ? mf : 0,
    interventionDue,
    areaRetained: optionalLegacyMoney(legacy.computed_area) ?? base.area_retained,
    savingsRetained:
      optionalLegacyMoney(legacy.computed_savings) ?? base.savings_retained,
    faithCity,
    totalDue:
      optionalLegacyMoney(legacy.total_due) ??
      roundMoney(mf + interventionDue + faithCity),
  }
}

function appendLegacyRemittanceLines(
  lines: Map<string, SummaryLine>,
  accounts: RawAccount[],
  values: LegacyRemittanceValues,
): void {
  if (values.mf > 0) {
    const highBand = values.mfHigh > 0
    const mfAccount = findAccountByName(
      accounts,
      'branch',
      (name) =>
        highBand
          ? name.includes('20% missionary') || name.includes('20% mission')
          : name.includes('10% missionary') || name.includes('10% mission'),
      'remittance',
    )
    pushAccountLine(
      lines,
      mfAccount,
      highBand
        ? 'Branch 20% Missionary Transferred to Area'
        : 'Branch 10% Missionary Transferred to Area',
      'remittance',
      values.mf,
      0,
    )
  }
  if (values.interventionDue > 0) {
    const interventionAccount = findAccountByName(
      accounts,
      'branch',
      (name) =>
        (name.includes('intervention') && name.includes('remittance')) ||
        name.includes('10% intervention'),
      'remittance',
    )
    pushAccountLine(
      lines,
      interventionAccount ??
        findAccountByName(
          accounts,
          'branch',
          (name) => name.includes('intervention') && name.includes('fund'),
          'remittance',
        ),
      'Branch 10% Intervention Funds',
      'remittance',
      values.interventionDue,
      0,
    )
  }
}

function expandLegacyLines(
  ordered: SummaryLine[],
  lines: Map<string, SummaryLine>,
  accounts: RawAccount[],
  fullLines: boolean,
): SummaryLine[] {
  if (!fullLines) return ordered
  const branchAccounts = accountsForTemplate(accounts, 'branch', [
    'income',
    'capital',
    'programme',
    'recurrent',
    'remittance',
  ])
  const allLines = branchAccounts.map(
    (account) => lines.get(lineMapKey(account)) ?? zeroLine(account),
  )
  const chartIds = new Set(branchAccounts.map((account) => lineMapKey(account)))
  for (const line of ordered) {
    if (!line.account_id || !chartIds.has(line.account_id)) {
      if (line.total !== 0) allLines.push(line)
    }
  }
  return allLines
}

function legacyTotals(
  ordered: SummaryLine[],
  openingBank: number,
  openingCash: number,
): MonthlySummaryTotals {
  let bankInflow = 0
  let cashInflow = 0
  let bankRemittance = 0
  let cashRemittance = 0
  for (const line of ordered) {
    if (line.section === 'income' || line.section === 'intercompany') {
      bankInflow = roundMoney(bankInflow + line.bank)
      cashInflow = roundMoney(cashInflow + line.cash)
    } else if (line.section === 'remittance') {
      bankRemittance = roundMoney(bankRemittance + line.bank)
      cashRemittance = roundMoney(cashRemittance + line.cash)
    }
  }
  const closingBank = roundMoney(openingBank + bankInflow - bankRemittance)
  const closingCash = roundMoney(openingCash + cashInflow - cashRemittance)
  return {
    opening_bank: roundMoney(openingBank),
    opening_cash: roundMoney(openingCash),
    bank_inflow: bankInflow,
    cash_inflow: cashInflow,
    total_inflow: roundMoney(bankInflow + cashInflow),
    bank_expenditure: 0,
    cash_expenditure: 0,
    total_expenditure: 0,
    bank_remittance: bankRemittance,
    cash_remittance: cashRemittance,
    total_remittance: roundMoney(bankRemittance + cashRemittance),
    bank_outflow: bankRemittance,
    cash_outflow: cashRemittance,
    total_outflow: roundMoney(bankRemittance + cashRemittance),
    closing_bank: closingBank,
    closing_cash: closingCash,
    closing_total: roundMoney(closingBank + closingCash),
  }
}

function legacyRemittanceCompleteness(month: string): RemittanceCompleteness {
  const expectedWeeks = ordinaryWeeksFor(month)
  const weekDates = dueSundayDatesInMonth(month)
  const weeks: RemittanceWeekStatus[] = Array.from(
    { length: expectedWeeks },
    (_, index) => ({
      week_no: index + 1,
      week_date: weekDates[index] ?? weekSundayForMonth(month, index + 1),
      status: 'confirmed',
      approval_status: 'not_required',
      no_entry: false,
      row_id: null,
    }),
  )
  return {
    expected_weeks: expectedWeeks,
    captured_weeks: expectedWeeks,
    confirmed_weeks: expectedWeeks,
    missing_weeks: [],
    pending_approval_weeks: [],
    no_entry_weeks: [],
    incomplete: false,
    weeks,
  }
}

function buildLegacySummary(args: {
  branch: RawBranch
  month: string
  formulaVersion: string
  allLines: SummaryLine[]
  tithes: LegacyTithesAmounts
  values: LegacyRemittanceValues
  totals: MonthlySummaryTotals
  attendance: AttendanceSummary
  attendanceTotal: number
  paysIntervention: boolean
  bankAccounts: BankAccountSummary[]
  remittance: RemittanceCompleteness
}): MonthlySummary {
  const { branch, month, allLines, tithes, values, attendance } = args
  return {
    scope_type: 'branch',
    scope_id: branch.id,
    scope_name: branch.name,
    zone_name: branch.zone_name ?? null,
    period_month: month,
    is_consolidated: false,
    formula_version: args.formulaVersion,
    lines: allLines,
    tithes_offerings: { bank: tithes.bank, cash: tithes.cash, total: tithes.total },
    weekly_inflows: [],
    bank_accounts: args.bankAccounts,
    mf: values.mf,
    mf_low: values.mfLow,
    mf_high: values.mfHigh,
    area_retained: values.areaRetained,
    savings_retained: values.savingsRetained,
    intervention_due: values.interventionDue,
    faith_city: values.faithCity,
    total_due: values.totalDue,
    totals: args.totals,
    attendance: { ...attendance, total: args.attendanceTotal },
    remittance: args.remittance,
    branch_settings: { pays_intervention: args.paysIntervention },
    flags: attendance.incomplete ? ['attendance_incomplete'] : [],
  }
}

function buildLegacyBranchMonthSummary(args: {
  branch: RawBranch
  month: string
  statement: LegacyMonthlyStatementRow
  attendanceTotal: number
  presentAttendanceDates: Set<string>
  accounts: RawAccount[]
  formula: Awaited<ReturnType<typeof getCurrentWecaFormula>>
  paysIntervention: boolean
  openingBank: number
  openingCash: number
  fullLines: boolean
  bankAccounts?: BankAccountSummary[]
}): BranchMonthComputation {
  const {
    branch,
    month,
    statement,
    attendanceTotal,
    presentAttendanceDates,
    accounts,
    formula,
    paysIntervention,
    openingBank,
    openingCash,
    fullLines,
    bankAccounts = [],
  } = args
  const parsed = parseLegacyStatementLines(statement, accounts)
  const legacy = objectRecord(objectRecord(statement.reconciliation).legacy)
  const legacyIncome = optionalLegacyMoney(legacy.income) ?? parsed.statementIncome
  const tithes = ensureLegacyTithesLine(parsed.lines, legacyIncome, accounts)
  const values = legacyRemittanceValues(legacy, tithes.total, paysIntervention, formula)
  appendLegacyRemittanceLines(parsed.lines, accounts, values)
  const ordered = [...parsed.lines.values()].sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
  )
  const allLines = expandLegacyLines(ordered, parsed.lines, accounts, fullLines)
  const summary = buildLegacySummary({
    branch,
    month,
    formulaVersion: formula.version,
    allLines,
    tithes,
    values,
    totals: legacyTotals(ordered, openingBank, openingCash),
    attendance: attendanceCompleteness(month, presentAttendanceDates),
    attendanceTotal,
    paysIntervention,
    bankAccounts,
    remittance: legacyRemittanceCompleteness(month),
  })
  return {
    summary,
    allLines,
    remittanceInputs: {
      mf: values.mf,
      intervention: values.interventionDue,
      faithCity: values.faithCity,
    },
  }
}

export async function loadMonthlySummaries(
  event: H3Event,
  scope: PortalScope,
  options: MonthlySummaryOptions,
): Promise<MonthlySummaryResult> {
  const formula = await getCurrentWecaFormula(event, scope)
  const months = [...new Set(options.months)].sort()
  const accountsRes = await listItems<RawAccount>(event, scope, 'finance_accounts', {
    fields: [
      'id',
      'sage_code',
      'qb_code',
      'name',
      'section',
      'scope_level',
      'sort_order',
      'active',
    ],
    limit: -1,
  })
  const accounts = accountsRes.data ?? []
  const branchesRes = await listItems<RawBranch>(event, scope, 'branches', {
    fields: ['id', 'name', 'code', 'zone', 'area'],
    sort: 'name',
    limit: -1,
  })
  const zonesRes = await listItems<{ id: string; name: string }>(event, scope, 'zones', {
    fields: ['id', 'name'],
    limit: -1,
  }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const areasRes = await listItems<{ id: string; name: string }>(event, scope, 'areas', {
    fields: ['id', 'name'],
    limit: -1,
  }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const zoneNames = new Map(zonesRes.data.map((row) => [row.id, row.name]))
  const areaNames = new Map(areasRes.data.map((row) => [row.id, row.name]))

  let visibleBranches = branchesRes.data
    .map((branch) => ({
      ...branch,
      zone_name:
        typeof branch.zone === 'string' ? (zoneNames.get(branch.zone) ?? null) : null,
    }))
    .filter((branch) => scope.isArea || scope.branchIds.includes(branch.id))
  const requestedType = options.scopeType
  const requestedId = options.scopeId
  if (requestedType === 'zone' && requestedId) {
    const zoneId = requestedId
    if (
      !scope.isArea &&
      !scope.roles.includes('zone_admin') &&
      !scope.zoneIds.includes(zoneId) &&
      !scope.branchIds.some((id) =>
        visibleBranches.some((branch) => branch.id === id && branch.zone === zoneId),
      )
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
    visibleBranches = visibleBranches.filter((branch) => branch.zone === zoneId)
  } else if (requestedType === 'area' && requestedId) {
    if (
      !scope.isArea ||
      (!scope.roles.includes('super_admin') &&
        scope.areaId &&
        scope.areaId !== requestedId)
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That area is outside your scope',
        data: { code: 'area_out_of_scope' },
      })
    }
    visibleBranches = visibleBranches.filter((branch) => branch.area === requestedId)
  } else if (options.branchId) {
    visibleBranches = visibleBranches.filter((branch) => branch.id === options.branchId)
    if (visibleBranches.length === 0) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
  }

  const branchIds = visibleBranches.map((branch) => branch.id)
  if (branchIds.length === 0) {
    return { summaries: [], branches: [], formulaVersion: formula.version, months }
  }

  const [rawRows, legacyRes, settingsRes, attendanceRes, bankAccountsRes] =
    await Promise.all([
      loadRawFinanceRows(event, scope, branchIds),
      listItems<LegacyMonthlyStatementRow>(event, scope, 'finance_monthly_statements', {
        filter: {
          _and: [{ scope_type: { _eq: 'branch' } }, { scope_id: { _in: branchIds } }],
        },
        fields: ['id', 'scope_id', 'period_month', 'lines', 'reconciliation'],
        limit: -1,
      }).catch(() => ({ data: [] as LegacyMonthlyStatementRow[] })),
      listItems<Record<string, unknown>>(event, scope, 'finance_branch_settings', {
        filter: { branch: { _in: branchIds } },
        fields: ['branch', 'pays_intervention', 'opening_cash_balance'],
        limit: -1,
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
      months.length > 0
        ? listItems<Record<string, unknown>>(event, scope, 'attendance_sessions', {
            filter: {
              branch: { _in: branchIds },
              session_type: { _eq: 'devotional' },
              session_date: {
                _gte: `${months[0]}-01`,
                _lte: `${months[months.length - 1]}-31`,
              },
            },
            fields: ['id', 'branch', 'session_date', 'session_type', 'headcount_total'],
            limit: -1,
          }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
        : { data: [] as Array<Record<string, unknown>> },
      adminFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/finance_bank_accounts',
        {
          query: {
            filter: { active: { _eq: true } },
            fields:
              'id,scope_type,scope_id,bank_name,account_name,account_number,opening_balance,sort_order',
            sort: 'sort_order,bank_name',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    ])
  const legacyByBranchMonth = new Map<string, LegacyMonthlyStatementRow>()
  for (const row of legacyRes.data) {
    const key = `${String(row.scope_id)}|${monthKey(row.period_month)}`
    legacyByBranchMonth.set(key, row)
  }
  const bankAccountsByScope = new Map<string, BankAccountSummary[]>()
  for (const row of bankAccountsRes.data ?? []) {
    const key = `${String(row.scope_type)}|${String(row.scope_id)}`
    const list = bankAccountsByScope.get(key) ?? []
    list.push({
      id: String(row.id),
      bank_name: String(row.bank_name ?? ''),
      account_name: String(row.account_name ?? ''),
      account_number: row.account_number ? String(row.account_number) : null,
      opening_balance: moneyNumber(row.opening_balance ?? 0),
    })
    bankAccountsByScope.set(key, list)
  }
  const bankAccountsFor = (
    scopeType: 'branch' | 'zone' | 'area',
    scopeId: string,
  ): BankAccountSummary[] => bankAccountsByScope.get(`${scopeType}|${scopeId}`) ?? []
  const paysInterventionByBranch = new Map<string, boolean>()
  const openingCashByBranch = new Map<string, number>()
  for (const row of settingsRes.data) {
    paysInterventionByBranch.set(String(row.branch), row.pays_intervention === true)
    openingCashByBranch.set(
      String(row.branch),
      roundMoney(moneyNumber(row.opening_cash_balance ?? 0)),
    )
  }
  const attendanceByBranchMonth = new Map<string, { total: number; dates: Set<string> }>()
  const allMonths = new Set<string>()
  for (const row of rawRows.weekly) allMonths.add(monthKey(row.period_month))
  for (const row of rawRows.inflows) allMonths.add(monthKey(row.period_month))
  for (const row of rawRows.expenses) allMonths.add(monthKey(row.period_month))
  for (const row of rawRows.transfers) allMonths.add(monthKey(row.period_month))
  for (const row of legacyRes.data) allMonths.add(monthKey(row.period_month))
  for (const month of months) allMonths.add(month)
  const sortedAllMonths = [...allMonths].filter(Boolean).sort()
  for (const row of attendanceRes.data) {
    const branch = String(row.branch ?? '')
    const date = dateKey(row.session_date)
    const month = date.slice(0, 7)
    const key = `${branch}|${month}`
    const current = attendanceByBranchMonth.get(key) ?? {
      total: 0,
      dates: new Set<string>(),
    }
    current.total += Math.max(0, Number(row.headcount_total ?? 0))
    if (date) current.dates.add(date)
    attendanceByBranchMonth.set(key, current)
  }

  // Running opening balances need every month with data, not only requested.
  const summariesByBranchMonth = new Map<string, MonthlySummary>()
  const allLinesByBranchMonth = new Map<string, SummaryLine[]>()
  const branchMonthData = new Map<string, BranchMonthComputation>()

  for (const branch of visibleBranches) {
    let openingBank = roundMoney(
      bankAccountsFor('branch', branch.id).reduce(
        (total, account) => total + roundMoney(account.opening_balance ?? 0),
        0,
      ),
    )
    let openingCash = roundMoney(openingCashByBranch.get(branch.id) ?? 0)
    for (const month of sortedAllMonths) {
      if (!orderedMonth(month)) continue
      const weeklyRows = weekRowsFor(rawRows.weekly, branch.id, month)
      const inflows = rawRows.inflows.filter(
        (row) =>
          String(row.scope_id) === branch.id && monthKey(row.period_month) === month,
      )
      const expenses = rawRows.expenses.filter(
        (row) =>
          String(row.scope_id) === branch.id && monthKey(row.period_month) === month,
      )
      const transfers = rawRows.transfers.filter(
        (row) =>
          String(row.scope_id) === branch.id && monthKey(row.period_month) === month,
      )
      const attendance = attendanceByBranchMonth.get(`${branch.id}|${month}`) ?? {
        total: 0,
        dates: new Set<string>(),
      }
      const hasLiveRows =
        weeklyRows.length > 0 ||
        inflows.length > 0 ||
        expenses.length > 0 ||
        transfers.length > 0
      const legacyStatement = legacyByBranchMonth.get(`${branch.id}|${month}`)
      const computed =
        !hasLiveRows && legacyStatement
          ? buildLegacyBranchMonthSummary({
              branch,
              month,
              statement: legacyStatement,
              attendanceTotal: attendance.total,
              presentAttendanceDates: attendance.dates,
              accounts,
              formula,
              paysIntervention: paysInterventionByBranch.get(branch.id) === true,
              openingBank,
              openingCash,
              fullLines: options.fullLines === true,
              bankAccounts: bankAccountsFor('branch', branch.id),
            })
          : buildBranchMonthSummary({
              branch,
              month,
              weeklyRows,
              inflows,
              expenses,
              transfers,
              attendanceTotal: attendance.total,
              presentAttendanceDates: attendance.dates,
              accounts,
              formula,
              paysIntervention: paysInterventionByBranch.get(branch.id) === true,
              openingBank,
              openingCash,
              fullLines: options.fullLines === true,
              bankAccounts: bankAccountsFor('branch', branch.id),
            })
      computed.summary.attendance.total = attendance.total
      openingBank = computed.summary.totals.closing_bank
      openingCash = computed.summary.totals.closing_cash
      const key = `${branch.id}|${month}`
      branchMonthData.set(key, computed)
      summariesByBranchMonth.set(key, computed.summary)
      allLinesByBranchMonth.set(key, computed.allLines)
    }
  }

  const requestedMonths =
    options.latestOnly && months.length === 0
      ? sortedAllMonths.length > 0
        ? [sortedAllMonths[sortedAllMonths.length - 1]!]
        : []
      : months.filter(orderedMonth)
  const summaries: MonthlySummary[] = []
  const type = requestedType ?? 'branch'

  if (type === 'branch') {
    for (const month of requestedMonths) {
      for (const branch of visibleBranches) {
        const summary = summariesByBranchMonth.get(`${branch.id}|${month}`)
        if (summary) summaries.push(summary)
      }
    }
    return {
      summaries,
      branches: visibleBranches,
      formulaVersion: formula.version,
      months: requestedMonths,
    }
  }

  if (type === 'zone') {
    const zoneId = requestedId ?? visibleBranches[0]?.zone ?? ''
    const zoneBranches = requestedId
      ? visibleBranches
      : visibleBranches.filter((branch) => branch.zone === zoneId)
    for (const month of requestedMonths) {
      const branchSummaries = zoneBranches
        .map((branch) => branchMonthData.get(`${branch.id}|${month}`)?.summary)
        .filter((row): row is MonthlySummary => Boolean(row))
      if (branchSummaries.length === 0) continue
      const consolidated = consolidateBranchSummaries({
        scopeType: 'zone',
        scopeId: zoneId,
        scopeName: zoneNames.get(zoneId) ?? 'Zone',
        month,
        branches: branchSummaries,
        formulaVersion: formula.version,
        allLinesByBranchMonth,
        fullLines: options.fullLines === true,
        bankAccounts: bankAccountsFor('zone', zoneId),
      })
      summaries.push(consolidated)
      for (const branch of zoneBranches) {
        const summary = summariesByBranchMonth.get(`${branch.id}|${month}`)
        if (summary) summaries.push(summary)
      }
    }
    return {
      summaries,
      branches: zoneBranches,
      formulaVersion: formula.version,
      months: requestedMonths,
    }
  }

  // Area consolidated uses area accounts, own area inflows/expenses/transfers
  // plus branch remittances received from branches.
  const areaId = requestedId ?? scope.areaId ?? visibleBranches[0]?.area ?? ''
  const areaBranches = visibleBranches
  const areaOwnRows = areaId
    ? await loadScopeScopedRows(event, scope, 'area', areaId)
    : { weekly: [], inflows: [], expenses: [], transfers: [] }
  const areaMonths = new Set<string>()
  for (const row of [
    ...areaOwnRows.inflows,
    ...areaOwnRows.expenses,
    ...areaOwnRows.transfers,
  ]) {
    areaMonths.add(monthKey(row.period_month))
  }
  for (const month of months) areaMonths.add(month)
  for (const month of sortedAllMonths) areaMonths.add(month)
  const sortedAreaMonths = [...areaMonths].filter(orderedMonth).sort()
  let openingAreaBank = roundMoney(
    bankAccountsFor('area', areaId).reduce(
      (total, account) => total + roundMoney(account.opening_balance ?? 0),
      0,
    ),
  )
  let openingAreaCash = 0
  const requestedAreaMonths =
    options.latestOnly && months.length === 0
      ? sortedAreaMonths.length > 0
        ? [sortedAreaMonths[sortedAreaMonths.length - 1]!]
        : []
      : requestedMonths
  for (const month of sortedAreaMonths) {
    const areaSummary = buildAreaMonthSummary({
      areaId,
      areaName: areaNames.get(areaId) ?? 'Area',
      month,
      ownRows: areaOwnRows,
      branchSummaries: areaBranches
        .map((branch) => branchMonthData.get(`${branch.id}|${month}`))
        .filter((row): row is BranchMonthComputation => Boolean(row)),
      accounts,
      formula,
      openingBank: openingAreaBank,
      openingCash: openingAreaCash,
      fullLines: options.fullLines === true,
      bankAccounts: bankAccountsFor('area', areaId),
    })
    openingAreaBank = areaSummary.totals.closing_bank
    openingAreaCash = areaSummary.totals.closing_cash
    if (!requestedAreaMonths.includes(month)) continue
    summaries.push(areaSummary)
    for (const branch of areaBranches) {
      const summary = summariesByBranchMonth.get(`${branch.id}|${month}`)
      if (summary) summaries.push(summary)
    }
  }
  return {
    summaries,
    branches: areaBranches,
    formulaVersion: formula.version,
    months: requestedAreaMonths,
  }
}

function orderedMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
}

function consolidateBranchSummaries(args: {
  scopeType: 'zone'
  scopeId: string
  scopeName: string
  month: string
  branches: MonthlySummary[]
  formulaVersion: string
  allLinesByBranchMonth: Map<string, SummaryLine[]>
  fullLines: boolean
  bankAccounts?: BankAccountSummary[]
}): MonthlySummary {
  const {
    scopeType,
    scopeId,
    scopeName,
    month,
    branches,
    formulaVersion,
    allLinesByBranchMonth,
    fullLines,
    bankAccounts = [],
  } = args
  const map = new Map<string, SummaryLine>()
  for (const summary of branches) {
    const lines =
      allLinesByBranchMonth.get(`${summary.scope_id}|${month}`) ?? summary.lines
    for (const line of lines) {
      const key = line.account_id
        ? `account:${line.account_id}`
        : `manual:${line.section}:${line.name.toLowerCase()}`
      pushLine(map, key, {
        account_id: line.account_id,
        sage_code: line.sage_code,
        qb_code: line.qb_code,
        name: line.name,
        section: line.section,
        sort_order: line.sort_order,
        bank: line.bank,
        cash: line.cash,
      })
    }
  }
  const ordered = [...map.values()].sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
  )
  const lines = fullLines ? ordered : ordered.filter((line) => line.total !== 0)

  const sum = (key: keyof MonthlySummary['totals']) =>
    roundMoney(
      branches.reduce((total, summary) => total + Number(summary.totals[key] ?? 0), 0),
    )
  const totals: MonthlySummaryTotals = {
    opening_bank: sum('opening_bank'),
    opening_cash: sum('opening_cash'),
    bank_inflow: roundMoney(branches.reduce((t, s) => t + s.totals.bank_inflow, 0)),
    cash_inflow: roundMoney(branches.reduce((t, s) => t + s.totals.cash_inflow, 0)),
    total_inflow: roundMoney(branches.reduce((t, s) => t + s.totals.total_inflow, 0)),
    bank_expenditure: roundMoney(
      branches.reduce((t, s) => t + s.totals.bank_expenditure, 0),
    ),
    cash_expenditure: roundMoney(
      branches.reduce((t, s) => t + s.totals.cash_expenditure, 0),
    ),
    total_expenditure: roundMoney(
      branches.reduce((t, s) => t + s.totals.total_expenditure, 0),
    ),
    bank_remittance: roundMoney(
      branches.reduce((t, s) => t + s.totals.bank_remittance, 0),
    ),
    cash_remittance: roundMoney(
      branches.reduce((t, s) => t + s.totals.cash_remittance, 0),
    ),
    total_remittance: roundMoney(
      branches.reduce((t, s) => t + s.totals.total_remittance, 0),
    ),
    bank_outflow: roundMoney(branches.reduce((t, s) => t + s.totals.bank_outflow, 0)),
    cash_outflow: roundMoney(branches.reduce((t, s) => t + s.totals.cash_outflow, 0)),
    total_outflow: roundMoney(branches.reduce((t, s) => t + s.totals.total_outflow, 0)),
    closing_bank: roundMoney(branches.reduce((t, s) => t + s.totals.closing_bank, 0)),
    closing_cash: roundMoney(branches.reduce((t, s) => t + s.totals.closing_cash, 0)),
    closing_total: roundMoney(branches.reduce((t, s) => t + s.totals.closing_total, 0)),
  }
  const attendanceTotals = branches.reduce(
    (acc, summary) => ({
      total: acc.total + summary.attendance.total,
      expected_weeks: acc.expected_weeks + summary.attendance.expected_weeks,
      weeks_present: acc.weeks_present + summary.attendance.weeks_present,
      missing_dates: [
        ...acc.missing_dates,
        ...summary.attendance.missing_dates.map(
          (date) => `${summary.scope_name}: ${date}`,
        ),
      ],
      incomplete: acc.incomplete || summary.attendance.incomplete,
    }),
    {
      total: 0,
      expected_weeks: 0,
      weeks_present: 0,
      missing_dates: [] as string[],
      incomplete: false,
    },
  )
  const attendance: AttendanceSummary = {
    ...attendanceTotals,
    missing_weeks: [],
  }
  const remittance = aggregateRemittanceCompleteness(
    branches.map((summary) => summary.remittance),
  )
  const flags = new Set<string>()
  for (const summary of branches) for (const flag of summary.flags) flags.add(flag)
  if (attendance.incomplete) flags.add('attendance_incomplete')
  if (remittance.incomplete) flags.add('remittance_incomplete')

  return {
    scope_type: scopeType,
    scope_id: scopeId,
    scope_name: scopeName,
    period_month: month,
    is_consolidated: true,
    formula_version: formulaVersion,
    lines,
    tithes_offerings: {
      bank: roundMoney(branches.reduce((t, s) => t + s.tithes_offerings.bank, 0)),
      cash: roundMoney(branches.reduce((t, s) => t + s.tithes_offerings.cash, 0)),
      total: roundMoney(branches.reduce((t, s) => t + s.tithes_offerings.total, 0)),
    },
    weekly_inflows: Array.from({ length: 5 }, (_, index) => index + 1).map((weekNo) => {
      const rows = branches
        .map((summary) => summary.weekly_inflows.find((row) => row.week_no === weekNo))
        .filter((row): row is WeeklyInflowRow => Boolean(row))
      const bank = roundMoney(rows.reduce((t, r) => t + r.bank, 0))
      const cash = roundMoney(rows.reduce((t, r) => t + r.cash, 0))
      const otherBank = roundMoney(rows.reduce((t, r) => t + r.other_bank, 0))
      const otherCash = roundMoney(rows.reduce((t, r) => t + r.other_cash, 0))
      return {
        week_no: weekNo,
        week_date: rows[0]?.week_date ?? weekSundayForMonth(month, weekNo),
        bank,
        cash,
        tithes_total: roundMoney(bank + cash),
        other_bank: otherBank,
        other_cash: otherCash,
        other_total: roundMoney(otherBank + otherCash),
        total: roundMoney(bank + cash + otherBank + otherCash),
        status: rows.length > 0 ? 'consolidated' : 'missing',
        approval_status: 'not_required',
        no_entry: false,
      }
    }),
    bank_accounts: bankAccounts,
    mf: branches.some((s) => s.mf !== null)
      ? roundMoney(branches.reduce((t, s) => t + (s.mf ?? 0), 0))
      : null,
    mf_low: roundMoney(branches.reduce((t, s) => t + s.mf_low, 0)),
    mf_high: roundMoney(branches.reduce((t, s) => t + s.mf_high, 0)),
    area_retained: roundMoney(branches.reduce((t, s) => t + s.area_retained, 0)),
    savings_retained: roundMoney(branches.reduce((t, s) => t + s.savings_retained, 0)),
    intervention_due: roundMoney(branches.reduce((t, s) => t + s.intervention_due, 0)),
    faith_city: roundMoney(branches.reduce((t, s) => t + s.faith_city, 0)),
    total_due: roundMoney(branches.reduce((t, s) => t + s.total_due, 0)),
    totals,
    attendance,
    remittance,
    branch_settings: { pays_intervention: false },
    flags: [...flags],
    branch_count: branches.length,
  }
}

function aggregateRemittanceCompleteness(
  rows: RemittanceCompleteness[],
): RemittanceCompleteness {
  const missing = new Set<number>()
  const pending = new Set<number>()
  const noEntry = new Set<number>()
  let expected = 0
  let captured = 0
  let confirmed = 0
  let incomplete = false
  for (const row of rows) {
    expected += row.expected_weeks
    captured += row.captured_weeks
    confirmed += row.confirmed_weeks
    for (const week of row.missing_weeks) missing.add(week)
    for (const week of row.pending_approval_weeks) pending.add(week)
    for (const week of row.no_entry_weeks) noEntry.add(week)
    if (row.incomplete) incomplete = true
  }
  return {
    expected_weeks: expected,
    captured_weeks: captured,
    confirmed_weeks: confirmed,
    missing_weeks: [...missing].sort((a, b) => a - b),
    pending_approval_weeks: [...pending].sort((a, b) => a - b),
    no_entry_weeks: [...noEntry].sort((a, b) => a - b),
    incomplete,
    weeks: [],
  }
}

function buildAreaMonthSummary(args: {
  areaId: string
  areaName: string
  month: string
  ownRows: RangeFinanceRows
  branchSummaries: BranchMonthComputation[]
  accounts: RawAccount[]
  formula: Awaited<ReturnType<typeof getCurrentWecaFormula>>
  openingBank: number
  openingCash: number
  fullLines: boolean
  bankAccounts?: BankAccountSummary[]
}): MonthlySummary {
  const {
    areaId,
    areaName,
    month,
    ownRows,
    branchSummaries,
    accounts,
    formula,
    openingBank,
    openingCash,
    fullLines,
    bankAccounts = [],
  } = args
  const accountById = new Map(accounts.map((account) => [account.id, account]))
  const lines = new Map<string, SummaryLine>()

  for (const row of ownRows.inflows.filter(
    (row) => monthKey(row.period_month) === month,
  )) {
    const account = accountById.get(String(row.account))
    if (!account) continue
    pushAccountLine(
      lines,
      account,
      account.name,
      account.section,
      roundMoney(moneyNumber(row.bank_amount)),
      roundMoney(moneyNumber(row.cash_amount)),
    )
  }
  for (const row of ownRows.transfers.filter(
    (row) => monthKey(row.period_month) === month,
  )) {
    const amount = roundMoney(Math.max(0, moneyNumber(row.amount)))
    if (amount === 0) continue
    if (String(row.kind) === 'bank_withdrawal') {
      const account = findAccountByName(
        accounts,
        'area',
        (name) => name === 'bank withdrawal' || name === 'bank withdrawals',
        'income',
      )
      pushAccountLine(lines, account, 'Bank withdrawal', 'income', -amount, amount)
    } else {
      const account = findAccountByName(
        accounts,
        'area',
        (name) => name.startsWith('cash lodgement'),
        'income',
      )
      pushAccountLine(lines, account, 'Cash Lodgements', 'income', amount, -amount)
    }
  }
  for (const row of ownRows.expenses.filter(
    (row) => monthKey(row.period_month) === month,
  )) {
    if (String(row.status ?? 'confirmed') === 'draft') continue
    const account = accountById.get(String(row.account))
    if (!account) continue
    pushAccountLine(
      lines,
      account,
      account.name,
      account.section,
      roundMoney(moneyNumber(row.bank_amount)),
      roundMoney(moneyNumber(row.cash_amount)),
    )
  }

  // Branch remittances received at area HQ (intercompany inflow).
  let branchMfLow = 0
  let branchMfHigh = 0
  let branchIntervention = 0
  let branchFaithCity = 0
  for (const computation of branchSummaries) {
    const tithes = computation.summary.tithes_offerings.total
    const rules = formula.rules
    const mfHighMin = rules.mf_high_min
    if (tithes >= mfHighMin) {
      branchMfHigh += computation.remittanceInputs.mf
    } else {
      branchMfLow += computation.remittanceInputs.mf
    }
    branchIntervention += computation.remittanceInputs.intervention
    branchFaithCity += computation.remittanceInputs.faithCity
  }
  const addAreaAccount = (
    matcher: (name: string) => boolean,
    fallback: string,
    section: string,
    amount: number,
  ) => {
    if (amount <= 0) return
    const account = findAccountByName(accounts, 'area', matcher, section)
    pushAccountLine(lines, account, fallback, section, roundMoney(amount), 0)
  }
  addAreaAccount(
    (name) => name.includes('20% missionary fund received'),
    '20% Missionary fund received from Branches',
    'intercompany',
    branchMfHigh,
  )
  addAreaAccount(
    (name) => name.includes('10% missionary fund received'),
    '10% Missionary Fund Received from Branches',
    'intercompany',
    branchMfLow,
  )
  addAreaAccount(
    (name) => name.includes('intervention') && name.includes('branches'),
    'Intervention (Repayment) From Branches',
    'intercompany',
    branchIntervention,
  )
  if (branchFaithCity > 0) {
    pushAccountLine(
      lines,
      undefined,
      'Faith City Project received from Branches',
      'income',
      roundMoney(branchFaithCity),
      0,
    )
  }

  const ordered = [...lines.values()].sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
  )
  const areaAccounts = accountsForTemplate(accounts, 'area', [
    'income',
    'intercompany',
    'capital',
    'programme',
    'recurrent',
    'remittance',
  ])
  let allLines = ordered
  if (fullLines) {
    allLines = areaAccounts.map((account) => {
      const current = lines.get(lineMapKey(account))
      return current ? current : zeroLine(account)
    })
    const chartIds = new Set(areaAccounts.map((account) => lineMapKey(account)))
    for (const line of ordered) {
      if (!line.account_id || !chartIds.has(line.account_id)) {
        if (line.total !== 0) allLines.push(line)
      }
    }
  }
  let bankInflow = 0
  let cashInflow = 0
  let bankExpenditure = 0
  let cashExpenditure = 0
  let bankRemittance = 0
  let cashRemittance = 0
  for (const line of ordered) {
    if (line.section === 'income' || line.section === 'intercompany') {
      bankInflow = roundMoney(bankInflow + line.bank)
      cashInflow = roundMoney(cashInflow + line.cash)
    } else if (line.section === 'remittance') {
      bankRemittance = roundMoney(bankRemittance + line.bank)
      cashRemittance = roundMoney(cashRemittance + line.cash)
    } else if (
      line.section === 'capital' ||
      line.section === 'programme' ||
      line.section === 'recurrent'
    ) {
      bankExpenditure = roundMoney(bankExpenditure + line.bank)
      cashExpenditure = roundMoney(cashExpenditure + line.cash)
    }
  }
  const bankOutflow = roundMoney(bankExpenditure + bankRemittance)
  const cashOutflow = roundMoney(cashExpenditure + cashRemittance)
  const closingBank = roundMoney(openingBank + bankInflow - bankOutflow)
  const closingCash = roundMoney(openingCash + cashInflow - cashOutflow)
  const branchFlags = new Set<string>()
  for (const computation of branchSummaries) {
    for (const flag of computation.summary.flags) branchFlags.add(flag)
  }
  const flags: string[] = []
  if (branchFlags.has('attendance_incomplete')) flags.push('attendance_incomplete')
  if (branchFlags.has('remittance_incomplete')) flags.push('remittance_incomplete')
  return {
    scope_type: 'area',
    scope_id: areaId,
    scope_name: areaName,
    period_month: month,
    is_consolidated: true,
    formula_version: formula.version,
    lines: fullLines ? allLines : ordered.filter((line) => line.total !== 0),
    tithes_offerings: { bank: 0, cash: 0, total: 0 },
    weekly_inflows: [],
    bank_accounts: bankAccounts,
    mf: null,
    mf_low: 0,
    mf_high: 0,
    area_retained: 0,
    savings_retained: 0,
    intervention_due: roundMoney(branchIntervention),
    faith_city: roundMoney(branchFaithCity),
    total_due: 0,
    totals: {
      opening_bank: roundMoney(openingBank),
      opening_cash: roundMoney(openingCash),
      bank_inflow: bankInflow,
      cash_inflow: cashInflow,
      total_inflow: roundMoney(bankInflow + cashInflow),
      bank_expenditure: bankExpenditure,
      cash_expenditure: cashExpenditure,
      total_expenditure: roundMoney(bankExpenditure + cashExpenditure),
      bank_remittance: bankRemittance,
      cash_remittance: cashRemittance,
      total_remittance: roundMoney(bankRemittance + cashRemittance),
      bank_outflow: bankOutflow,
      cash_outflow: cashOutflow,
      total_outflow: roundMoney(bankOutflow + cashOutflow),
      closing_bank: closingBank,
      closing_cash: closingCash,
      closing_total: roundMoney(closingBank + closingCash),
    },
    attendance: {
      total: branchSummaries.reduce((t, row) => t + row.summary.attendance.total, 0),
      expected_weeks: branchSummaries.reduce(
        (t, row) => t + row.summary.attendance.expected_weeks,
        0,
      ),
      weeks_present: branchSummaries.reduce(
        (t, row) => t + row.summary.attendance.weeks_present,
        0,
      ),
      incomplete: branchFlags.has('attendance_incomplete'),
      missing_dates: [],
      missing_weeks: [],
    },
    remittance: aggregateRemittanceCompleteness(
      branchSummaries.map((row) => row.summary.remittance),
    ),
    branch_settings: { pays_intervention: false },
    flags,
    branch_count: branchSummaries.length,
  }
}

export interface AvailableFunds {
  bank: number
  cash: number
  as_of: string
}

/**
 * Cash/bank position for a branch or area up to a date. Weekly Tithes and
 * other inflows add to funds; expenses and transfers consume them; a bank
 * withdrawal moves bank to cash, a cash lodgement moves cash to bank.
 */
export async function computeAvailableFunds(
  event: H3Event,
  scope: PortalScope,
  scopeType: 'branch' | 'area',
  scopeId: string,
  asOfDate: string,
  exclude?: { expenseId?: string; transferId?: string },
): Promise<AvailableFunds> {
  const date = dateKey(asOfDate)
  if (scopeType === 'branch') {
    const [weeklyRes, inflowsRes, expensesRes, transfersRes, settingsRes] =
      await Promise.all([
        listItems<Record<string, unknown>>(event, scope, 'finance_weekly_remittances', {
          filter: { branch: { _eq: scopeId } },
          fields: [
            'id',
            'period_month',
            'week_date',
            'bank_amount',
            'cash_amount',
            'tithes_offerings',
            'no_entry',
          ],
          limit: -1,
        }),
        listItems<Record<string, unknown>>(event, scope, 'finance_inflows', {
          filter: { scope_type: { _eq: 'branch' }, scope_id: { _eq: scopeId } },
          fields: ['id', 'entry_date', 'period_month', 'bank_amount', 'cash_amount'],
          limit: -1,
        }),
        listItems<Record<string, unknown>>(event, scope, 'finance_expenses', {
          filter: { scope_type: { _eq: 'branch' }, scope_id: { _eq: scopeId } },
          fields: [
            'id',
            'expense_date',
            'period_month',
            'bank_amount',
            'cash_amount',
            'status',
          ],
          limit: -1,
        }),
        listItems<Record<string, unknown>>(event, scope, 'finance_transfers', {
          filter: { scope_type: { _eq: 'branch' }, scope_id: { _eq: scopeId } },
          fields: ['id', 'transfer_date', 'period_month', 'kind', 'amount'],
          limit: -1,
        }),
        listItems<Record<string, unknown>>(event, scope, 'finance_branch_settings', {
          filter: { branch: { _eq: scopeId } },
          fields: ['opening_cash_balance'],
          limit: 1,
        }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
      ])
    let bank = 0
    let cash = roundMoney(moneyNumber(settingsRes.data[0]?.opening_cash_balance ?? 0))
    const openingAccounts = await listItems<Record<string, unknown>>(
      event,
      scope,
      'finance_bank_accounts',
      {
        filter: {
          _and: [
            { scope_type: { _eq: 'branch' } },
            { scope_id: { _eq: scopeId } },
            { active: { _eq: true } },
          ],
        },
        fields: ['opening_balance'],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const account of openingAccounts.data) {
      bank += roundMoney(moneyNumber(account.opening_balance))
    }
    for (const row of weeklyRes.data) {
      const rowDate = dateKey(row.week_date) || `${monthKey(row.period_month)}-01`
      if (rowDate > date) continue
      if (row.no_entry === true) continue
      bank += roundMoney(moneyNumber(row.bank_amount ?? row.tithes_offerings))
      cash += roundMoney(moneyNumber(row.cash_amount))
    }
    for (const row of inflowsRes.data) {
      const rowDate = dateKey(row.entry_date) || `${monthKey(row.period_month)}-01`
      if (rowDate > date) continue
      bank += roundMoney(moneyNumber(row.bank_amount))
      cash += roundMoney(moneyNumber(row.cash_amount))
    }
    for (const row of expensesRes.data) {
      if (exclude?.expenseId && String(row.id) === exclude.expenseId) continue
      if (String(row.status ?? 'confirmed') === 'draft') continue
      const rowDate = dateKey(row.expense_date) || `${monthKey(row.period_month)}-01`
      if (rowDate > date) continue
      bank -= roundMoney(moneyNumber(row.bank_amount))
      cash -= roundMoney(moneyNumber(row.cash_amount))
    }
    for (const row of transfersRes.data) {
      if (exclude?.transferId && String(row.id) === exclude.transferId) continue
      const rowDate = dateKey(row.transfer_date) || `${monthKey(row.period_month)}-01`
      if (rowDate > date) continue
      const amount = roundMoney(Math.max(0, moneyNumber(row.amount)))
      if (String(row.kind) === 'bank_withdrawal') {
        bank -= amount
        cash += amount
      } else {
        bank += amount
        cash -= amount
      }
    }
    return {
      bank: roundMoney(bank),
      cash: roundMoney(cash),
      as_of: date,
    }
  }

  const [inflowsRes, expensesRes, transfersRes] = await Promise.all([
    listItems<Record<string, unknown>>(event, scope, 'finance_inflows', {
      filter: { scope_type: { _eq: 'area' }, scope_id: { _eq: scopeId } },
      fields: ['id', 'entry_date', 'period_month', 'bank_amount', 'cash_amount'],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_expenses', {
      filter: { scope_type: { _eq: 'area' }, scope_id: { _eq: scopeId } },
      fields: [
        'id',
        'expense_date',
        'period_month',
        'bank_amount',
        'cash_amount',
        'status',
      ],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'finance_transfers', {
      filter: { scope_type: { _eq: 'area' }, scope_id: { _eq: scopeId } },
      fields: ['id', 'transfer_date', 'period_month', 'kind', 'amount'],
      limit: -1,
    }),
  ])
  let bank = 0
  let cash = 0
  const areaOpeningAccounts = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_bank_accounts',
    {
      filter: {
        _and: [
          { scope_type: { _eq: 'area' } },
          { scope_id: { _eq: scopeId } },
          { active: { _eq: true } },
        ],
      },
      fields: ['opening_balance'],
      limit: -1,
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  for (const account of areaOpeningAccounts.data) {
    bank += roundMoney(moneyNumber(account.opening_balance))
  }
  for (const row of inflowsRes.data) {
    const rowDate = dateKey(row.entry_date) || `${monthKey(row.period_month)}-01`
    if (rowDate > date) continue
    bank += roundMoney(moneyNumber(row.bank_amount))
    cash += roundMoney(moneyNumber(row.cash_amount))
  }
  for (const row of expensesRes.data) {
    if (exclude?.expenseId && String(row.id) === exclude.expenseId) continue
    if (String(row.status ?? 'confirmed') === 'draft') continue
    const rowDate = dateKey(row.expense_date) || `${monthKey(row.period_month)}-01`
    if (rowDate > date) continue
    bank -= roundMoney(moneyNumber(row.bank_amount))
    cash -= roundMoney(moneyNumber(row.cash_amount))
  }
  for (const row of transfersRes.data) {
    if (exclude?.transferId && String(row.id) === exclude.transferId) continue
    const rowDate = dateKey(row.transfer_date) || `${monthKey(row.period_month)}-01`
    if (rowDate > date) continue
    const amount = roundMoney(Math.max(0, moneyNumber(row.amount)))
    if (String(row.kind) === 'bank_withdrawal') {
      bank -= amount
      cash += amount
    } else {
      bank += amount
      cash -= amount
    }
  }
  return { bank: roundMoney(bank), cash: roundMoney(cash), as_of: date }
}

export function currentFormulaVersion(): string {
  return CURRENT_WECA_FORMULA_VERSION
}

export function canManageIntervention(scope: PortalScope): boolean {
  return (
    scope.isArea ||
    scope.roles.includes('area_admin') ||
    scope.roles.includes('super_admin') ||
    Boolean(scope.positionalAccess?.treasurerRoles?.includes('area_treasurer'))
  )
}
