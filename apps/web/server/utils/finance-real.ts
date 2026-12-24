import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import {
  listItems,
  mergeFilters,
  requireCan,
  resolveZoneAreaBranchIds,
  scopeZoneIds,
} from './portal'
import type { WecaFormulaRow } from '../../types/finance'
import type { FinanceQuarter } from '@afc/shared'
import { parseFinanceQuarters } from '@afc/shared'
import { wecaFormulaRulesSchema, type WecaFormulaRules } from '@afc/shared/weca'

/** Only the board-ratified 2026 WECA formula is used by the new finance module. */
export const CURRENT_WECA_FORMULA_VERSION = 'weca-2026-01'

export interface CurrentWecaFormula {
  version: string
  effective_from: string
  rules: WecaFormulaRules
  notes: string | null
}

export function financeAmountsVisible(scope: PortalScope): boolean {
  return (
    scope.isArea ||
    scope.roles.includes('branch_admin') ||
    scope.roles.includes('zone_admin') ||
    Boolean(scope.positionalAccess?.treasurerModules?.length) ||
    scope.customGrants.some(
      (grant) =>
        grant.collection === 'branch_financial_records' && grant.action === 'read',
    )
  )
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function moneyNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  const parsed = Number(String(value).replace(/,/g, ''))
  if (!Number.isFinite(parsed)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A money value is not a valid number',
      data: { code: 'invalid_money' },
    })
  }
  return parsed
}

export function requireNonNegativeMoney(value: unknown, field: string): number {
  const parsed = moneyNumber(value)
  if (parsed < 0) {
    throw createError({
      statusCode: 400,
      statusMessage: `${field} cannot be negative`,
      data: { code: 'negative_money', field },
    })
  }
  return parsed
}

export async function getCurrentWecaFormula(
  event: H3Event,
  scope: PortalScope,
): Promise<CurrentWecaFormula> {
  requireCan(scope, 'branch_financial_records', 'read')
  const result = await listItems<WecaFormulaRow>(event, scope, 'weca_return_formulas', {
    filter: { version: { _eq: CURRENT_WECA_FORMULA_VERSION } },
    fields: ['version', 'effective_from', 'rules', 'notes'],
    limit: 1,
  })
  const row = result.data[0]
  if (!row) {
    throw createError({
      statusCode: 409,
      statusMessage: 'The current WECA formula is not configured',
      data: { code: 'formula_not_configured' },
    })
  }
  const parsed = wecaFormulaRulesSchema.safeParse(row.rules)
  if (!parsed.success) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The current WECA formula rules are incomplete',
      data: { code: 'formula_invalid' },
    })
  }
  const rules = parsed.data
  const numericRules = Object.values(rules)
  if (
    numericRules.some((value) => !Number.isFinite(value) || value < 0) ||
    rules.mf_low_min > rules.mf_high_min ||
    rules.mf_low_rate > 1 ||
    rules.mf_high_rate > 1 ||
    rules.area_rate > 1 ||
    rules.savings_rate > 1
  ) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The current WECA formula rules are outside the valid range',
      data: { code: 'formula_invalid' },
    })
  }
  return {
    version: row.version,
    effective_from: row.effective_from,
    rules,
    notes: row.notes ?? null,
  }
}

export interface WecaRemittanceComputation {
  formula_version: string
  income: number
  mf: number | null
  area_retained: number
  savings_retained: number
  intervention: number
  faith_city: number
  total_due: number
}

/**
 * Apply the configured WECA 2026 rules to one month's income. The weekly
 * threshold is explicitly monthly: callers sum every week in the month first,
 * then pass that total here. No rate or threshold is repeated in code.
 */
export function computeWecaMonthly(
  income: number,
  intervention: number,
  faithCity: number,
  rules: WecaFormulaRules,
  version = CURRENT_WECA_FORMULA_VERSION,
): WecaRemittanceComputation {
  const safeIncome = roundMoney(Math.max(0, moneyNumber(income)))
  const safeIntervention = roundMoney(Math.max(0, moneyNumber(intervention)))
  const safeFaithCity = roundMoney(Math.max(0, moneyNumber(faithCity)))
  let mf: number | null
  if (safeIncome >= rules.mf_high_min) {
    mf = roundMoney(safeIncome * rules.mf_high_rate)
  } else if (safeIncome >= rules.mf_low_min) {
    mf = roundMoney(safeIncome * rules.mf_low_rate)
  } else {
    mf = null
  }
  const areaRetained = roundMoney(safeIncome * rules.area_rate)
  const savingsRetained = roundMoney(safeIncome * rules.savings_rate)
  return {
    formula_version: version,
    income: safeIncome,
    mf,
    area_retained: areaRetained,
    savings_retained: savingsRetained,
    intervention: safeIntervention,
    faith_city: safeFaithCity,
    total_due: roundMoney((mf ?? 0) + safeIntervention + safeFaithCity),
  }
}

export function parseQuartersQuery(event: H3Event): FinanceQuarter[] {
  const query = getQuery(event)
  const quarters = parseFinanceQuarters(query.quarters)
  if (!quarters) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Quarters must be selected from Q1, Q2, Q3 and Q4',
      data: { code: 'quarters_invalid' },
    })
  }
  return quarters
}

export function parseFiscalYear(
  raw: unknown,
  fallback: number = new Date().getFullYear(),
): number {
  if (raw === undefined || raw === null || raw === '') return fallback
  const year = Number(raw)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Year must be a four-digit fiscal year',
      data: { code: 'year_invalid' },
    })
  }
  return year
}

export async function resolveFinanceBranchFilter(
  event: H3Event,
  scope: PortalScope,
  query: Record<string, unknown>,
): Promise<Record<string, unknown> | undefined> {
  const branch =
    typeof query.branch === 'string' && query.branch !== '' ? query.branch : undefined
  const zone =
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined
  const area =
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined
  const pickBranchIds = await resolveZoneAreaBranchIds(event, scope, zone, area)
  if (pickBranchIds) {
    if (branch) {
      return pickBranchIds.includes(branch)
        ? { branch: { _eq: branch } }
        : { branch: { _in: [] as string[] } }
    }
    return { branch: { _in: pickBranchIds } }
  }
  if (branch) return { branch: { _eq: branch } }
  if (!scope.isArea) return { branch: { _in: scope.branchIds } }
  return undefined
}

export function mergeFinanceFilters(
  ...filters: Array<Record<string, unknown> | undefined>
): Record<string, unknown> {
  return mergeFilters(...filters) ?? {}
}

export interface FinancePaymentLike {
  type?: unknown
  amount?: unknown
  teller?: unknown
  bank?: unknown
  paid_on?: unknown
  note?: unknown
}

export function normalisePayments(value: unknown): FinancePaymentLike[] {
  if (Array.isArray(value)) return value as FinancePaymentLike[]
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? (parsed as FinancePaymentLike[]) : []
    } catch {
      return []
    }
  }
  return []
}

export interface WeeklyMonthSummary {
  period_month: string
  bank_total: number
  cash_total: number
  income: number
  mf: number | null
  area_retained: number
  savings_retained: number
  intervention: number
  faith_city: number
  total_due: number
  paid_total: number
  remittance_paid: number
  balance_due: number
  entries: number
  formula_version: string
}

export function summariseWeeklyMonths(
  rows: Array<Record<string, unknown>>,
  formula: CurrentWecaFormula,
): WeeklyMonthSummary[] {
  const months = new Map<
    string,
    {
      bank: number
      cash: number
      income: number
      entries: number
      payments: FinancePaymentLike[]
    }
  >()
  for (const row of rows) {
    const key = String(row.period_month ?? '').slice(0, 7)
    if (!key) continue
    const current = months.get(key) ?? {
      bank: 0,
      cash: 0,
      income: 0,
      entries: 0,
      payments: [],
    }
    const hasBank =
      row.bank_amount !== undefined &&
      row.bank_amount !== null &&
      String(row.bank_amount) !== ''
    const hasCash =
      row.cash_amount !== undefined &&
      row.cash_amount !== null &&
      String(row.cash_amount) !== ''
    const fallbackTotal = moneyNumber(row.tithes_offerings ?? 0)
    const rowBank =
      !hasBank && !hasCash ? fallbackTotal : hasBank ? moneyNumber(row.bank_amount) : 0
    const rowCash = !hasBank && !hasCash ? 0 : hasCash ? moneyNumber(row.cash_amount) : 0
    current.bank += roundMoney(Math.max(0, rowBank))
    current.cash += roundMoney(Math.max(0, rowCash))
    current.income += roundMoney(Math.max(0, rowBank) + Math.max(0, rowCash))
    current.entries += 1
    current.payments.push(...normalisePayments(row.payments))
    months.set(key, current)
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, bucket]) => {
      let intervention = 0
      let faithCity = 0
      let paidTotal = 0
      let remittancePaid = 0
      for (const payment of bucket.payments) {
        const amount = roundMoney(Math.max(0, moneyNumber(payment.amount)))
        paidTotal += amount
        const type = String(payment.type ?? 'other')
        if (type === 'intervention') intervention += amount
        if (type === 'faith_city') faithCity += amount
        if (type === 'mf' || type === 'intervention' || type === 'faith_city') {
          remittancePaid += amount
        }
      }
      const computation = computeWecaMonthly(
        bucket.income,
        intervention,
        faithCity,
        formula.rules,
        formula.version,
      )
      const remittancePaidRounded = roundMoney(remittancePaid)
      return {
        period_month: period,
        bank_total: roundMoney(bucket.bank),
        cash_total: roundMoney(bucket.cash),
        income: computation.income,
        mf: computation.mf,
        area_retained: computation.area_retained,
        savings_retained: computation.savings_retained,
        intervention: computation.intervention,
        faith_city: computation.faith_city,
        total_due: computation.total_due,
        paid_total: roundMoney(paidTotal),
        remittance_paid: remittancePaidRounded,
        balance_due: roundMoney(computation.total_due - remittancePaidRounded),
        entries: bucket.entries,
        formula_version: formula.version,
      }
    })
}

export interface StatementLineLike {
  bank?: unknown
  cash?: unknown
  total?: unknown
}

export interface StatementTotals {
  bank_total: number
  cash_total: number
  grand_total: number
  bank_accounts_total: number
  cash_in_hand: number
  bank_difference: number
  cash_difference: number
}

export function lineContribution(line: unknown): {
  bank: number
  cash: number
  total: number
} {
  const row = (line ?? {}) as StatementLineLike
  const bank = moneyNumber(row.bank)
  const cash = moneyNumber(row.cash)
  const explicitTotal =
    row.total === null || row.total === undefined || row.total === ''
      ? null
      : moneyNumber(row.total)
  const total =
    bank === 0 && cash === 0 && explicitTotal !== null ? explicitTotal : bank + cash
  return { bank, cash, total: roundMoney(total) }
}

export function computeStatementTotals(
  lines: Record<string, unknown> | null | undefined,
  bankAccounts: unknown,
  cashInHand: unknown,
): StatementTotals {
  let bankTotal = 0
  let cashTotal = 0
  let grandTotal = 0
  for (const line of Object.values(lines ?? {})) {
    const contribution = lineContribution(line)
    bankTotal += contribution.bank
    cashTotal += contribution.cash
    grandTotal += contribution.total
  }
  const accounts = Array.isArray(bankAccounts) ? bankAccounts : []
  let bankAccountsTotal = 0
  for (const account of accounts) {
    if (!account || typeof account !== 'object') continue
    bankAccountsTotal += moneyNumber((account as Record<string, unknown>).balance)
  }
  const cash = moneyNumber(cashInHand)
  const bankRounded = roundMoney(bankTotal)
  const cashRounded = roundMoney(cashTotal)
  return {
    bank_total: bankRounded,
    cash_total: cashRounded,
    grand_total: roundMoney(grandTotal),
    bank_accounts_total: roundMoney(bankAccountsTotal),
    cash_in_hand: roundMoney(cash),
    bank_difference: roundMoney(bankRounded - bankAccountsTotal),
    cash_difference: roundMoney(cashRounded - cash),
  }
}

export function lineHasValue(line: unknown): boolean {
  const row = (line ?? {}) as StatementLineLike
  return (
    moneyNumber(row.bank) !== 0 ||
    moneyNumber(row.cash) !== 0 ||
    (row.total !== null &&
      row.total !== undefined &&
      row.total !== '' &&
      moneyNumber(row.total) !== 0)
  )
}

export async function loadActiveFinanceAccounts(
  event: H3Event,
  scope: PortalScope,
): Promise<Array<Record<string, unknown>>> {
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    {
      filter: { active: { _eq: true } },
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
      sort: 'sort_order,name',
      limit: -1,
    },
  )
  return result.data
}

export function assertStatementAccountScope(
  accounts: Array<Record<string, unknown>>,
  scopeType: 'branch' | 'area',
): Set<string> {
  return new Set(
    accounts
      .filter((row) => row.scope_level === scopeType || row.scope_level === 'both')
      .map((row) => String(row.id)),
  )
}

export function assertBudgetScopeTarget(
  scope: PortalScope,
  scopeType: 'branch' | 'zone' | 'area',
  scopeId: string,
  visibleZones: string[],
): void {
  if (scopeType === 'branch') {
    if (!scope.isArea && !scope.branchIds.includes(scopeId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    return
  }
  if (scopeType === 'zone') {
    const isZoneTreasurer = Boolean(
      scope.positionalAccess?.treasurerRoles?.some(
        (role) => role === 'zone_treasurer' || role === 'area_treasurer',
      ),
    )
    if (!scope.isArea && !scope.roles.includes('zone_admin') && !isZoneTreasurer) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Zone budgets are managed at zone or area administrator level',
        data: { code: 'zone_out_of_scope' },
      })
    }
    if (scope.isArea && visibleZones.length === 0) return
    if (!visibleZones.includes(scopeId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
    return
  }
  if (!scope.isArea || scopeType !== 'area') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Area statements and budgets are limited to area administrators',
      data: { code: 'area_out_of_scope' },
    })
  }
  if (!scope.roles.includes('super_admin') && scope.areaId && scopeId !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
}

/**
 * Zone ids a finance user may target. Area admins can target zones inside
 * their area; zone/branch staff keep the existing scopeZoneIds derivation.
 */
export async function financeVisibleZoneIds(
  event: H3Event,
  scope: PortalScope,
): Promise<string[]> {
  if (!scope.isArea) return scopeZoneIds(event, scope)
  const zones = await listItems<{ id: string; area?: string | null }>(
    event,
    scope,
    'zones',
    { fields: ['id', 'area'], limit: -1 },
  ).catch(() => ({ data: [] as Array<{ id: string; area?: string | null }> }))
  return zones.data
    .filter(
      (zone) =>
        scope.roles.includes('super_admin') ||
        !scope.areaId ||
        !zone.area ||
        zone.area === scope.areaId,
    )
    .map((zone) => String(zone.id))
}

export function assertStatementScopeTarget(
  scope: PortalScope,
  scopeType: 'branch' | 'area',
  scopeId: string,
): void {
  assertBudgetScopeTarget(scope, scopeType, scopeId, [])
}
