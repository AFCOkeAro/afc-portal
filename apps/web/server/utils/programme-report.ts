import type { H3Event } from 'h3'
import {
  ATTENDANCE_COST_BREAKDOWN_KEYS,
  ATTENDANCE_RETREAT_RALLY_PROGRAMS,
  attendanceSpecialProgramLabel,
  ATTENDANCE_SPECIAL_PROGRAMS,
} from '@afc/shared'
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
  special_program: string
  programme_label: string
  title: string | null
  source: string | null
  zone_name: string | null
  primary_person: string | null
  secondary_person: string | null
  primary_person_name: string | null
  secondary_person_name: string | null
  primary_name: string | null
  secondary_name: string | null
  linked_household: string | null
  linked_household_name: string | null
  feedback_template_id: string | null
  feedback_template_name: string | null
  services_count: number
  total_attendance: number
  male: number
  female: number
  children: number
  newcomers: number
  blessings_total: number
  cost_breakdown: Record<string, number>
  total_cost: number
  attendance_breakdown: Record<string, number>
  approval_status: string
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
    search: string
    sort?: string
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
      total_cost: number
    }
    by_programme: Array<{
      programme: string
      label: string
      count: number
      total_attendance: number
      total_cost: number
      newcomers: number
      blessings_total: number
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

const RELATION_QUERY_CHUNK = 80

async function listByInFilter<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  options: { field: string; ids: string[]; fields: string[]; soft?: boolean },
): Promise<T[]> {
  const unique = [...new Set(options.ids.filter(Boolean))]
  const chunks = Array.from(
    { length: Math.ceil(unique.length / RELATION_QUERY_CHUNK) },
    (_, index) =>
      unique.slice(index * RELATION_QUERY_CHUNK, (index + 1) * RELATION_QUERY_CHUNK),
  ).filter((chunk) => chunk.length > 0)
  const results = await Promise.all(
    chunks.map(async (chunk) => {
      try {
        return await listItems<T>(event, scope, collection, {
          filter: { [options.field]: { _in: chunk } },
          fields: options.fields,
          limit: -1,
        })
      } catch (error) {
        if (!options.soft) throw error
        return { data: [] as T[] }
      }
    }),
  )
  return results.flatMap((result) => result.data)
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
  const search = (readString(rawQuery.search) ?? '').toLowerCase().slice(0, 120)
  const sortRaw = readString(rawQuery.sort) ?? 'date_desc'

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
        'primary_person',
        'secondary_person',
        'primary_name',
        'secondary_name',
        'linked_household',
        'feedback_template_id',
        'source',
        'cost_breakdown',
        'total_cost',
        'approval_status',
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

  const sheetRows = sheets.data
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
    {
      male: number
      female: number
      newcomers: number
      categories: Record<string, number>
    }
  >()
  if (ids.length > 0) {
    const sessions = await listByInFilter<Record<string, unknown>>(
      event,
      scope,
      'attendance_sessions',
      {
        field: 'sheet_id',
        ids,
        fields: [
          'id',
          'sheet_id',
          'held',
          'headcount_total',
          'headcount_men',
          'headcount_women',
          'headcount_children',
        ],
      },
    )
    const sessionToSheet = new Map<string, string>()
    for (const session of sessions) {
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
      const counts = await listByInFilter<Record<string, unknown>>(
        event,
        scope,
        'attendance_counts',
        {
          field: 'session',
          ids: sessionIds,
          fields: ['session', 'category', 'sex', 'count'],
          soft: true,
        },
      )
      for (const count of counts) {
        const sheetId = sessionToSheet.get(String(count.session))
        if (!sheetId) continue
        const current = countsBySheet.get(sheetId) ?? {
          male: 0,
          female: 0,
          newcomers: 0,
          categories: {},
        }
        const value = asNumber(count.count)
        const category = String(count.category ?? '')
        const sex = String(count.sex ?? '')
        current.categories[category] = (current.categories[category] ?? 0) + value
        if (category === 'newcomers') current.newcomers += value
        else if (sex === 'male') current.male += value
        else if (sex === 'female') current.female += value
        countsBySheet.set(sheetId, current)
      }
    }
  }
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  const zoneNames = await listItems<{ id: string; name: string }>(event, scope, 'zones', {
    fields: ['id', 'name'],
    limit: -1,
  })
    .then((res) => new Map(res.data.map((zoneRow) => [String(zoneRow.id), zoneRow.name])))
    .catch(() => new Map<string, string>())

  const linkedPersonIds = [
    ...new Set(
      sheetRows
        .flatMap((row) => [row.primary_person, row.secondary_person])
        .filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
    ),
  ]
  const linkedHouseholdIds = [
    ...new Set(
      sheetRows
        .map((row) => row.linked_household)
        .filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
    ),
  ]
  const feedbackTemplateIds = [
    ...new Set(
      sheetRows
        .map((row) => row.feedback_template_id)
        .filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
    ),
  ]
  const [peopleRows, householdRows, feedbackRows] = await Promise.all([
    listByInFilter<{
      id: string
      first_name?: string | null
      last_name?: string | null
      preferred_name?: string | null
    }>(event, scope, 'people', {
      field: 'id',
      ids: linkedPersonIds,
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      soft: true,
    }),
    listByInFilter<{ id: string; name?: string | null }>(event, scope, 'households', {
      field: 'id',
      ids: linkedHouseholdIds,
      fields: ['id', 'name'],
      soft: true,
    }),
    listByInFilter<{ id: string; name?: string | null }>(
      event,
      scope,
      'feedback_templates',
      {
        field: 'id',
        ids: feedbackTemplateIds,
        fields: ['id', 'name'],
        soft: true,
      },
    ),
  ])
  const personNames = new Map(
    peopleRows.map((person) => [
      String(person.id),
      String(person.preferred_name ?? '').trim() ||
        `${String(person.first_name ?? '').trim()} ${String(person.last_name ?? '').trim()}`.trim() ||
        'Linked person',
    ]),
  )
  const householdNames = new Map(
    householdRows.map((household) => [
      String(household.id),
      String(household.name ?? '').trim() || 'Household',
    ]),
  )
  const feedbackTemplateNames = new Map(
    feedbackRows.map((template) => [
      String(template.id),
      String(template.name ?? '').trim() || 'Feedback template',
    ]),
  )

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
    const counts = countsBySheet.get(id) ?? {
      male: 0,
      female: 0,
      newcomers: 0,
      categories: {},
    }
    const blessingsTotal =
      asNumber(row.salvation) +
      asNumber(row.sanctification) +
      asNumber(row.baptism_holy_ghost) +
      asNumber(row.healing) +
      asNumber(row.reanointing) +
      asNumber(row.other_count)
    const programme = String(row.special_program ?? 'other')
    const branchId = row.branch ? String(row.branch) : null
    const rawBreakdown =
      row.cost_breakdown && typeof row.cost_breakdown === 'object'
        ? (row.cost_breakdown as Record<string, unknown>)
        : {}
    const costBreakdown: Record<string, number> = Object.fromEntries(
      ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [key, asNumber(rawBreakdown[key])]),
    )
    const breakdownSum = ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
      (sum, key) => sum + costBreakdown[key]!,
      0,
    )
    const storedTotal = asNumber(row.total_cost)
    const totalCost = storedTotal > 0 ? storedTotal : breakdownSum
    const retreatRally = (
      ATTENDANCE_RETREAT_RALLY_PROGRAMS as readonly string[]
    ).includes(programme)
    const attendanceBreakdown: Record<string, number> = {
      teachers_secretaries: counts.categories.teachers_secretaries ?? 0,
      intermediate:
        (counts.categories.intermediate ?? 0) +
        (retreatRally ? (counts.categories.youth ?? 0) : 0),
      adults:
        (counts.categories.adults ?? counts.categories.adult ?? 0) +
        (retreatRally
          ? (counts.categories.afternoon_adults ?? 0)
          : (counts.categories.youth ?? 0) +
            (counts.categories.teachers_secretaries ?? 0)),
      children:
        (counts.categories.children ?? 0) +
        (counts.categories.teens ?? 0) +
        (retreatRally ? (counts.categories.afternoon_children ?? 0) : 0),
      visitors: (counts.categories.visitors ?? 0) + (counts.categories.newcomers ?? 0),
    }
    if (
      Object.values(attendanceBreakdown).every((value) => value === 0) &&
      (sessionTotal > 0 || counts.male + counts.female > 0)
    ) {
      attendanceBreakdown.adults =
        (sessionMale || counts.male) + (sessionFemale || counts.female)
      attendanceBreakdown.children = sessionChildren
    }
    return {
      id,
      service_date: String(row.service_date ?? ''),
      branch: branchId,
      branch_name: branchId ? (names.get(branchId) ?? null) : null,
      zone: row.zone ? String(row.zone) : null,
      zone_name: row.zone ? (zoneNames.get(String(row.zone)) ?? null) : null,
      programme,
      special_program: programme,
      programme_label: attendanceSpecialProgramLabel(programme),
      title: row.special_note ? String(row.special_note) : null,
      source: row.source ? String(row.source) : null,
      primary_person: row.primary_person ? String(row.primary_person) : null,
      secondary_person: row.secondary_person ? String(row.secondary_person) : null,
      primary_person_name: row.primary_person
        ? (personNames.get(String(row.primary_person)) ?? null)
        : null,
      secondary_person_name: row.secondary_person
        ? (personNames.get(String(row.secondary_person)) ?? null)
        : null,
      primary_name: row.primary_name ? String(row.primary_name) : null,
      secondary_name: row.secondary_name ? String(row.secondary_name) : null,
      linked_household: row.linked_household ? String(row.linked_household) : null,
      linked_household_name: row.linked_household
        ? (householdNames.get(String(row.linked_household)) ?? null)
        : null,
      feedback_template_id: row.feedback_template_id
        ? String(row.feedback_template_id)
        : null,
      feedback_template_name: row.feedback_template_id
        ? (feedbackTemplateNames.get(String(row.feedback_template_id)) ?? null)
        : null,
      services_count: held.length,
      total_attendance: sessionTotal > 0 ? sessionTotal : counts.male + counts.female,
      male: sessionMale > 0 ? sessionMale : counts.male,
      female: sessionFemale > 0 ? sessionFemale : counts.female,
      children: sessionChildren || attendanceBreakdown.children || 0,
      newcomers: counts.newcomers,
      blessings_total: blessingsTotal,
      cost_breakdown: costBreakdown,
      total_cost: totalCost,
      attendance_breakdown: attendanceBreakdown,
      approval_status: String(row.approval_status ?? 'approved'),
      updated_at: row.updated_at ? String(row.updated_at) : null,
    }
  })

  const searchRows = search
    ? allRows.filter((row) =>
        [
          row.branch_name,
          row.zone_name,
          row.programme_label,
          row.title,
          row.primary_person_name,
          row.secondary_person_name,
          row.primary_name,
          row.secondary_name,
          row.linked_household_name,
          row.source,
          row.service_date,
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(search)),
      )
    : allRows
  const visibleRows =
    programRaw === 'all'
      ? searchRows
      : searchRows.filter((row) => row.programme === programRaw)
  const sortedRows = [...visibleRows]
  const compareText = (a: string | null, b: string | null): number =>
    String(a ?? '').localeCompare(String(b ?? ''))
  if (sortRaw === 'date_asc') {
    sortedRows.sort((a, b) => compareText(a.service_date, b.service_date))
  } else if (sortRaw === 'date_desc') {
    sortedRows.sort((a, b) => compareText(b.service_date, a.service_date))
  } else if (sortRaw === 'branch_asc') {
    sortedRows.sort((a, b) => compareText(a.branch_name, b.branch_name))
  } else if (sortRaw === 'branch_desc') {
    sortedRows.sort((a, b) => compareText(b.branch_name, a.branch_name))
  } else if (sortRaw === 'programme_asc') {
    sortedRows.sort((a, b) => compareText(a.programme_label, b.programme_label))
  } else if (sortRaw === 'total_desc') {
    sortedRows.sort((a, b) => b.total_attendance - a.total_attendance)
  } else if (sortRaw === 'total_asc') {
    sortedRows.sort((a, b) => a.total_attendance - b.total_attendance)
  } else if (sortRaw === 'cost_desc') {
    sortedRows.sort((a, b) => b.total_cost - a.total_cost)
  } else if (sortRaw === 'cost_asc') {
    sortedRows.sort((a, b) => a.total_cost - b.total_cost)
  } else if (sortRaw === 'updated_desc') {
    sortedRows.sort((a, b) => compareText(b.updated_at, a.updated_at))
  } else if (sortRaw === 'title_asc') {
    sortedRows.sort((a, b) => compareText(a.title, b.title))
  }

  const totals = {
    programmes: visibleRows.length,
    total_attendance: visibleRows.reduce((sum, row) => sum + row.total_attendance, 0),
    male: visibleRows.reduce((sum, row) => sum + row.male, 0),
    female: visibleRows.reduce((sum, row) => sum + row.female, 0),
    children: visibleRows.reduce((sum, row) => sum + row.children, 0),
    newcomers: visibleRows.reduce((sum, row) => sum + row.newcomers, 0),
    blessings_total: visibleRows.reduce((sum, row) => sum + row.blessings_total, 0),
    total_cost: visibleRows.reduce((sum, row) => sum + row.total_cost, 0),
  }
  const programmeMap = new Map<
    string,
    {
      count: number
      total_attendance: number
      total_cost: number
      newcomers: number
      blessings_total: number
    }
  >()
  for (const programme of ATTENDANCE_SPECIAL_PROGRAMS) {
    programmeMap.set(programme, {
      count: 0,
      total_attendance: 0,
      total_cost: 0,
      newcomers: 0,
      blessings_total: 0,
    })
  }
  for (const row of searchRows) {
    const current = programmeMap.get(row.programme) ?? {
      count: 0,
      total_attendance: 0,
      total_cost: 0,
      newcomers: 0,
      blessings_total: 0,
    }
    current.count += 1
    current.total_attendance += row.total_attendance
    current.total_cost += row.total_cost
    current.newcomers += row.newcomers
    current.blessings_total += row.blessings_total
    programmeMap.set(row.programme, current)
  }
  const programmeOrder = new Map<string, number>(
    ATTENDANCE_SPECIAL_PROGRAMS.map((programme, index) => [programme, index]),
  )
  const byProgramme = [...programmeMap.entries()]
    .map(([programme, value]) => ({
      programme,
      label: attendanceSpecialProgramLabel(programme),
      count: value.count,
      total_attendance: value.total_attendance,
      total_cost: value.total_cost,
      newcomers: value.newcomers,
      blessings_total: value.blessings_total,
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.total_attendance - a.total_attendance ||
        (programmeOrder.get(a.programme) ?? 99) - (programmeOrder.get(b.programme) ?? 99),
    )
  const rows = options.all
    ? sortedRows
    : sortedRows.slice((page - 1) * limit, page * limit)

  return {
    filters: {
      date_from: dateFrom,
      date_to: dateTo,
      branch,
      zone,
      area,
      program: programRaw,
      search,
      sort: sortRaw,
    },
    rows,
    meta: {
      total: visibleRows.length,
      page,
      limit,
      totals,
      by_programme: byProgramme,
    },
  }
}
