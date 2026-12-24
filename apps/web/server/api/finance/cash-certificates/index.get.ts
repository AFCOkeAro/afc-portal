import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { loadMonthlySummaries } from '../../../utils/finance-summary'
import {
  CASH_CERT_DENOMINATIONS,
  CASH_CERT_OTHER_CATEGORIES,
  adminFetch,
  asRecord,
  sumNumbers,
} from '../../../utils/finance-templates'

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
  const [certsRes, weeklyRes, summaryResult] = await Promise.all([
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
        'week_no',
        'week_date',
        'bank_amount',
        'cash_amount',
        'tithes_offerings',
        'no_entry',
        'payments',
        'status',
      ],
      limit: -1,
      sort: 'week_no',
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    loadMonthlySummaries(event, scope, {
      months: [month],
      scopeType: 'branch',
      branchId,
    }).catch(() => null),
  ])
  const certificates = certsRes.data.map<
    Record<string, unknown> & { id: string; week_no: number }
  >((row) => {
    const counts = asRecord(row.denomination_counts)
    const others = asRecord(row.other_contributions)
    const denominationTotal = sumNumbers(
      CASH_CERT_DENOMINATIONS.map(
        (deno) => (Number(counts[String(deno)] ?? 0) || 0) * deno,
      ),
    )
    const otherTotal = sumNumbers(CASH_CERT_OTHER_CATEGORIES.map((key) => others[key]))
    return {
      ...row,
      id: String(row.id),
      week_no: Number(row.week_no ?? 0),
      denomination_counts: counts,
      other_contributions: others,
      denomination_total: denominationTotal,
      other_contributions_total: otherTotal,
      computed_total_cash: sumNumbers([row.cash_before_bank, row.bank_balance]),
    }
  })
  const summary = (summaryResult?.summaries ?? []).find(
    (row) => row.scope_type === 'branch' && row.scope_id === branchId,
  )
  const weeks = Array.from({ length: 5 }, (_, index) => {
    const weekNo = index + 1
    const row = weeklyRes.data.find((entry) => Number(entry.week_no) === weekNo)
    const cert = certificates.find((entry) => Number(entry.week_no) === weekNo)
    const bank = Number(row?.bank_amount ?? row?.tithes_offerings ?? 0)
    const cash = Number(row?.cash_amount ?? 0)
    const payments = Array.isArray(row?.payments)
      ? (row.payments as Array<Record<string, unknown>>)
      : []
    return {
      week_no: weekNo,
      week_date: row?.week_date ? String(row.week_date).slice(0, 10) : null,
      collected: Math.round((bank + cash) * 100) / 100,
      bank,
      cash,
      no_entry: row?.no_entry === true,
      status: row ? String(row.status ?? 'draft') : 'missing',
      payments,
      certificate_id: cert ? String(cert.id) : null,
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
