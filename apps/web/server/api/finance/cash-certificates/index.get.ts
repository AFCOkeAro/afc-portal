import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import {
  loadMonthlySummaries,
  sundayDatesInMonth,
  weekSundayForMonth,
} from '../../../utils/finance-summary'
import {
  CASH_CERT_DENOMINATIONS,
  CASH_CERT_OTHER_CATEGORIES,
  adminFetch,
  asRecord,
  sumNumbers,
} from '../../../utils/finance-templates'
import { cashWorksheetWeekCount } from '../../../utils/finance-cash'

/** GET /api/finance/cash-certificates?branch=&month=YYYY-MM */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const branchId = typeof query.branch === 'string' ? query.branch : ''
  const month = typeof query.month === 'string' ? query.month : ''
  if (!branchId) throw createError({ statusCode: 400, statusMessage: 'Choose a branch' })
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw createError({ statusCode: 400, statusMessage: 'Month must be YYYY-MM' })
  }
  assertBudgetScopeTarget(scope, 'branch', branchId, [])
  const weekCount = cashWorksheetWeekCount(month)
  const sundays = sundayDatesInMonth(month)
  const [certsRes, weeklyRes, inflowRes, summaryResult] = await Promise.all([
    adminFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/finance_weekly_cash_certificates',
      {
        query: {
          filter: {
            _and: [{ branch: { _eq: branchId } }, { period_month: { _eq: month } }],
          },
          sort: 'week_no',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    listItems<Record<string, unknown>>(event, scope, 'finance_weekly_remittances', {
      filter: {
        _and: [
          { branch: { _eq: branchId } },
          { period_month: { _gte: `${month}-01`, _lte: `${month}-31` } },
        ],
      },
      fields: [
        'id',
        'week_no',
        'week_date',
        'bank_amount',
        'cash_amount',
        'tithes_offerings',
        'no_entry',
        'payments',
        'notes',
        'status',
        'approval_status',
        'late_approval_required',
        'late_reason',
      ],
      limit: -1,
      sort: 'week_no',
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    adminFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/finance_inflows',
      {
        query: {
          filter: {
            _and: [
              { scope_type: { _eq: 'branch' } },
              { scope_id: { _eq: branchId } },
              { period_month: { _gte: `${month}-01`, _lte: `${month}-31` } },
            ],
          },
          fields: 'id,week_no,account,bank_amount,cash_amount,note',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    loadMonthlySummaries(event, scope, {
      months: [month],
      scopeType: 'branch',
      branchId,
    }).catch(() => null),
  ])
  const certificates = certsRes.data.map<
    Record<string, unknown> & {
      id: string
      week_no: number
      denomination_total: number
      other_contributions_total: number
      other_inflows: Array<Record<string, unknown>>
      computed_total_cash: number
    }
  >((row) => {
    const counts = asRecord(row.denomination_counts)
    const others = asRecord(row.other_contributions)
    const denominationTotal = sumNumbers(
      CASH_CERT_DENOMINATIONS.map(
        (deno) => (Number(counts[String(deno)] ?? 0) || 0) * deno,
      ),
    )
    const otherTotal = sumNumbers(CASH_CERT_OTHER_CATEGORIES.map((key) => others[key]))
    const rawOtherInflows = Array.isArray(row.other_inflows) ? row.other_inflows : []
    const otherInflows = rawOtherInflows
      .filter((value): value is Record<string, unknown> =>
        Boolean(value && typeof value === 'object'),
      )
      .map((value) => ({
        account: String(value.account ?? ''),
        bank_amount: Number(value.bank_amount ?? 0),
        cash_amount: Number(value.cash_amount ?? 0),
        note: value.note ?? null,
      }))
    return {
      ...row,
      id: String(row.id),
      week_no: Number(row.week_no ?? 0),
      denomination_counts: counts,
      other_contributions: others,
      other_inflows: otherInflows,
      bank_amount: Number(row.bank_amount ?? 0),
      no_entry: row.no_entry === true,
      notes: row.notes ?? null,
      denomination_total: denominationTotal,
      other_contributions_total: otherTotal,
      computed_total_cash: sumNumbers([row.cash_before_bank, row.bank_balance]),
    }
  })
  const summary = (summaryResult?.summaries ?? []).find(
    (row) => row.scope_type === 'branch' && row.scope_id === branchId,
  )
  const inflowByWeek = new Map<number, number>()
  for (const inflow of inflowRes.data ?? []) {
    const weekNo = Number(inflow.week_no ?? 0)
    if (!weekNo) continue
    const amount =
      (Number(inflow.bank_amount ?? 0) || 0) + (Number(inflow.cash_amount ?? 0) || 0)
    inflowByWeek.set(weekNo, (inflowByWeek.get(weekNo) ?? 0) + amount)
  }
  const weeks = Array.from({ length: weekCount }, (_, index) => {
    const weekNo = index + 1
    const row = weeklyRes.data.find((entry) => Number(entry.week_no) === weekNo)
    const cert = certificates.find((entry) => Number(entry.week_no) === weekNo)
    const bank = Number(row?.bank_amount ?? row?.tithes_offerings ?? 0)
    const cash = Number(row?.cash_amount ?? 0)
    const certBank = Number(cert?.bank_amount ?? 0)
    const certCash = Number(cert?.denomination_total ?? 0)
    const fallbackCollected = Math.round((certBank + certCash) * 100) / 100
    const collected = row ? Math.round((bank + cash) * 100) / 100 : fallbackCollected
    const bankOut = row ? bank : certBank
    const cashOut = row ? cash : certCash
    const payments = Array.isArray(row?.payments)
      ? (row.payments as Array<Record<string, unknown>>)
      : []
    const worksheetOtherInflows = Number(
      Array.isArray(cert?.other_inflows)
        ? (cert.other_inflows as Array<Record<string, unknown>>).reduce(
            (total, entry) =>
              total + Number(entry.bank_amount ?? 0) + Number(entry.cash_amount ?? 0),
            0,
          )
        : 0,
    )
    const linkedInflowTotal = inflowByWeek.get(weekNo) ?? 0
    return {
      week_no: weekNo,
      week_date:
        (row?.week_date ? String(row.week_date).slice(0, 10) : null) ||
        (cert?.service_date ? String(cert.service_date).slice(0, 10) : null) ||
        sundays[index] ||
        weekSundayForMonth(month, weekNo),
      collected,
      bank: bankOut,
      cash: cashOut,
      other_contributions_total: Number(cert?.other_contributions_total ?? 0),
      other_inflows_total: linkedInflowTotal || worksheetOtherInflows,
      source: row ? 'weekly' : cert ? 'worksheet' : 'missing',
      no_entry: row?.no_entry === true || cert?.no_entry === true,
      notes: row?.notes ?? cert?.notes ?? null,
      status: row ? String(row.status ?? 'draft') : cert ? 'worksheet' : 'missing',
      approval_status: row
        ? String(row.approval_status ?? 'not_required')
        : 'not_required',
      late_approval_required: row?.late_approval_required === true,
      late_reason: row?.late_reason ?? null,
      payments,
      certificate_id: cert ? String(cert.id) : null,
      weekly_id: row ? String(row.id) : null,
    }
  })
  const totalCollected = sumNumbers(weeks.map((week) => week.collected))
  const rules = summary
    ? {
        mf_low: Number(summary.mf_low ?? 0),
        mf_high: Number(summary.mf_high ?? 0),
        intervention: Number(summary.intervention_due ?? 0),
        area_projects: Number(summary.area_retained ?? 0),
        savings: Number(summary.savings_retained ?? 0),
        faith_city: Number(summary.faith_city ?? 0),
        total_remittance: Number(summary.total_due ?? 0),
      }
    : null
  return {
    data: {
      branch: branchId,
      period_month: month,
      week_count: weekCount,
      sundays,
      certificates,
      weeks,
      total_collected: totalCollected,
      distribution: rules,
      formula_version: summary?.formula_version ?? null,
      denominations: CASH_CERT_DENOMINATIONS,
      other_categories: CASH_CERT_OTHER_CATEGORIES,
    },
  }
})
