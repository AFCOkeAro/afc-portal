import {
  assertWeeklyViewAccess,
  legacyHeadcounts,
  resolveWeeklyAccess,
  WEEKLY_SERVICES,
  weeklyFetch,
  type WeeklyAccess,
} from '../../../utils/attendance-weekly'
import { branchNames, throwStoreUnavailable } from '../../../utils/portal'
import {
  ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS,
  ATTENDANCE_RETREAT_RALLY_PROGRAMS,
  ATTENDANCE_SPECIAL_BREAKDOWN_ROWS,
  resolvePrayerRoomTimes,
} from '@afc/shared'
import { sundaySchoolServerToken } from '../../../utils/teaching-workers'

interface SessionRow {
  id: string
  sheet_service_key: string | null
  session_type: string | null
  session_name: string | null
  held: boolean | null
  is_special: boolean | null
  special_note: string | null
  young_people_service?: boolean | null
  preacher_name?: string | null
  sermon_topic?: string | null
  lesson_number?: string | null
  lesson_title?: string | null
  youth_theme?: string | null
  youth_anchor?: string | null
}

interface CountRow {
  session: string | null
  category: string
  category_other_label: string | null
  sex: string | null
  count: number | null
}

const SESSION_FIELDS = [
  'bsc',
  'id',
  'sheet_service_key',
  'session_type',
  'session_name',
  'held',
  'is_special',
  'special_note',
  'young_people_service',
  'preacher_name',
  'sermon_topic',
  'lesson_number',
  'lesson_title',
  'youth_theme',
  'youth_anchor',
  'headcount_total',
  'headcount_men',
  'headcount_women',
  'headcount_children',
]

/** Single-form session types mapped onto the full weekly sheet service keys. */
const LEGACY_SERVICE_KEY_BY_KIND: Record<string, Record<string, string>> = {
  sunday: {
    prayer_room: 'prayer_room',
    prayer_session: 'prayer_room',
    sunday_school: 'sunday_school',
    elementary: 'elementary',
    devotional: 'devotional_adults',
    sunday_service: 'devotional_adults',
    afternoon_sunday_school: 'afternoon_sunday_school',
    youth_service: 'youth',
    revival_service: 'revival',
  },
  bible_study: {
    bible_study: 'bible_study',
    midweek: 'bible_study',
  },
  special: {
    special: 'special',
  },
}

export function legacyWeeklyServiceKey(
  kind: string,
  sessionType: string | null | undefined,
): string | null {
  const key = String(sessionType ?? '').trim()
  if (!key) return null
  return LEGACY_SERVICE_KEY_BY_KIND[kind]?.[key] ?? null
}

async function loadLegacySingleSessions(
  event: Parameters<typeof weeklyFetch>[0],
  access: WeeklyAccess,
  branch: string,
  date: string,
): Promise<SessionRow[]> {
  if (!branch || !date) return []
  const legacy = await weeklyFetch<{ data: SessionRow[] }>(
    event,
    access.token,
    '/items/attendance_sessions',
    {
      query: {
        filter: {
          _and: [
            { branch: { _eq: branch } },
            { session_date: { _eq: date } },
            { sheet_id: { _null: true } },
            { event: { _null: true } },
          ],
        },
        fields: SESSION_FIELDS.join(','),
        sort: '-recorded_at',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as SessionRow[] }))
  return legacy.data ?? []
}

function isoShift(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export interface TeacherConferenceMarker {
  submitted: boolean
  present_count: number
  conference_date: string | null
  conference_id: string | null
}

/**
 * Official Teacher's Conference status comes from the Teacher's Conference
 * markers register (teacher_conferences + teacher_conference_attendance),
 * never from the old manual checkbox on the weekly attendance sheet.
 */
export async function loadTeacherConferenceMarker(
  event: Parameters<typeof weeklyFetch>[0],
  branchId: string,
  serviceDate: string,
): Promise<TeacherConferenceMarker> {
  const empty: TeacherConferenceMarker = {
    submitted: false,
    present_count: 0,
    conference_date: null,
    conference_id: null,
  }
  if (!branchId || !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) return empty
  try {
    const token = await sundaySchoolServerToken(event)
    const conferences = await weeklyFetch<{
      data: Array<{ id: string; conference_date: string }>
    }>(event, token, '/items/teacher_conferences', {
      query: {
        filter: {
          _and: [
            { branch: { _eq: branchId } },
            { conference_date: { _gte: isoShift(serviceDate, -2) } },
            { conference_date: { _lte: serviceDate } },
          ],
        },
        fields: 'id,conference_date',
        sort: '-conference_date',
        limit: 5,
      },
    }).catch(() => ({ data: [] as Array<{ id: string; conference_date: string }> }))
    const rows = conferences.data ?? []
    if (rows.length === 0) return empty
    const ids = rows.map((row) => String(row.id))
    const marks = await weeklyFetch<{
      data: Array<{ conference: string | null; present: boolean | null }>
    }>(event, token, '/items/teacher_conference_attendance', {
      query: {
        filter: { conference: { _in: ids } },
        fields: 'conference,present',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{ conference: string | null; present: boolean | null }>,
    }))
    const presentCounts = new Map<string, number>()
    const markCounts = new Map<string, number>()
    for (const mark of marks.data ?? []) {
      if (!mark.conference) continue
      const key = String(mark.conference)
      markCounts.set(key, (markCounts.get(key) ?? 0) + 1)
      if (mark.present === true) {
        presentCounts.set(key, (presentCounts.get(key) ?? 0) + 1)
      }
    }
    const chosen =
      rows.find((row) => (presentCounts.get(String(row.id)) ?? 0) > 0) ??
      rows.find((row) => (markCounts.get(String(row.id)) ?? 0) > 0) ??
      rows[0]!
    const present = presentCounts.get(String(chosen.id)) ?? 0
    const marked = markCounts.get(String(chosen.id)) ?? 0
    return {
      submitted: marked > 0,
      present_count: present,
      conference_date: String(chosen.conference_date ?? '').slice(0, 10) || null,
      conference_id: String(chosen.id),
    }
  } catch {
    return empty
  }
}

function buildSheetCountRows(
  counts: CountRow[] | undefined,
  labelFor: (category: string, other: string | null) => string,
) {
  const rowsMap = new Map<
    string,
    {
      category: string
      label: string
      male: number | null
      female: number | null
      total: number | null
    }
  >()
  for (const c of counts ?? []) {
    const key = `${c.category}|${c.category_other_label ?? ''}`
    const row = rowsMap.get(key) ?? {
      category: c.category,
      label: labelFor(c.category, c.category_other_label),
      male: null,
      female: null,
      total: null,
    }
    if (c.sex === 'male') row.male = c.count
    else if (c.sex === 'female') row.female = c.count
    else row.total = c.count
    rowsMap.set(key, row)
  }
  return [...rowsMap.values()].filter(
    (r) => (r.male ?? 0) + (r.female ?? 0) + (r.total ?? 0) > 0,
  )
}

function addRowTotal(a: number | null, b: number | null): number | null {
  if (a === null || a === undefined) return b ?? null
  if (b === null || b === undefined) return a
  return a + b
}

interface NormalizedSpecialRow {
  category: string
  label: string
  male: number | null
  female: number | null
  total: number | null
}
function emptyNormalizedRow(category: string, label: string): NormalizedSpecialRow {
  return { category, label, male: null, female: null, total: null }
}
function hasNormalizedCount(row: NormalizedSpecialRow): boolean {
  return row.male != null || row.female != null || row.total != null
}
const RETREAT_SPECIAL_ROW_MAP: Record<string, string> = {
  teachers_secretaries: 'teachers_secretaries',
  intermediate: 'intermediate',
  children: 'children',
  afternoon_adults: 'afternoon_adults',
  afternoon_children: 'afternoon_children',
  adults: 'afternoon_adults',
  youth: 'intermediate',
  teens: 'intermediate',
  visitors: 'afternoon_adults',
}
const SPECIAL_PROGRAMME_ROW_MAP: Record<string, string> = {
  adults: 'adults',
  youth: 'adults',
  teachers_secretaries: 'adults',
  children: 'children',
  teens: 'children',
  visitors: 'visitors',
  newcomers: 'visitors',
}

/** Fold legacy special-programme categories into the current form rows. */
function normalizeSpecialRows(
  rows: NormalizedSpecialRow[],
  programme: string,
): NormalizedSpecialRow[] {
  const retreat = (ATTENDANCE_RETREAT_RALLY_PROGRAMS as readonly string[]).includes(
    programme,
  )
  const defs = retreat
    ? ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS
    : ATTENDANCE_SPECIAL_BREAKDOWN_ROWS
  const map = retreat ? RETREAT_SPECIAL_ROW_MAP : SPECIAL_PROGRAMME_ROW_MAP
  const merged = new Map<string, NormalizedSpecialRow>()
  for (const row of rows) {
    const category = map[row.category]
    if (!category) continue
    const def = defs.find((entry) => entry.category === category)
    const current =
      merged.get(category) ?? emptyNormalizedRow(category, def?.label ?? row.label)
    current.male = addRowTotal(current.male, row.male)
    current.female = addRowTotal(current.female, row.female)
    current.total = addRowTotal(current.total, row.total)
    merged.set(category, current)
  }
  return defs.map((def) => {
    const row = merged.get(def.category)
    return row && hasNormalizedCount(row)
      ? row
      : emptyNormalizedRow(def.category, def.label)
  })
}

/** Assemble one sheet: sessions + counts regrouped into form rows. */
export async function assembleWeeklySheet(
  event: Parameters<typeof weeklyFetch>[0],
  access: WeeklyAccess,
  sheet: Record<string, unknown>,
  preloadedLegacy?: SessionRow[],
) {
  const token = access.token
  const sheetId = sheet.id ? String(sheet.id) : ''
  const sessionRows: SessionRow[] = []
  if (sheetId) {
    const sessions = await weeklyFetch<{ data: SessionRow[] }>(
      event,
      token,
      '/items/attendance_sessions',
      {
        query: {
          filter: { sheet_id: { _eq: sheetId } },
          fields: SESSION_FIELDS.join(','),
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as SessionRow[] }))
    sessionRows.push(...sessions.data)
  }

  // Single-service captures made before the full sheet existed are folded into
  // the matching weekly service when that service is not already on the sheet.
  const branchIdForLegacy = sheet.branch ? String(sheet.branch) : ''
  const dateForLegacy = sheet.service_date ? String(sheet.service_date).slice(0, 10) : ''
  const kindForLegacy = String(sheet.kind ?? 'sunday')
  const legacyRows =
    preloadedLegacy ??
    (await loadLegacySingleSessions(event, access, branchIdForLegacy, dateForLegacy))
  const existingKeys = new Set(
    sessionRows.map((session) => String(session.sheet_service_key ?? '')).filter(Boolean),
  )
  for (const legacyRow of legacyRows) {
    const mappedKey = legacyWeeklyServiceKey(kindForLegacy, legacyRow.session_type)
    if (!mappedKey || existingKeys.has(mappedKey)) continue
    existingKeys.add(mappedKey)
    sessionRows.push({ ...legacyRow, sheet_service_key: mappedKey })
  }

  const sessionIds = sessionRows.map((s) => s.id)
  const counts =
    sessionIds.length > 0
      ? await weeklyFetch<{ data: CountRow[] }>(
          event,
          token,
          '/items/attendance_counts',
          {
            query: {
              filter: { session: { _in: sessionIds } },
              fields: 'session,category,category_other_label,sex,count',
              limit: -1,
            },
          },
        ).catch(() => ({ data: [] as CountRow[] }))
      : { data: [] as CountRow[] }

  const countsBySession = new Map<string, CountRow[]>()
  for (const c of counts.data) {
    const list = countsBySession.get(String(c.session)) ?? []
    list.push(c)
    countsBySession.set(String(c.session), list)
  }

  let prayerRoomTimes: [string, string] = resolvePrayerRoomTimes()
  try {
    const sheetBranchId = sheet.branch ? String(sheet.branch) : ''
    if (sheetBranchId) {
      const brow = await weeklyFetch<{
        data: {
          name: string
          prayer_room_time_1?: string | null
          prayer_room_time_2?: string | null
        }
      }>(event, token, `/items/branches/${sheetBranchId}`, {
        query: { fields: 'name,prayer_room_time_1,prayer_room_time_2' },
      })
      if (brow.data) {
        prayerRoomTimes = resolvePrayerRoomTimes(
          brow.data.prayer_room_time_1,
          brow.data.prayer_room_time_2,
        )
      }
    }
  } catch {
    // Branch timing is a form aid; defaults stay usable.
  }

  const labelFor = (category: string, other: string | null): string => {
    if (category === 'prayer_0730') {
      return `Prayer Room — ${prayerRoomTimes[0]}`
    }
    if (category === 'prayer_0830') {
      return `Prayer Room — ${prayerRoomTimes[1]}`
    }
    if (other) return other
    const known: Record<string, string> = {
      adults: 'Adults',
      adults_teachers: 'Adults / Teachers',
      children: 'Children',
      youth: 'Youth',
      teens: 'Teens',
      teachers: 'Teachers',
      avs: 'AVS members',
      visitors: 'Visitors',
      secretaries: 'Secretaries',
      teachers_secretaries: 'Teachers / Secretaries',
      senior_friends: 'Senior Friends',
      spillover: 'Spillover',
      other: 'Other',
      newcomers: 'Newcomers',
      members: 'Attendance',
    }
    return known[category] ?? category
  }

  let newcomers: Array<{
    id: string
    visitor_first_name: string
    visitor_last_name: string
    phone: string | null
    email: string | null
    age_group: string
    address: string | null
    notes: string | null
  }> = []
  try {
    const branchId = sheet.branch ? String(sheet.branch) : ''
    const serviceDate = sheet.service_date ? String(sheet.service_date).slice(0, 10) : ''
    if (branchId && serviceDate) {
      const visitors = await weeklyFetch<{
        data: Array<{
          id: string | number
          visitor_first_name?: string | null
          visitor_last_name?: string | null
          phone?: string | null
          email?: string | null
          age_group?: string | null
          address?: string | null
          notes?: string | null
        }>
      }>(event, token, '/items/visitors', {
        query: {
          filter: {
            _and: [
              { branch: { _eq: branchId } },
              { visit_date: { _eq: serviceDate } },
              { event: { _null: true } },
            ],
          },
          fields:
            'id,visitor_first_name,visitor_last_name,phone,email,age_group,address,notes',
          sort: 'created_at',
          limit: -1,
        },
      }).catch(() => ({
        data: [] as Array<{
          id: string | number
          visitor_first_name?: string | null
          visitor_last_name?: string | null
          phone?: string | null
          email?: string | null
          age_group?: string | null
          address?: string | null
          notes?: string | null
        }>,
      }))
      newcomers = (visitors.data ?? []).map((row) => ({
        id: String(row.id),
        visitor_first_name: row.visitor_first_name ?? '',
        visitor_last_name: row.visitor_last_name ?? '',
        phone: row.phone ?? null,
        email: row.email ?? null,
        age_group: row.age_group ?? 'unknown',
        address: row.address ?? null,
        notes: row.notes ?? null,
      }))
    }
  } catch {
    // Newcomer bio list is an enrichment; saved counts still load.
  }

  const services = sessionRows.map((session) => {
    const rawRows = buildSheetCountRows(countsBySession.get(session.id), labelFor)
    const visibleRows =
      sheet.kind === 'special' && session.session_type === 'special'
        ? normalizeSpecialRows(rawRows, String(sheet.special_program ?? 'other'))
        : rawRows
    return {
      centre_id: (session as SessionRow & { bsc?: string | null }).bsc ?? null,
      centre_label:
        session.session_type === 'bible_study'
          ? session.session_name?.includes('—')
            ? (session.session_name.split('—').pop() ?? '').trim()
            : 'Church'
          : null,
      extended_sunday_school: session.special_note === 'Extended Sunday School',
      service_key: session.sheet_service_key,
      session_id: session.id,
      session_type: session.session_type,
      session_name: session.session_name,
      held: session.held !== false,
      is_special: session.is_special === true,
      young_people_service: session.young_people_service === true,
      preacher_name: session.preacher_name ?? null,
      sermon_topic: session.sermon_topic ?? null,
      lesson_number: session.lesson_number ?? null,
      lesson_title: session.lesson_title ?? null,
      youth_theme: session.youth_theme ?? null,
      youth_anchor: session.youth_anchor ?? null,
      special_note: session.special_note,
      rows: visibleRows,
    }
  })

  // Branch catalogues for the form/print (SS classes, Bible Study
  // centres) ride along so PIN-only ushers need no extra reads.
  let isConferenceCentreBranch = false
  const namesForSheet = new Map<string, string>()
  try {
    const sheetBranchId = sheet.branch ? String(sheet.branch) : ''
    if (sheetBranchId) {
      const brow = await weeklyFetch<{ data: { name: string } }>(
        event,
        token,
        `/items/branches/${sheetBranchId}`,
        { query: { fields: 'name' } },
      )
      namesForSheet.set(sheetBranchId, brow.data.name)
    }
  } catch {
    // Flag is a form aid only.
  }
  let ssClasses: Array<{ id: string; class_name: string; level?: string | null }> = []
  let bibleStudyCentres: Array<{
    id: string
    name: string
    status?: string | null
  }> = []
  try {
    const branchId = sheet.branch ? String(sheet.branch) : ''
    if (branchId) {
      const [cls, bscs] = await Promise.all([
        weeklyFetch<{
          data: Array<{
            id: string | number
            class_name: string
            level?: string | null
          }>
        }>(event, token, '/items/sunday_school_classes', {
          query: {
            filter: {
              _and: [
                { status: { _eq: 'active' } },
                { _or: [{ branch: { _eq: branchId } }, { branch: { _null: true } }] },
              ],
            },
            fields: 'id,class_name,level',
            sort: 'class_name',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string | number
            class_name: string
            level?: string | null
          }>,
        })),
        weeklyFetch<{
          data: Array<{ id: string | number; name: string; status?: string | null }>
        }>(event, token, '/items/bible_study_centres', {
          query: {
            filter: { parent_branch: { _eq: branchId } },
            fields: 'id,name,status',
            sort: 'name',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string | number
            name: string
            status?: string | null
          }>,
        })),
      ])
      ssClasses = cls.data.map((c) => ({
        id: String(c.id),
        class_name: c.class_name,
        level: c.level ?? null,
      }))
      try {
        const centres = await weeklyFetch<{
          data: Array<{ branch: string | null; name: string }>
        }>(event, token, '/items/conference_centres', {
          query: {
            filter: { branch: { _eq: branchId }, status: { _eq: 'active' } },
            fields: 'branch,name',
            limit: -1,
          },
        })
        const branchName = namesForSheet.get(branchId) ?? ''
        isConferenceCentreBranch = centres.data.some(
          (c) =>
            branchName.trim() !== '' &&
            c.name.trim().toLowerCase() === branchName.trim().toLowerCase(),
        )
      } catch {
        // Flag is a form aid only.
      }
      bibleStudyCentres = bscs.data.map((b) => ({
        id: String(b.id),
        name: b.name,
        status: b.status ?? null,
      }))
    }
  } catch {
    // Catalogues are form aids; saved counts stay authoritative.
  }

  const teacherConference = await loadTeacherConferenceMarker(
    event,
    sheet.branch ? String(sheet.branch) : '',
    sheet.service_date ? String(sheet.service_date).slice(0, 10) : '',
  )

  return {
    ...sheet,
    id: String(sheet.id),
    services,
    newcomers,
    ssClasses,
    bibleStudyCentres,
    prayerRoomTimes,
    isConferenceCentreBranch,
    teachers_conference_submitted: teacherConference.submitted,
    teachers_conference_manual_submitted: sheet.teachers_conference_submitted === true,
    teachers_conference_present: teacherConference.present_count,
    teachers_conference_date: teacherConference.conference_date,
    teachers_conference_id: teacherConference.conference_id,
  }
}

async function findSheet(
  event: Parameters<typeof weeklyFetch>[0],
  access: WeeklyAccess,
  branch: string,
  date: string,
  kind: string,
  specialProgram?: string,
) {
  const and: Array<Record<string, unknown>> = [
    { branch: { _eq: branch } },
    { service_date: { _eq: date } },
    { kind: { _eq: kind } },
  ]
  if (kind === 'special' && specialProgram) {
    and.push({ special_program: { _eq: specialProgram } })
  }
  const rows = await weeklyFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    access.token,
    '/items/attendance_sheets',
    {
      query: {
        filter: { _and: and },
        limit: 1,
      },
    },
  )
  return rows.data[0] ?? null
}

/**
 * GET /api/attendance/sheets
 *  - ?branch=&date=&kind=  → one assembled sheet (or data:null)
 *  - ?branch=&from=&to=&kind=sunday → assembled sheets in range (print)
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in or enter your branch PIN to open attendance sheets',
      data: { code: 'weekly_access_required' },
    })
  }
  const query = getQuery(event)
  const branch = typeof query.branch === 'string' ? query.branch : ''
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A branch is required',
      data: { code: 'branch_required' },
    })
  }
  await assertWeeklyViewAccess(event, access, branch)

  const iso = (v: unknown): string | undefined =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined
  const kind = typeof query.kind === 'string' && query.kind !== '' ? query.kind : 'sunday'
  const specialProgram =
    kind === 'special' && typeof query.special_program === 'string'
      ? query.special_program.trim()
      : ''
  const from = iso(query.from)
  const to = iso(query.to)
  const date = iso(query.date)

  try {
    if (from && to) {
      const rows = await weeklyFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        access.token,
        '/items/attendance_sheets',
        {
          query: {
            filter: {
              _and: [
                { branch: { _eq: branch } },
                { kind: { _eq: kind } },
                { service_date: { _gte: from } },
                { service_date: { _lte: to } },
              ],
            },
            sort: 'service_date',
            limit: -1,
          },
        },
      )
      const data = []
      for (const sheet of rows.data) {
        data.push(await assembleWeeklySheet(event, access, sheet))
      }
      // Attach each Sunday's previous-Wednesday Bible Study sheet.
      for (const sheet of data) {
        const sheetRow = sheet as Record<string, unknown>
        if (sheetRow.kind !== 'sunday') continue
        const wed = new Date(`${String(sheetRow.service_date)}T12:00:00Z`)
        wed.setUTCDate(wed.getUTCDate() - ((wed.getUTCDay() + 4) % 7))
        const wedIso = wed.toISOString().slice(0, 10)
        const bible = await findSheet(event, access, branch, wedIso, 'bible_study').catch(
          () => null,
        )
        ;(sheet as Record<string, unknown>).previousBibleStudy = bible
          ? await assembleWeeklySheet(event, access, bible)
          : null
      }
      return { data }
    }

    if (!date) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A date (or from/to range) is required',
        data: { code: 'date_required' },
      })
    }
    const sheet = await findSheet(event, access, branch, date, kind, specialProgram)
    if (!sheet) {
      const legacyRows = await loadLegacySingleSessions(event, access, branch, date)
      const mappedLegacy = legacyRows.filter((row) =>
        Boolean(legacyWeeklyServiceKey(kind, row.session_type)),
      )
      if (mappedLegacy.length > 0) {
        const prefillSheet: Record<string, unknown> = {
          id: '',
          branch,
          kind,
          service_date: date,
          special_program: kind === 'special' ? specialProgram || null : null,
          special_note: null,
          source: null,
          cost_breakdown: {},
          total_cost: 0,
          approval_status: 'approved',
          approval_note: null,
          approved_by: null,
          approved_at: null,
          blessings_updated_at: null,
          salvation: null,
          sanctification: null,
          baptism_holy_ghost: null,
          healing: null,
          reanointing: null,
          other_count: null,
          bible_study_submitted: false,
          teachers_conference_submitted: false,
        }
        return {
          data: await assembleWeeklySheet(event, access, prefillSheet, mappedLegacy),
        }
      }
      return {
        data: null,
        teacher_conference: await loadTeacherConferenceMarker(event, branch, date),
      }
    }
    return { data: await assembleWeeklySheet(event, access, sheet) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})

export { WEEKLY_SERVICES, legacyHeadcounts }
export { branchNames }
