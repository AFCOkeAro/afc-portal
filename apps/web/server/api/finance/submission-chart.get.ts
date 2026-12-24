import {
  getPortalScope,
  listItems,
  requireCan,
  resolveZoneAreaBranchIds,
} from '../../utils/portal'
import { parseFiscalYear } from '../../utils/finance-real'
import {
  dateKey,
  monthKey,
  sundayDatesInMonth,
  todayDateKey,
  weekSundayForMonth,
} from '../../utils/finance-summary'

/** GET /api/finance/submission-chart?year= — branch by month with 5 week boxes. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const year = parseFiscalYear(query.year)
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
  const branchesRes = await listItems<{
    id: string
    name: string
    zone: string | null
    area: string | null
  }>(event, scope, 'branches', {
    fields: ['id', 'name', 'zone', 'area'],
    sort: 'name',
    limit: -1,
  })
  const zonesRes = await listItems<{ id: string; name: string }>(event, scope, 'zones', {
    fields: ['id', 'name'],
    limit: -1,
  }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const zoneNames = new Map(zonesRes.data.map((row) => [row.id, row.name]))
  const branches = branchesRes.data
    .filter((branch) => scope.isArea || scope.branchIds.includes(branch.id))
    .filter((branch) => !pickIds || pickIds.includes(branch.id))
    .filter((branch) => !requestedBranch || branch.id === requestedBranch)

  const weeklyRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    {
      filter: {
        _and: [
          {
            period_month: {
              _gte: `${year}-01-01`,
              _lte: `${year}-12-31`,
            },
          },
          ...(branches.length
            ? [{ branch: { _in: branches.map((branch) => branch.id) } }]
            : []),
        ],
      },
      fields: [
        'id',
        'branch',
        'period_month',
        'week_no',
        'week_date',
        'status',
        'approval_status',
        'no_entry',
      ],
      limit: -1,
    },
  )
  const byBranchMonthWeek = new Map<string, Record<string, unknown>>()
  for (const row of weeklyRes.data ?? []) {
    byBranchMonthWeek.set(
      `${String(row.branch)}|${monthKey(row.period_month)}|${Number(row.week_no)}`,
      row,
    )
  }
  const today = todayDateKey()
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, '0')}`
    const sundays = sundayDatesInMonth(month)
    return {
      month,
      label: new Date(Date.UTC(year, index, 1)).toLocaleString('en-US', {
        month: 'short',
        timeZone: 'UTC',
      }),
      full_label: new Date(Date.UTC(year, index, 1)).toLocaleString('en-US', {
        month: 'long',
        timeZone: 'UTC',
      }),
      sundays,
    }
  })
  const data = branches.map((branch) => ({
    branch: branch.id,
    branch_name: branch.name,
    zone: branch.zone,
    zone_name: branch.zone ? (zoneNames.get(branch.zone) ?? null) : null,
    months: months.map((month) => ({
      month: month.month,
      label: month.label,
      weeks: Array.from({ length: 5 }, (_, index) => {
        const weekNo = index + 1
        const row = byBranchMonthWeek.get(`${branch.id}|${month.month}|${weekNo}`)
        const date =
          dateKey(row?.week_date) ||
          month.sundays[index] ||
          weekSundayForMonth(month.month, weekNo)
        const isPastMonth = month.month < today.slice(0, 7)
        const isFutureDate = date > today
        const isWeekOutsideMonth = index >= month.sundays.length
        let state = 'missing'
        if (row) {
          const approval = String(row.approval_status ?? 'not_required')
          if (approval === 'pending') state = 'pending_approval'
          else if (approval === 'rejected') state = 'rejected'
          else if (row.no_entry === true) state = 'no_entry'
          else if (String(row.status) === 'confirmed') state = 'confirmed'
          else if (String(row.status) === 'submitted') state = 'submitted'
          else state = 'draft'
        } else if (isFutureDate && !isPastMonth) {
          state = 'upcoming'
        } else if (isWeekOutsideMonth) {
          state = 'not_due'
        }
        return {
          week_no: weekNo,
          week_date: date,
          state,
          row_id: row?.id ? String(row.id) : null,
        }
      }),
    })),
  }))
  data.sort(
    (a, b) =>
      String(a.zone_name ?? 'zz').localeCompare(String(b.zone_name ?? 'zz')) ||
      a.branch_name.localeCompare(b.branch_name),
  )
  return {
    data: { year, months, branches: data },
    meta: { total_branches: data.length },
  }
})
