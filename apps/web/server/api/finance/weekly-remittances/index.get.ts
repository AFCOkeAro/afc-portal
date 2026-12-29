import {
  branchNames,
  getPortalScope,
  listItems,
  requireCan,
  resolveZoneAreaBranchIds,
} from '../../../utils/portal'
import {
  financeAmountsVisible,
  getCurrentWecaFormula,
  mergeFinanceFilters,
  parseFiscalYear,
  resolveFinanceBranchFilter,
  summariseWeeklyMonths,
} from '../../../utils/finance-real'
import {
  dateKey,
  dueSundayDatesInMonth,
  monthKey,
  weekSundayForMonth,
} from '../../../utils/finance-summary'

const FIELDS = [
  'id',
  'branch',
  'period_month',
  'week_no',
  'week_date',
  'bank_amount',
  'cash_amount',
  'tithes_offerings',
  'no_entry',
  'late_approval_required',
  'approval_status',
  'late_reason',
  'approved_by',
  'approved_at',
  'payments',
  'notes',
  'status',
  'created_by',
  'created_at',
  'updated_at',
]

/**
 * GET /api/finance/weekly-remittances — weekly branch remittance schedule
 * plus per-month WECA 2026 summary and the zonal/area submission chart.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const year = parseFiscalYear(query.year)
  const month =
    typeof query.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)
      ? query.month
      : undefined
  const status =
    typeof query.status === 'string' && query.status !== 'all' ? query.status : undefined
  const branchFilter = await resolveFinanceBranchFilter(event, scope, query)
  const periodFilter = month
    ? { period_month: { _eq: `${month}-01` } }
    : {
        period_month: {
          _gte: `${year}-01-01`,
          _lte: `${year}-12-31`,
        },
      }
  const formula = await getCurrentWecaFormula(event, scope)
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    {
      filter: mergeFinanceFilters(branchFilter, periodFilter),
      fields: FIELDS,
      sort: '-period_month,week_no',
      limit: -1,
    },
  )
  const names = await branchNames(event, scope)
  const branchIds = [
    ...new Set(result.data.map((row) => String(row.branch)).filter(Boolean)),
  ]
  const inflowRows = branchIds.length
    ? await listItems<Record<string, unknown>>(event, scope, 'finance_inflows', {
        filter: {
          _and: [
            { scope_type: { _eq: 'branch' } },
            { scope_id: { _in: branchIds } },
            month
              ? { period_month: { _eq: `${month}-01` } }
              : {
                  period_month: {
                    _gte: `${year}-01-01`,
                    _lte: `${year}-12-31`,
                  },
                },
          ],
        },
        fields: [
          'id',
          'scope_id',
          'period_month',
          'week_no',
          'account',
          'bank_amount',
          'cash_amount',
          'note',
        ],
        limit: -1,
      })
    : { data: [] as Array<Record<string, unknown>> }
  const inflowsByKey = new Map<string, Array<Record<string, unknown>>>()
  for (const inflow of inflowRows.data) {
    const key = `${inflow.scope_id}|${monthKey(inflow.period_month)}|${Number(inflow.week_no)}`
    const list = inflowsByKey.get(key) ?? []
    list.push({
      id: String(inflow.id),
      account: String(inflow.account),
      bank_amount: inflow.bank_amount,
      cash_amount: inflow.cash_amount,
      note: inflow.note ?? null,
    })
    inflowsByKey.set(key, list)
  }
  const allRows: Array<Record<string, unknown>> = result.data.map((row) => ({
    ...row,
    id: String(row.id),
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
    inflows:
      inflowsByKey.get(
        `${row.branch}|${monthKey(row.period_month)}|${Number(row.week_no)}`,
      ) ?? [],
  }))
  const summary = summariseWeeklyMonths(allRows, formula)

  // Submission chart: every visible branch against each week of the month.
  const chartPeriod =
    month ??
    (allRows[0]
      ? monthKey(allRows[0].period_month)
      : `${year}-${String(new Date().getMonth() + 1).padStart(2, '0')}`)
  const sundays = dueSundayDatesInMonth(chartPeriod)
  const expectedWeeks = sundays.length
  const allBranches = await listItems<{
    id: string
    name: string
    zone: string | null
    area: string | null
  }>(event, scope, 'branches', {
    fields: ['id', 'name', 'zone', 'area'],
    sort: 'name',
    limit: -1,
  })
  const zoneNames = new Map(
    (
      await listItems<{ id: string; name: string }>(event, scope, 'zones', {
        fields: ['id', 'name'],
        limit: -1,
      }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
    ).data.map((row) => [row.id, row.name]),
  )
  const requestedBranch =
    typeof query.branch === 'string' && query.branch !== 'all' && query.branch !== ''
      ? query.branch
      : undefined
  const pickIds = await resolveZoneAreaBranchIds(
    event,
    scope,
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined,
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined,
  )
  const chartBranchRows = allRows.filter(
    (row) => monthKey(row.period_month) === chartPeriod,
  )
  const chartBranches = allBranches.data
    .filter((branch) => scope.isArea || scope.branchIds.includes(branch.id))
    .filter((branch) => !pickIds || pickIds.includes(branch.id))
    .filter((branch) => !requestedBranch || branch.id === requestedBranch)
  const submissionBranches = chartBranches.map((branch) => {
    const branchWeeks = chartBranchRows.filter((row) => String(row.branch) === branch.id)
    const weeks = []
    for (let weekNo = 1; weekNo <= expectedWeeks; weekNo += 1) {
      const row = branchWeeks.find((entry) => Number(entry.week_no) === weekNo)
      const approval = row
        ? String(row.approval_status ?? 'not_required')
        : 'not_required'
      const rawStatus = row ? String(row.status ?? 'draft') : 'missing'
      const state = !row
        ? 'missing'
        : approval === 'pending'
          ? 'pending_approval'
          : approval === 'rejected'
            ? 'rejected'
            : row.no_entry === true
              ? 'no_entry'
              : rawStatus
      weeks.push({
        week_no: weekNo,
        week_date:
          dateKey(row?.week_date) ||
          sundays[weekNo - 1] ||
          weekSundayForMonth(chartPeriod, weekNo),
        state,
        status: rawStatus,
        approval_status: approval,
        no_entry: row?.no_entry === true,
        row_id: row ? String(row.id) : null,
      })
    }
    return {
      branch: branch.id,
      branch_name: branch.name,
      zone: branch.zone,
      zone_name: branch.zone ? (zoneNames.get(branch.zone) ?? null) : null,
      weeks,
      pending_weeks: weeks.filter((week) =>
        ['missing', 'draft', 'submitted', 'pending_approval', 'rejected'].includes(
          week.state,
        ),
      ).length,
    }
  })
  const submissionChart = {
    period_month: chartPeriod,
    weeks: Array.from({ length: expectedWeeks }, (_, index) => ({
      week_no: index + 1,
      week_date: sundays[index] ?? weekSundayForMonth(chartPeriod, index + 1),
    })),
    branches: submissionBranches,
    pending_branches: submissionBranches.filter((row) => row.pending_weeks > 0).length,
  }

  const filteredRows = status
    ? allRows.filter((row) => String(row.status) === status)
    : allRows
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const start = (page - 1) * limit
  const amountsVisible = financeAmountsVisible(scope)
  const rows = filteredRows.slice(start, start + limit).map((row) =>
    amountsVisible
      ? row
      : {
          ...row,
          bank_amount: null,
          cash_amount: null,
          tithes_offerings: null,
          payments: [],
          inflows: [],
        },
  )
  return {
    data: rows,
    meta: {
      total: filteredRows.length,
      page,
      limit,
      amounts_visible: amountsVisible,
      formula: {
        version: formula.version,
        effective_from: formula.effective_from,
        rules: formula.rules,
        notes: formula.notes,
      },
      summary: amountsVisible ? summary : [],
      submission_chart: amountsVisible ? submissionChart : null,
    },
  }
})
