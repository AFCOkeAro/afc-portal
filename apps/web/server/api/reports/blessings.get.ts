import { attendanceSpecialProgramLabel } from '@afc/shared'
import {
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  requireZoneInScope,
  scopeFilter,
  scopeZoneIds,
} from '../../utils/portal'

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}
function asNumber(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * GET /api/reports/blessings — blessing report for services and special
 * programmes, with dates, branch/zone and previous-edit support.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sheets', 'read')
  const query = getQuery(event)
  const dateFrom =
    typeof query.date_from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date_from)
      ? query.date_from
      : '2024-01-01'
  const dateTo =
    typeof query.date_to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date_to)
      ? query.date_to
      : todayIso()
  const branch = typeof query.branch === 'string' && query.branch ? query.branch : null
  const zone = typeof query.zone === 'string' && query.zone ? query.zone : null
  const kind = typeof query.kind === 'string' && query.kind ? query.kind : 'all'
  const program =
    typeof query.program === 'string' && query.program ? query.program : 'all'
  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
    })
  }
  requireZoneInScope(scope, zone, await scopeZoneIds(event, scope))
  const sheets = await listItems<Record<string, unknown>>(
    event,
    scope,
    'attendance_sheets',
    {
      filter: mergeFilters(
        { service_date: { _gte: dateFrom, _lte: dateTo } },
        kind !== 'all' ? { kind: { _eq: kind } } : undefined,
        program !== 'all' ? { special_program: { _eq: program } } : undefined,
        branch ? { branch: { _eq: branch } } : undefined,
        zone ? { zone: { _eq: zone } } : undefined,
        scopeFilter(scope),
      ),
      fields: [
        'id',
        'branch',
        'zone',
        'kind',
        'service_date',
        'special_program',
        'special_note',
        'salvation',
        'sanctification',
        'baptism_holy_ghost',
        'healing',
        'reanointing',
        'other_count',
        'approval_status',
        'blessings_updated_at',
        'updated_at',
      ],
      sort: '-service_date,-updated_at',
      limit: -1,
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  const zoneNames = await listItems<{ id: string; name: string }>(event, scope, 'zones', {
    fields: ['id', 'name'],
    limit: -1,
  })
    .then((res) => new Map(res.data.map((row) => [String(row.id), row.name])))
    .catch(() => new Map<string, string>())
  const rows = sheets.data
    .map((row) => {
      const breakdown = {
        salvation: asNumber(row.salvation),
        sanctification: asNumber(row.sanctification),
        baptism_holy_ghost: asNumber(row.baptism_holy_ghost),
        healing: asNumber(row.healing),
        reanointing: asNumber(row.reanointing),
        other_count: asNumber(row.other_count),
      }
      const total = Object.values(breakdown).reduce((sum, value) => sum + value, 0)
      const programme = row.special_program ? String(row.special_program) : ''
      return {
        id: String(row.id),
        branch: row.branch ? String(row.branch) : null,
        branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
        zone: row.zone ? String(row.zone) : null,
        zone_name: row.zone ? (zoneNames.get(String(row.zone)) ?? null) : null,
        kind: String(row.kind ?? ''),
        service_date: String(row.service_date ?? '').slice(0, 10),
        special_program: programme || null,
        programme_label: programme ? attendanceSpecialProgramLabel(programme) : '',
        title: row.special_note ? String(row.special_note) : null,
        approval_status: String(row.approval_status ?? 'approved'),
        blessings_updated_at: row.blessings_updated_at
          ? String(row.blessings_updated_at)
          : null,
        breakdown,
        total,
      }
    })
    .sort((a, b) =>
      a.service_date === b.service_date
        ? (a.branch_name ?? '').localeCompare(b.branch_name ?? '')
        : b.service_date.localeCompare(a.service_date),
    )
  const totals = rows.reduce(
    (acc, row) => ({
      total: acc.total + row.total,
      salvation: acc.salvation + row.breakdown.salvation,
      sanctification: acc.sanctification + row.breakdown.sanctification,
      baptism_holy_ghost: acc.baptism_holy_ghost + row.breakdown.baptism_holy_ghost,
      healing: acc.healing + row.breakdown.healing,
      reanointing: acc.reanointing + row.breakdown.reanointing,
      other_count: acc.other_count + row.breakdown.other_count,
    }),
    {
      total: 0,
      salvation: 0,
      sanctification: 0,
      baptism_holy_ghost: 0,
      healing: 0,
      reanointing: 0,
      other_count: 0,
    },
  )
  return {
    data: {
      rows,
      meta: { total: rows.length, totals },
      filters: { date_from: dateFrom, date_to: dateTo, branch, zone, kind, program },
    },
  }
})
