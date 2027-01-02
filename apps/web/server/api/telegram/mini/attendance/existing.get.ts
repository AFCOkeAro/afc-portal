import type { H3Event } from 'h3'
import {
  ATTENDANCE_SERVICE_ROW_DEFS,
  prayerRoomRowDefs,
  resolvePrayerRoomTimes,
} from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import type { TelegramMiniAccess } from '../../../../utils/telegram-mini-access'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

const SERVICE_KEYS = new Set([
  'prayer_room',
  'sunday_school',
  'elementary',
  'devotional_children',
  'devotional_adults',
  'youth',
  'revival',
  'bible_study',
  'special',
])
const KIND_BY_SERVICE: Record<string, string> = {
  prayer_room: 'sunday',
  sunday_school: 'sunday',
  elementary: 'sunday',
  devotional_children: 'sunday',
  devotional_adults: 'sunday',
  youth: 'sunday',
  revival: 'sunday',
  bible_study: 'bible_study',
  special: 'special',
}

interface ExistingQuery {
  branch: string
  serviceKey: string
  serviceDate: string
  centreId: string | null
  specialProgram: string | null
}
interface SheetRow {
  id: string
  special_program?: string | null
  special_note?: string | null
  salvation?: number | null
  sanctification?: number | null
  baptism_holy_ghost?: number | null
  healing?: number | null
  reanointing?: number | null
  other_count?: number | null
  child_dedications?: unknown
  service_date?: string | null
}
interface SessionRow {
  id: string
  held?: boolean | null
  is_special?: boolean | null
  special_note?: string | null
  preacher_name?: string | null
  sermon_topic?: string | null
  lesson_number?: string | null
  lesson_title?: string | null
  youth_theme?: string | null
  youth_anchor?: string | null
  bsc?: string | null
}
interface CountRow {
  category: string
  category_other_label?: string | null
  sex?: string | null
  count?: number | string | null
}
interface VisitorRow {
  visitor_first_name?: string | null
  visitor_last_name?: string | null
  phone?: string | null
  email?: string | null
  age_group?: string | null
  address?: string | null
  notes?: string | null
}
interface CountGroup {
  label: string | null
  male: number
  female: number
  unspecified: number
}
interface RowView {
  category: string
  label: string
  male: number
  female: number
}

async function requireAttendanceAccess(event: H3Event): Promise<TelegramMiniAccess> {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitAttendance) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit attendance',
      data: { code: 'forbidden' },
    })
  }
  return access
}

function parseExistingQuery(
  raw: Record<string, unknown>,
  access: TelegramMiniAccess,
): ExistingQuery {
  const branch =
    typeof raw.branch === 'string' && raw.branch
      ? raw.branch
      : (access.branches[0]?.id ?? '')
  if (!branch || !miniBranchInScope(access, branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const serviceKey = typeof raw.service_key === 'string' ? raw.service_key : ''
  if (!SERVICE_KEYS.has(serviceKey)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a valid service',
      data: { code: 'invalid_service' },
    })
  }
  const serviceDate =
    typeof raw.service_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.service_date)
      ? raw.service_date
      : ''
  if (!serviceDate) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a service date',
      data: { code: 'date_required' },
    })
  }
  const centreId =
    typeof raw.centre_id === 'string' && /^[0-9a-f-]{36}$/i.test(raw.centre_id)
      ? raw.centre_id
      : null
  const specialProgram =
    typeof raw.special_program === 'string' && raw.special_program
      ? raw.special_program
      : null
  return { branch, serviceKey, serviceDate, centreId, specialProgram }
}

async function loadSheet(
  event: H3Event,
  token: string,
  query: ExistingQuery,
): Promise<SheetRow | null> {
  const kind = KIND_BY_SERVICE[query.serviceKey] ?? 'sunday'
  const res = await directusFetch<{ data: SheetRow[] }>(
    event,
    '/items/attendance_sheets',
    {
      accessToken: token,
      query: {
        filter: {
          branch: { _eq: query.branch },
          service_date: { _eq: query.serviceDate },
          kind: { _eq: kind },
          ...(kind === 'special' && query.specialProgram
            ? { special_program: { _eq: query.specialProgram } }
            : {}),
        },
        fields:
          'id,special_program,special_note,salvation,sanctification,baptism_holy_ghost,healing,reanointing,other_count,child_dedications,service_date',
        sort: '-updated_at',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as SheetRow[] }))
  return res.data?.[0] ?? null
}

async function loadBranchTimes(
  event: H3Event,
  token: string,
  branch: string,
): Promise<[string, string]> {
  const res = await directusFetch<{
    data: {
      prayer_room_time_1?: string | null
      prayer_room_time_2?: string | null
    } | null
  }>(event, `/items/branches/${branch}`, {
    accessToken: token,
    query: { fields: 'id,prayer_room_time_1,prayer_room_time_2' },
  }).catch(() => ({ data: null }))
  return resolvePrayerRoomTimes(
    res.data?.prayer_room_time_1,
    res.data?.prayer_room_time_2,
  )
}

async function loadSession(
  event: H3Event,
  token: string,
  sheetId: string,
  query: ExistingQuery,
): Promise<SessionRow | null> {
  const filter: Record<string, unknown> = {
    sheet_id: { _eq: sheetId },
    sheet_service_key: { _eq: query.serviceKey },
  }
  if (query.serviceKey === 'bible_study') {
    filter.bsc = query.centreId ? { _eq: query.centreId } : { _null: true }
  }
  const res = await directusFetch<{ data: SessionRow[] }>(
    event,
    '/items/attendance_sessions',
    {
      accessToken: token,
      query: {
        filter,
        fields:
          'id,held,is_special,special_note,preacher_name,sermon_topic,lesson_number,lesson_title,youth_theme,youth_anchor,bsc',
        sort: '-updated_at',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as SessionRow[] }))
  return res.data?.[0] ?? null
}

async function loadCounts(
  event: H3Event,
  token: string,
  sessionId: string,
): Promise<CountRow[]> {
  const res = await directusFetch<{ data: CountRow[] }>(
    event,
    '/items/attendance_counts',
    {
      accessToken: token,
      query: {
        filter: { session: { _eq: sessionId } },
        fields: 'category,category_other_label,sex,count',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as CountRow[] }))
  return res.data ?? []
}

async function loadVisitors(
  event: H3Event,
  token: string,
  query: ExistingQuery,
): Promise<VisitorRow[]> {
  if (query.serviceKey === 'bible_study' || query.serviceKey === 'prayer_room') return []
  const res = await directusFetch<{ data: VisitorRow[] }>(event, '/items/visitors', {
    accessToken: token,
    query: {
      filter: {
        _and: [
          { branch: { _eq: query.branch } },
          { visit_date: { _eq: query.serviceDate } },
          { event: { _null: true } },
        ],
      },
      fields: 'visitor_first_name,visitor_last_name,phone,email,age_group,address,notes',
      sort: '-created_at',
      limit: 200,
    },
  }).catch(() => ({ data: [] as VisitorRow[] }))
  return res.data ?? []
}

function fallbackLabel(
  serviceKey: string,
  category: string,
  times: [string, string],
): string {
  if (serviceKey === 'prayer_room') {
    return (
      prayerRoomRowDefs(times[0], times[1]).find((row) => row.category === category)
        ?.label ?? category
    )
  }
  const def = (ATTENDANCE_SERVICE_ROW_DEFS[serviceKey] ?? []).find(
    (row) => row.category === category,
  )
  if (def) return def.label
  if (category === 'adults') return 'Adults'
  if (category === 'children') return 'Children'
  if (category === 'teachers') return 'Teachers'
  return category.replace(/^class:/, 'Class ').replace(/_/g, ' ')
}

function addCountRow(grouped: Map<string, CountGroup>, row: CountRow): void {
  const category = String(row.category ?? '')
  const count = Number(row.count ?? 0)
  if (!category || count <= 0) return
  const entry = grouped.get(category) ?? {
    label: null,
    male: 0,
    female: 0,
    unspecified: 0,
  }
  if (row.category_other_label) entry.label = String(row.category_other_label)
  if (row.sex === 'male') entry.male += count
  else if (row.sex === 'female') entry.female += count
  else entry.unspecified += count
  grouped.set(category, entry)
}

function groupCounts(counts: CountRow[]): {
  grouped: Map<string, CountGroup>
  newcomerCount: number
} {
  const grouped = new Map<string, CountGroup>()
  let newcomerCount = 0
  for (const row of counts) {
    if (String(row.category ?? '') === 'newcomers') {
      newcomerCount += Number(row.count ?? 0)
      continue
    }
    addCountRow(grouped, row)
  }
  return { grouped, newcomerCount }
}

function rowOrder(serviceKey: string): string[] {
  if (serviceKey === 'prayer_room') {
    return prayerRoomRowDefs().map((row) => row.category)
  }
  return [
    ...(ATTENDANCE_SERVICE_ROW_DEFS[serviceKey] ?? []).map((row) => row.category),
    ...(ATTENDANCE_SERVICE_ROW_DEFS.sunday_school ?? []).map((row) => row.category),
  ]
}

function sortRows(rows: RowView[], order: string[]): RowView[] {
  return rows.sort((a, b) => {
    const ai = order.indexOf(a.category)
    const bi = order.indexOf(b.category)
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi)
    return a.label.localeCompare(b.label)
  })
}

function buildRows(
  grouped: Map<string, CountGroup>,
  serviceKey: string,
  times: [string, string],
): RowView[] {
  const rows: RowView[] = []
  for (const [category, entry] of grouped) {
    rows.push({
      category,
      label: entry.label || fallbackLabel(serviceKey, category, times),
      male: entry.male + entry.unspecified,
      female: entry.female,
    })
  }
  return sortRows(rows, rowOrder(serviceKey))
}

function buildNewcomerEntries(rows: VisitorRow[]) {
  return rows.map((row) => ({
    visitor_first_name: String(row.visitor_first_name ?? ''),
    visitor_last_name: String(row.visitor_last_name ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    age_group: String(row.age_group ?? 'unknown'),
    address: String(row.address ?? ''),
    notes: String(row.notes ?? ''),
  }))
}

function sheetBlessings(sheet: SheetRow) {
  return {
    salvation: Number(sheet.salvation ?? 0),
    sanctification: Number(sheet.sanctification ?? 0),
    baptism_holy_ghost: Number(sheet.baptism_holy_ghost ?? 0),
    healing: Number(sheet.healing ?? 0),
    reanointing: Number(sheet.reanointing ?? 0),
    other_count: Number(sheet.other_count ?? 0),
  }
}

function inferCentralClass(serviceKey: string, rows: RowView[]): boolean {
  if (serviceKey !== 'sunday_school' || rows.length === 0) return false
  if (
    rows.some((row) => row.category === 'teachers' || row.category.startsWith('class:'))
  )
    return false
  return (
    rows.some((row) => row.category === 'adults') &&
    rows.some((row) => row.category === 'children')
  )
}

function inferCombinedClass(serviceKey: string, rows: RowView[]): boolean {
  return (
    serviceKey === 'elementary' &&
    rows.some((row) => /combined/i.test(String(row.label ?? '')))
  )
}

function inferExtended(session: SessionRow): boolean {
  return (
    Boolean(session.is_special) &&
    String(session.special_note ?? '')
      .toLowerCase()
      .includes('extended sunday school')
  )
}

function baseResponse(query: ExistingQuery, sheet: SheetRow, session: SessionRow) {
  return {
    exists: true,
    sheet_id: String(sheet.id),
    session_id: String(session.id),
    service_key: query.serviceKey,
    service_date: query.serviceDate,
    special_program: sheet.special_program ?? null,
    special_title: sheet.special_note ?? '',
    preacher_name: session.preacher_name ?? '',
    sermon_topic: session.sermon_topic ?? '',
    lesson_number: session.lesson_number ?? '',
    lesson_title: session.lesson_title ?? '',
    youth_theme: session.youth_theme ?? '',
    youth_anchor: session.youth_anchor ?? '',
  }
}

async function buildHeldResponse(
  event: H3Event,
  token: string,
  input: {
    query: ExistingQuery
    sheet: SheetRow
    session: SessionRow
    times: [string, string]
  },
): Promise<Record<string, unknown>> {
  const { query, sheet, session, times } = input
  const [counts, visitors] = await Promise.all([
    loadCounts(event, token, session.id),
    loadVisitors(event, token, query),
  ])
  const { grouped, newcomerCount } = groupCounts(counts)
  const rows = buildRows(grouped, query.serviceKey, times)
  const newcomerEntries = buildNewcomerEntries(visitors)
  return {
    ...baseResponse(query, sheet, session),
    held: true,
    not_held: false,
    centre_id: session.bsc ?? null,
    centre_label: null,
    rows,
    blessings: sheetBlessings(sheet),
    newcomer_total: Math.max(newcomerCount, newcomerEntries.length),
    newcomer_entries: newcomerEntries,
    child_dedications: Array.isArray(sheet.child_dedications)
      ? sheet.child_dedications
      : [],
    central_class: inferCentralClass(query.serviceKey, rows),
    combined_class: inferCombinedClass(query.serviceKey, rows),
    extended_sunday_school: inferExtended(session),
  }
}

function buildNotHeldResponse(
  query: ExistingQuery,
  sheet: SheetRow,
  session: SessionRow,
): Record<string, unknown> {
  return {
    ...baseResponse(query, sheet, session),
    held: false,
    not_held: true,
    centre_id: session.bsc ?? null,
    centre_label: null,
    rows: [],
    blessings: sheetBlessings(sheet),
    newcomer_total: 0,
    newcomer_entries: [],
    child_dedications: Array.isArray(sheet.child_dedications)
      ? sheet.child_dedications
      : [],
    central_class: false,
    combined_class: false,
    extended_sunday_school: false,
  }
}

async function buildExistingResponse(
  event: H3Event,
  token: string,
  query: ExistingQuery,
): Promise<Record<string, unknown>> {
  const [sheet, times] = await Promise.all([
    loadSheet(event, token, query),
    loadBranchTimes(event, token, query.branch),
  ])
  if (!sheet) {
    return {
      exists: false,
      service_key: query.serviceKey,
      service_date: query.serviceDate,
    }
  }
  const session = await loadSession(event, token, sheet.id, query)
  if (!session) {
    return {
      exists: false,
      sheet_id: sheet.id,
      service_key: query.serviceKey,
      service_date: query.serviceDate,
    }
  }
  return session.held === false
    ? buildNotHeldResponse(query, sheet, session)
    : buildHeldResponse(event, token, { query, sheet, session, times })
}

/**
 * GET /api/telegram/mini/attendance/existing?branch=&service_date=&service_key=&centre_id=&special_program=
 * Loads an existing Telegram/weekly attendance record so changing the date or
 * service type pre-fills the figures instead of starting blank.
 */
export default defineEventHandler(async (event) => {
  const access = await requireAttendanceAccess(event)
  const query = parseExistingQuery(getQuery(event), access)
  return {
    data: await buildExistingResponse(event, access.scope.token, query),
  }
})
