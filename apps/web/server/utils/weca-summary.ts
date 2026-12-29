import type { H3Event } from 'h3'
import type {
  FinanceSummary,
  FinanceSummaryLine,
  WecaReturnRow,
} from '../../types/finance'
import {
  branchNames,
  listItems,
  mergeFilters,
  scopeFilter,
  visibleFields,
  type PortalScope,
} from './portal'

const RETURN_FIELDS = [
  'id',
  'branch',
  'financial_record',
  'period',
  'computation_status',
  'formula_version',
  'computed_mf',
  'computed_area',
  'computed_savings',
  'computed_intervention',
  'computed_faith_city',
  'total_due',
  'generated_at',
  'submitted_at',
  'confirmed_at',
]

const MAX_SUMMARY_ROWS = 5000

function toDecimal(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function toMoney(value: number): string {
  // Thousands separators per the board convention (Dec 2026).
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

/**
 * Monthly board-sheet summary (AFC-475, ADR-0008 R4).
 *
 * The sheet's `TOTAL REMITTANCE DUE = MF + intervention + Faith City` is
 * re-derived here from the normalized `(branch, period)` lines, never stored
 * as a second number that could disagree with the lines. Area/savings lines
 * are shown separately as retained (R2): they never enter the remittance.
 *
 * Two deliberate non-computations:
 * - A `formula_pending` line (or any line whose computed fields are null)
 *   contributes nothing to the totals and is counted in `pending`, not
 *   zero-filled. Zero-filling would present "no formula yet" as "owes
 *   nothing", which is a fabricated dues figure (risk lens: one-way door).
 * - Amounts are aggregated only when the caller's grants reveal computed
 *   fields (§11.1: area+). Otherwise totals are null and `amounts_visible`
 *   is false; the caller still sees counts and pending flags.
 *
 * The JSON summary route and the returns CSV route both read this collector
 * with the same period and the same scope, so the export cannot drift from
 * the page (welfare-report.ts precedent).
 */
/** `YYYY-MM`, or an inclusive `{ from, to }` month range (quarter/year/custom). */
export type SummaryPeriod = string | { from: string; to: string }

function periodFilter(period: SummaryPeriod): Record<string, unknown> {
  if (typeof period === 'string') return { period: { _eq: period } }
  // `period` is a text column: Directus rejects _gte/_lte on text, so an
  // inclusive month range is sent as an explicit list (bounded, max 24).
  const months: string[] = []
  const parse = (value: string): [number, number] => {
    const year = Number(value.slice(0, 4))
    const month = Number(value.slice(5, 7))
    return [Number.isFinite(year) ? year : 0, Number.isFinite(month) ? month : 1]
  }
  let [y, m] = parse(period.from)
  const [endY, endM] = parse(period.to)
  while (y < endY || (y === endY && m <= endM)) {
    if (months.length > 24) break
    months.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return { period: { _in: months } }
}

function shiftPeriodYear(period: SummaryPeriod, delta: number): SummaryPeriod {
  if (typeof period === 'string') return shiftPeriodYearStr(period, delta)
  const shift = (m: string): string => shiftPeriodYearStr(m, delta)
  return { from: shift(period.from), to: shift(period.to) }
}

function shiftPeriodYearStr(period: string, delta: number): string {
  const year = Number(period.slice(0, 4))
  return `${year + delta}${period.slice(4)}`
}

export async function collectFinanceSummary(
  event: H3Event,
  scope: PortalScope,
  period: SummaryPeriod,
  branchId: string | string[] | null = null,
): Promise<FinanceSummary> {
  const amountsVisible = visibleFields(scope, 'weca_returns', ['total_due']).includes(
    'total_due',
  )

  const result = await listItems<Record<string, unknown>>(event, scope, 'weca_returns', {
    filter: mergeFilters(
      periodFilter(period),
      Array.isArray(branchId)
        ? { branch: { _in: branchId } }
        : branchId
          ? { branch: { _eq: branchId } }
          : undefined,
      scopeFilter(scope),
    ),
    fields: visibleFields(scope, 'weca_returns', RETURN_FIELDS),
    sort: 'branch',
    limit: MAX_SUMMARY_ROWS,
  })

  if (result.meta.total > MAX_SUMMARY_ROWS) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'That period has too many return lines for one summary. Narrow the scope, then try again.',
      data: { code: 'range_too_large' },
    })
  }

  const names = await branchNames(event, scope)

  // Tithes & offering (source record `income`) is needed for the combined
  // card: tithes + intervention + Faith City + savings + area project.
  const recordIds = [
    ...new Set(
      result.data
        .map((row) => (row.financial_record ? String(row.financial_record) : ''))
        .filter((id) => id.length > 0),
    ),
  ]
  const recordFields = visibleFields(scope, 'branch_financial_records', ['id', 'income'])
  const incomeVisible = recordFields.includes('income')
  const incomeByRecord = new Map<string, number>()
  if (incomeVisible && recordIds.length > 0) {
    const records = await listItems<{ id: string; income: unknown }>(
      event,
      scope,
      'branch_financial_records',
      {
        filter: {
          _and: [
            { id: { _in: recordIds } },
            ...(scope.isArea ? [] : [{ branch: { _in: scope.branchIds } }]),
          ],
        },
        fields: ['id', 'income'],
        limit: recordIds.length,
      },
    ).catch(() => ({ data: [] as Array<{ id: string; income: unknown }> }))
    for (const record of records.data ?? []) {
      const amount = toDecimal(record.income)
      if (amount !== null) incomeByRecord.set(String(record.id), amount)
    }
  }

  let pending = 0
  let mfTotal = 0
  let interventionTotal = 0
  let faithCityTotal = 0
  let remittanceTotal = 0
  let areaTotal = 0
  let savingsTotal = 0
  let incomeTotal = 0
  const versions = new Set<string>()

  const lines: FinanceSummaryLine[] = result.data.map((row) => {
    const record = row as unknown as WecaReturnRow
    const status = record.computation_status
    if (record.formula_version) versions.add(record.formula_version)

    const mf = toDecimal(record.computed_mf)
    const intervention = toDecimal(record.computed_intervention)
    const faithCity = toDecimal(record.computed_faith_city)
    const total = toDecimal(record.total_due)
    const area = toDecimal(record.computed_area)
    const savings = toDecimal(record.computed_savings)
    const settled =
      amountsVisible &&
      status !== 'formula_pending' &&
      mf !== null &&
      intervention !== null &&
      faithCity !== null &&
      total !== null
    if (!settled) pending += 1
    else {
      mfTotal += mf as number
      interventionTotal += intervention as number
      faithCityTotal += faithCity as number
      remittanceTotal += total as number
      areaTotal += area ?? 0
      savingsTotal += savings ?? 0
      if (incomeVisible) {
        incomeTotal += incomeByRecord.get(String(record.financial_record ?? '')) ?? 0
      }
    }

    return {
      branch: String(record.branch ?? ''),
      branch_name: record.branch ? (names.get(String(record.branch)) ?? null) : null,
      computation_status: status,
      formula_version: record.formula_version ?? null,
      mf: settled ? toMoney(mf as number) : null,
      intervention: settled ? toMoney(intervention as number) : null,
      faith_city: settled ? toMoney(faithCity as number) : null,
      total: settled ? toMoney(total as number) : null,
      area_retained: settled && area !== null ? toMoney(area) : null,
      savings_retained: settled && savings !== null ? toMoney(savings) : null,
    }
  })

  const branchCount = new Set(lines.map((line) => line.branch)).size

  const periodLabel = typeof period === 'string' ? period : period.from + '..' + period.to
  const combinedTotal =
    incomeTotal + interventionTotal + faithCityTotal + savingsTotal + areaTotal
  return {
    period: periodLabel,
    amounts_visible: amountsVisible,
    branches: branchCount,
    pending,
    mf_total: amountsVisible ? toMoney(mfTotal) : null,
    intervention_total: amountsVisible ? toMoney(interventionTotal) : null,
    faith_city_total: amountsVisible ? toMoney(faithCityTotal) : null,
    income_total: amountsVisible && incomeVisible ? toMoney(incomeTotal) : null,
    remittance_total: amountsVisible ? toMoney(remittanceTotal) : null,
    area_retained_total: amountsVisible ? toMoney(areaTotal) : null,
    savings_retained_total: amountsVisible ? toMoney(savingsTotal) : null,
    combined_total: amountsVisible && incomeVisible ? toMoney(combinedTotal) : null,
    versions: [...versions].sort(),
    lines,
  }
}

export interface FinanceCompare {
  period: string
  remittance_total: string | null
  pending: number
  branches: number
  delta_remittance: string | null
  delta_pct: string | null
  has_data: boolean
}

/**
 * Prior-year finance compare (AFC-485, US-A4). Re-runs the same board-sheet
 * collector over the same month one year back and returns the side-by-side
 * remittance with a delta — the finance analogue of the attendance toggle.
 * Same period shape, same scope (the collector enforces both), same
 * pending-not-zero rule: a pending prior side contributes nothing and the
 * delta is null rather than a fabricated figure.
 */
export async function collectFinanceCompare(
  event: H3Event,
  scope: PortalScope,
  period: SummaryPeriod,
  current: FinanceSummary,
): Promise<FinanceCompare | null> {
  const query = getQuery(event)
  const raw = query.compare_prior_year ?? query.compare
  const wantsCompare = raw === true || raw === 'true' || raw === '1'
  if (!wantsCompare) return null
  const priorPeriod = shiftPeriodYear(period, -1)
  const prior = await collectFinanceSummary(event, scope, priorPeriod)
  const toNumber = (value: string | null): number | null =>
    value === null ? null : Number(value)
  const currentTotal = toNumber(current.remittance_total)
  const priorTotal = toNumber(prior.remittance_total)
  const priorPeriodLabel =
    typeof priorPeriod === 'string'
      ? priorPeriod
      : priorPeriod.from + '..' + priorPeriod.to
  return {
    period: priorPeriodLabel,
    remittance_total: prior.remittance_total,
    pending: prior.pending,
    branches: prior.branches,
    delta_remittance:
      currentTotal !== null && priorTotal !== null
        ? formatDeltaAmount(currentTotal - priorTotal)
        : null,
    delta_pct:
      currentTotal !== null && priorTotal !== null && priorTotal !== 0
        ? `${(((currentTotal - priorTotal) / priorTotal) * 100).toFixed(1)}%`
        : null,
    has_data: prior.lines.length > 0,
  }
}

function formatDeltaAmount(diff: number): string {
  return (diff >= 0 ? '+' : '−') + toMoney(Math.abs(diff))
}
