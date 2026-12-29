import { ATTENDANCE_SPECIAL_PROGRAMS, attendanceSpecialProgramLabel } from '@afc/shared'
import {
  getPortalScope,
  listItems,
  requireCan,
  requireZoneInScope,
  scopeFilter,
  scopeZoneIds,
} from '../../utils/portal'

interface BranchRow {
  id: string
  name: string
  zone?: string | null
  status?: string | null
}
interface SheetRow {
  id: string
  branch: string | null
  kind: string
  service_date: string
  special_program: string | null
  approval_status: string | null
}

function monthRange(month: string): {
  from: string
  to: string
  year: number
  monthNumber: number
} {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'month must be YYYY-MM',
      data: { code: 'validation_error' },
    })
  }
  const [year, monthNumber] = month.split('-').map(Number) as [number, number]
  if (monthNumber < 1 || monthNumber > 12) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid month' })
  }
  const last = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, '0')}`,
    year,
    monthNumber,
  }
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Five Sunday-anchored weeks inside the month (weeks start Monday). */
function weeksInMonth(year: number, monthNumber: number) {
  const first = new Date(Date.UTC(year, monthNumber - 1, 1))
  const firstSundayOffset = (7 - first.getUTCDay()) % 7
  const firstSunday = new Date(first.getTime() + firstSundayOffset * 86_400_000)
  const weeks: Array<{
    index: number
    label: string
    week_start: string
    week_end: string
    sunday: string
    wednesday: string
  }> = []
  for (let index = 0; index < 6; index += 1) {
    const sunday = new Date(firstSunday.getTime() + index * 7 * 86_400_000)
    if (sunday.getUTCMonth() !== monthNumber - 1) break
    const monday = new Date(sunday.getTime() - 6 * 86_400_000)
    const wednesday = new Date(monday.getTime() + 2 * 86_400_000)
    weeks.push({
      index: index + 1,
      label: `Week ${index + 1}`,
      week_start: iso(monday),
      week_end: iso(sunday),
      sunday: iso(sunday),
      wednesday: iso(wednesday),
    })
  }
  return weeks
}

function rate(submitted: number, expected: number): number {
  if (expected <= 0) return 0
  return Math.round((submitted / expected) * 1000) / 10
}

/**
 * GET /api/attendance/tracking?month=YYYY-MM&branch=&zone=&area= —
 * submission-rate dashboard by week for Sunday worship, Bible Study and
 * special programmes (Retreats / Rally), grouped by week within a month.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sheets', 'read')
  const query = getQuery(event)
  const monthRaw =
    typeof query.month === 'string' && query.month
      ? query.month
      : new Date().toISOString().slice(0, 7)
  const range = monthRange(monthRaw)
  const branchFilter =
    typeof query.branch === 'string' && query.branch ? query.branch : null
  const zoneFilter = typeof query.zone === 'string' && query.zone ? query.zone : null
  const areaFilter = typeof query.area === 'string' && query.area ? query.area : null
  if (branchFilter && !scope.isArea && !scope.branchIds.includes(branchFilter)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
    })
  }
  requireZoneInScope(scope, zoneFilter, await scopeZoneIds(event, scope))

  const branchesRes = await listItems<BranchRow>(event, scope, 'branches', {
    fields: ['id', 'name', 'zone', 'status'],
    sort: 'name',
    limit: -1,
  }).catch(() => ({ data: [] as BranchRow[] }))
  let branches = branchesRes.data.filter(
    (row) => !row.status || String(row.status) === 'active',
  )
  if (branchFilter) branches = branches.filter((row) => String(row.id) === branchFilter)
  if (!scope.isArea) {
    branches = branches.filter((row) => scope.branchIds.includes(String(row.id)))
  }
  if (zoneFilter)
    branches = branches.filter((row) => String(row.zone ?? '') === zoneFilter)
  if (areaFilter) {
    const zones = await listItems<{ id: string }>(event, scope, 'zones', {
      filter: { area: { _eq: areaFilter } },
      fields: ['id'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<{ id: string }> }))
    const ids = new Set(zones.data.map((row) => String(row.id)))
    branches = branches.filter((row) => ids.has(String(row.zone ?? '')))
  }

  const weeks = weeksInMonth(range.year, range.monthNumber)
  const branchIds = branches.map((row) => String(row.id))
  const monthEnd = weeks.length > 0 ? weeks[weeks.length - 1]!.week_end : range.to
  const sheetsRes =
    branchIds.length > 0
      ? await listItems<SheetRow>(event, scope, 'attendance_sheets', {
          filter: {
            _and: [
              { service_date: { _gte: weeks[0]?.week_start ?? range.from } },
              { service_date: { _lte: monthEnd } },
              { branch: { _in: branchIds } },
              scopeFilter(scope),
            ],
          },
          fields: [
            'id',
            'branch',
            'kind',
            'service_date',
            'special_program',
            'approval_status',
          ],
          limit: -1,
        }).catch(() => ({ data: [] as SheetRow[] }))
      : { data: [] as SheetRow[] }

  const board = weeks.map((week) => {
    const inWeek = sheetsRes.data.filter(
      (row) =>
        String(row.service_date).slice(0, 10) >= week.week_start &&
        String(row.service_date).slice(0, 10) <= week.week_end,
    )
    const sundayBranches = new Set(
      inWeek.filter((row) => row.kind === 'sunday').map((row) => String(row.branch)),
    )
    const bibleBranches = new Set(
      inWeek.filter((row) => row.kind === 'bible_study').map((row) => String(row.branch)),
    )
    const specialRows = inWeek.filter((row) => row.kind === 'special')
    const specialBranches = new Set(specialRows.map((row) => String(row.branch)))
    return {
      ...week,
      sunday: {
        submitted: sundayBranches.size,
        expected: branches.length,
        rate: rate(sundayBranches.size, branches.length),
        missing: branches
          .filter((branch) => !sundayBranches.has(String(branch.id)))
          .map((branch) => branch.name),
      },
      bible_study: {
        submitted: bibleBranches.size,
        expected: branches.length,
        rate: rate(bibleBranches.size, branches.length),
        missing: branches
          .filter((branch) => !bibleBranches.has(String(branch.id)))
          .map((branch) => branch.name),
      },
      special_programs: {
        submitted: specialBranches.size,
        expected: branches.length,
        rate: rate(specialBranches.size, branches.length),
        count: specialRows.length,
        programs: specialRows.map((row) => ({
          id: row.id,
          branch: row.branch,
          branch_name:
            branches.find((b) => String(b.id) === String(row.branch))?.name ?? '—',
          service_date: row.service_date,
          special_program: row.special_program,
        })),
      },
    }
  })

  const totals = {
    branches: branches.length,
    weeks: weeks.length,
    sunday: {
      submitted: board.reduce((sum, week) => sum + week.sunday.submitted, 0),
      expected: board.reduce((sum, week) => sum + week.sunday.expected, 0),
      rate: rate(
        board.reduce((sum, week) => sum + week.sunday.submitted, 0),
        board.reduce((sum, week) => sum + week.sunday.expected, 0),
      ),
    },
    bible_study: {
      submitted: board.reduce((sum, week) => sum + week.bible_study.submitted, 0),
      expected: board.reduce((sum, week) => sum + week.bible_study.expected, 0),
      rate: rate(
        board.reduce((sum, week) => sum + week.bible_study.submitted, 0),
        board.reduce((sum, week) => sum + week.bible_study.expected, 0),
      ),
    },
    special_programs: {
      submitted: board.reduce((sum, week) => sum + week.special_programs.count, 0),
      expected: board.reduce((sum, week) => sum + week.special_programs.expected, 0),
      rate: rate(
        board.reduce((sum, week) => sum + week.special_programs.submitted, 0),
        board.reduce((sum, week) => sum + week.special_programs.expected, 0),
      ),
    },
  }

  const monthSpecialSheets = sheetsRes.data.filter((row) => {
    const date = String(row.service_date).slice(0, 10)
    return row.kind === 'special' && date >= range.from && date <= range.to
  })
  const specialSheetIds = monthSpecialSheets.map((row) => String(row.id))
  const specialSessionTotals = new Map<string, number>()
  if (specialSheetIds.length > 0) {
    const sessions = await listItems<{
      sheet_id?: string | null
      headcount_total?: number | null
    }>(event, scope, 'attendance_sessions', {
      filter: { sheet_id: { _in: specialSheetIds } },
      fields: ['sheet_id', 'headcount_total'],
      limit: -1,
    }).catch(() => ({
      data: [] as Array<{ sheet_id?: string | null; headcount_total?: number | null }>,
    }))
    for (const session of sessions.data) {
      if (!session.sheet_id) continue
      const key = String(session.sheet_id)
      specialSessionTotals.set(
        key,
        (specialSessionTotals.get(key) ?? 0) + Number(session.headcount_total ?? 0),
      )
    }
  }
  const specialStats = new Map<
    string,
    { submissions: number; branches: Set<string>; attendance: number }
  >()
  for (const row of monthSpecialSheets) {
    const programme = String(row.special_program ?? 'other')
    const current = specialStats.get(programme) ?? {
      submissions: 0,
      branches: new Set<string>(),
      attendance: 0,
    }
    current.submissions += 1
    if (row.branch) current.branches.add(String(row.branch))
    current.attendance += specialSessionTotals.get(String(row.id)) ?? 0
    specialStats.set(programme, current)
  }
  const specialTracking = ATTENDANCE_SPECIAL_PROGRAMS.map((programme) => {
    const stats = specialStats.get(programme) ?? {
      submissions: 0,
      branches: new Set<string>(),
      attendance: 0,
    }
    return {
      programme,
      label: attendanceSpecialProgramLabel(programme),
      submissions: stats.submissions,
      branches_with_data: stats.branches.size,
      branches_missing: Math.max(0, branches.length - stats.branches.size),
      missing_branches: branches
        .filter((branch) => !stats.branches.has(String(branch.id)))
        .map((branch) => branch.name),
      attendance_total: stats.attendance,
    }
  }).sort(
    (a, b) =>
      b.submissions - a.submissions ||
      b.attendance_total - a.attendance_total ||
      a.label.localeCompare(b.label),
  )

  return {
    data: {
      month: monthRaw,
      weeks: board,
      totals,
      special_tracking: specialTracking,
      branches: branches.map((row) => ({ id: String(row.id), name: row.name })),
    },
  }
})
