import type { H3Event } from 'h3'
import { attendanceSpecialProgramLabel, ATTENDANCE_SPECIAL_PROGRAMS } from '@afc/shared'
import {
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  requireZoneInScope,
  resolveZoneAreaBranchIds,
  scopeFilter,
  scopeZoneIds,
  type PortalScope,
} from './portal'

/**
 * Phase 1 programme report (batch 62): named special programmes and
 * Retreat/Rally sheets from attendance_sheets, with attendance totals,
 * male/female/children split, newcomers and blessings.
 */
export interface ProgrammeReportRow {
  id: string
  service_date: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  programme: string
  programme_label: string
  title: string | null
  source: string | null
  services_count: number
  total_attendance: number
  male: number
  female: number
  children: number
  newcomers: number
  blessings_total: number
  updated_at: string | null
}

export interface ProgrammeReport {
  filters: {
    date_from: string
    date_to: string
    branch: string | null
    zone: string | null
    area: string | null
    program: string
  }
  rows: ProgrammeReportRow[]
  meta: {
    total: number
    page: number
    limit: number
    totals: {
      programmes: number
      total_attendance: number
      male: number
      female: number
      children: number
      newcomers: number
      blessings_total: number
    }
    by_programme: Array<{
      programme: string
      label: string
      count: number
      total_attendance: number
    }>
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const PROGRAMME_KEYS = new Set<string>(ATTENDANCE_SPECIAL_PROGRAMS)

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function validateDate(value: string, field: string): string {
  if (!ISO_DATE.test(value) || Number.isNaN(new Date(`${value}T12:00:00`).getTime())) {
    throw createError({
      statusCode: 400,
      statusMessage: `${field} must be a valid YYYY-MM-DD date`,
      data: { code: 'validation_error', fields: { [field]: 'Invalid date' } },
    })
  }
  return value
}

function asNumber(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

export async function buildProgrammeReport(
  event: H3Event,
  rawQuery: Record<string, unknown> = {},
  options: { all?: boolean; scope?: PortalScope } = {},
): Promise<ProgrammeReport> {
  const scope = options.scope ?? (await getPortalScope(event))
  requireCan(scope, 'attendance_sheets', 'read')

  const dateFrom = validateDate(
    readString(rawQuery.date_from) ?? '2024-01-01',
    'date_from',
  )
  const dateTo = validateDate(readString(rawQuery.date_to) ?? todayIso(), 'date_to')
  if (dateFrom > dateTo) {
    throw createError({
      statusCode: 400,
      statusMessage: 'date_from must be on or before date_to',
      data: { code: 'validation_error', fields: { date_from: 'After date_to' } },
    })
  }
  const programRaw = readString(rawQuery.program) ?? 'all'
  if (programRaw !== 'all' && !PROGRAMME_KEYS.has(programRaw)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unknown special programme type',
      data: {
        code: 'validation_error',
        fields: { program: 'Choose a known programme type or all' },
      },
    })
  }
  const branch = readString(rawQuery.branch)
  const zone = readString(rawQuery.zone)
  const area = readString(rawQuery.area)

  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  requireZoneInScope(scope, zone, await scopeZoneIds(event, scope))
  if (area && !scope.isArea && area !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }

  let branchIds: string[] | undefined
  if (branch) branchIds = [branch]
  if (zone || area) {
    const picked =
      (await resolveZoneAreaBranchIds(
        event,
        scope,
        zone ?? undefined,
        area ?? undefined,
      )) ?? []
    branchIds = branchIds ? branchIds.filter((id) => picked.includes(id)) : picked
  }

  const page = Math.max(1, Number(rawQuery.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(rawQuery.limit) || 50))
  const sheets = await listItems<Record<string, unknown>>(
    event,
    scope,
    'attendance_sheets',
    {
      filter: mergeFilters(
        { kind: { _eq: 'special' } },
        { service_date: { _gte: dateFrom, _lte: dateTo } },
        branchIds ? { branch: { _in: branchIds } } : undefined,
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
        'source',
        'salvation',
        'sanctification',
        'baptism_holy_ghost',
        'healing',
        'reanointing',
        'other_count',
        'updated_at',
      ],
      sort: '-service_date,-updated_at',
      limit: -1,
    },
  )

  const sheetRows = sheets.data.filter((row) => {
    if (programRaw === 'all') return true
    return String(row.special_program ?? 'other') === programRaw
  })
  const ids = sheetRows.map((row) => String(row.id))
  const sessionsBySheet = new Map<
    string,
    Array<{
      id: string
      held: boolean | null
      headcount_total: number | null
      headcount_men: number | null
      headcount_women: number | null
      headcount_children: number | null
    }>
  >()
  const countsBySheet = new Map<
    string,
    { male: number; female: number; newcomers: number }
  >()
  if (ids.length > 0) {
    const sessions = await listItems<Record<string, unknown>>(
      event,
      scope,
      'attendance_sessions',
      {
        filter: { sheet_id: { _in: ids } },
        fields: [
          'id',
          'sheet_id',
          'held',
          'headcount_total',
          'headcount_men',
          'headcount_women',
          'headcount_children',
        ],
        limit: -1,
      },
    )
    const sessionToSheet = new Map<string, string>()
    for (const session of sessions.data) {
      const sheetId = session.sheet_id ? String(session.sheet_id) : ''
      if (!sheetId) continue
      const list = sessionsBySheet.get(sheetId) ?? []
      list.push({
        id: String(session.id),
        held:
          session.held === null || session.held === undefined
            ? true
            : session.held !== false,
        headcount_total:
          session.headcount_total === null || session.headcount_total === undefined
            ? null
            : Number(session.headcount_total),
        headcount_men:
          session.headcount_men === null || session.headcount_men === undefined
            ? null
            : Number(session.headcount_men),
        headcount_women:
          session.headcount_women === null || session.headcount_women === undefined
            ? null
            : Number(session.headcount_women),
        headcount_children:
          session.headcount_children === null || session.headcount_children === undefined
            ? null
            : Number(session.headcount_children),
      })
      sessionsBySheet.set(sheetId, list)
      sessionToSheet.set(String(session.id), sheetId)
    }
    const sessionIds = [...sessionToSheet.keys()]
    if (sessionIds.length > 0) {
      const counts = await listItems<Record<string, unknown>>(
        event,
        scope,
        'attendance_counts',
        {
          filter: { session: { _in: sessionIds } },
          fields: ['session', 'category', 'sex', 'count'],
          limit: -1,
        },
      ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
      for (const count of counts.data) {
        const sheetId = sessionToSheet.get(String(count.session))
        if (!sheetId) continue
        const current = countsBySheet.get(sheetId) ?? {
          male: 0,
          female: 0,
          newcomers: 0,
        }
        const value = asNumber(count.count)
        const category = String(count.category ?? '')
        const sex = String(count.sex ?? '')
        if (category === 'newcomers') current.newcomers += value
        else if (sex === 'male') current.male += value
        else if (sex === 'female') current.female += value
        countsBySheet.set(sheetId, current)
      }
    }
  }
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())

  const allRows: ProgrammeReportRow[] = sheetRows.map((row) => {
    const id = String(row.id)
    const sessions = sessionsBySheet.get(id) ?? []
    const held = sessions.filter((session) => session.held !== false)
    const sessionTotal = held.reduce(
      (sum, session) => sum + asNumber(session.headcount_total),
      0,
    )
    const sessionMale = held.reduce(
      (sum, session) => sum + asNumber(session.headcount_men),
      0,
    )
    const sessionFemale = held.reduce(
      (sum, session) => sum + asNumber(session.headcount_women),
      0,
    )
    const sessionChildren = held.reduce(
      (sum, session) => sum + asNumber(session.headcount_children),
      0,
    )
    const counts = countsBySheet.get(id) ?? { male: 0, female: 0, newcomers: 0 }
    const blessingsTotal =
      asNumber(row.salvation) +
      asNumber(row.sanctification) +
      asNumber(row.baptism_holy_ghost) +
      asNumber(row.healing) +
      asNumber(row.reanointing) +
      asNumber(row.other_count)
    const programme = String(row.special_program ?? 'other')
    const branchId = row.branch ? String(row.branch) : null
    return {
      id,
      service_date: String(row.service_date ?? ''),
      branch: branchId,
      branch_name: branchId ? (names.get(branchId) ?? null) : null,
      zone: row.zone ? String(row.zone) : null,
      programme,
      programme_label: attendanceSpecialProgramLabel(programme),
      title: row.special_note ? String(row.special_note) : null,
      source: row.source ? String(row.source) : null,
      services_count: held.length,
      total_attendance: sessionTotal > 0 ? sessionTotal : counts.male + counts.female,
      male: sessionMale > 0 ? sessionMale : counts.male,
      female: sessionFemale > 0 ? sessionFemale : counts.female,
      children: sessionChildren,
      newcomers: counts.newcomers,
      blessings_total: blessingsTotal,
      updated_at: row.updated_at ? String(row.updated_at) : null,
    }
  })

  const totals = {
    programmes: allRows.length,
    total_attendance: allRows.reduce((sum, row) => sum + row.total_attendance, 0),
    male: allRows.reduce((sum, row) => sum + row.male, 0),
    female: allRows.reduce((sum, row) => sum + row.female, 0),
    children: allRows.reduce((sum, row) => sum + row.children, 0),
    newcomers: allRows.reduce((sum, row) => sum + row.newcomers, 0),
    blessings_total: allRows.reduce((sum, row) => sum + row.blessings_total, 0),
  }
  const programmeMap = new Map<string, { count: number; total_attendance: number }>()
  for (const row of allRows) {
    const current = programmeMap.get(row.programme) ?? { count: 0, total_attendance: 0 }
    current.count += 1
    current.total_attendance += row.total_attendance
    programmeMap.set(row.programme, current)
  }
  const byProgramme = [...programmeMap.entries()]
    .map(([programme, value]) => ({
      programme,
      label: attendanceSpecialProgramLabel(programme),
      count: value.count,
      total_attendance: value.total_attendance,
    }))
    .sort((a, b) => b.count - a.count || b.total_attendance - a.total_attendance)
  const rows = options.all ? allRows : allRows.slice((page - 1) * limit, page * limit)

  return {
    filters: {
      date_from: dateFrom,
      date_to: dateTo,
      branch,
      zone,
      area,
      program: programRaw,
    },
    rows,
    meta: {
      total: allRows.length,
      page,
      limit,
      totals,
      by_programme: byProgramme,
    },
  }
}
