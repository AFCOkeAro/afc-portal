import type { H3Event } from 'h3'
import { listItems, type PortalScope } from './portal'

export interface CentreTrendPoint {
  month: string
  label: string
  attendance: number
  blessings: number
  newcomers: number
}

export interface CentreEngagement {
  avgAttendance: number | null
  attendanceTotal: number
  frequency: number
  blessingsTotal: number
  newcomersTotal: number
  hasRecordedAttendance: boolean
  trend: CentreTrendPoint[]
}

interface SessionRow {
  id: string
  branch: string | null
  session_date: string
  session_type: string | null
  sheet_service_key: string | null
  session_name: string | null
  headcount_total: number | null
}

interface BlessingRow {
  service_date: string
  total_count: number | null
  count: number | null
}

interface VisitorRow {
  visit_date: string
}

async function readAll<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  filter: Record<string, unknown>,
  fields: string[],
): Promise<T[]> {
  const rows: T[] = []
  let page = 1
  for (;;) {
    const result = await listItems<T>(event, scope, collection, {
      filter,
      fields,
      page,
      limit: 1000,
    })
    rows.push(...result.data)
    if (result.data.length < 1000) break
    page += 1
  }
  return rows
}

function monthKey(date: string): string {
  return String(date).slice(0, 7)
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number)
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1))
  return date.toLocaleDateString('en-NG', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  })
}

function monthKeysEnding(anchor: string, count = 12): string[] {
  const [year = new Date().getUTCFullYear(), month = new Date().getUTCMonth() + 1] =
    anchor.split('-').map(Number)
  const out: string[] = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - i, 1))
    out.push(
      `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`,
    )
  }
  return out
}

function buildTrend(
  months: string[],
  sessions: SessionRow[],
  blessings: BlessingRow[],
  newcomerDates: string[],
): CentreTrendPoint[] {
  const attendanceByMonth = new Map<string, number>()
  for (const session of sessions) {
    const key = monthKey(session.session_date)
    attendanceByMonth.set(
      key,
      (attendanceByMonth.get(key) ?? 0) + Number(session.headcount_total ?? 0),
    )
  }
  const blessingsByMonth = new Map<string, number>()
  for (const blessing of blessings) {
    const key = monthKey(blessing.service_date)
    blessingsByMonth.set(
      key,
      (blessingsByMonth.get(key) ?? 0) +
        Number(blessing.total_count ?? blessing.count ?? 0),
    )
  }
  const newcomersByMonth = new Map<string, number>()
  for (const date of newcomerDates) {
    const key = monthKey(date)
    newcomersByMonth.set(key, (newcomersByMonth.get(key) ?? 0) + 1)
  }
  return months.map((month) => ({
    month,
    label: monthLabel(month),
    attendance: attendanceByMonth.get(month) ?? 0,
    blessings: blessingsByMonth.get(month) ?? 0,
    newcomers: newcomersByMonth.get(month) ?? 0,
  }))
}

function anchorFromDates(dates: string[]): string {
  const valid = dates.filter((date) => /^\d{4}-\d{2}-\d{2}/.test(String(date)))
  if (valid.length === 0) return new Date().toISOString().slice(0, 7)
  return valid.sort().at(-1)!.slice(0, 7)
}

function summariseSessions(sessions: SessionRow[]): {
  avg: number | null
  total: number
  frequency: number
} {
  const byDate = new Map<string, number>()
  for (const session of sessions) {
    const total = Number(session.headcount_total ?? 0)
    if (total <= 0) continue
    byDate.set(session.session_date, (byDate.get(session.session_date) ?? 0) + total)
  }
  const total = [...byDate.values()].reduce((sum, value) => sum + value, 0)
  const frequency = byDate.size
  return {
    avg: frequency > 0 ? Math.round(total / frequency) : null,
    total,
    frequency,
  }
}

export async function buildBscEngagement(
  event: H3Event,
  scope: PortalScope,
  input: { bscId: string; parentBranchId?: string | null },
): Promise<CentreEngagement> {
  let sessions: SessionRow[]
  try {
    sessions = await readAll<SessionRow>(
      event,
      scope,
      'attendance_sessions',
      { bsc: { _eq: input.bscId } },
      [
        'id',
        'branch',
        'session_date',
        'session_type',
        'sheet_service_key',
        'session_name',
        'headcount_total',
      ],
    )
  } catch {
    sessions = []
  }
  const sessionIds = sessions.map((session) => String(session.id))
  const sessionDateById = new Map(
    sessions.map((session) => [String(session.id), session.session_date]),
  )
  const newcomerDates: string[] = []
  if (sessionIds.length > 0) {
    try {
      const counts = await readAll<{ session: string | null; count: number | null }>(
        event,
        scope,
        'attendance_counts',
        {
          _and: [{ session: { _in: sessionIds } }, { category: { _eq: 'newcomers' } }],
        },
        ['session', 'count'],
      )
      for (const row of counts) {
        const amount = Number(row.count ?? 0)
        if (amount <= 0 || !row.session) continue
        const date = sessionDateById.get(String(row.session))
        if (date) for (let i = 0; i < amount; i += 1) newcomerDates.push(date)
      }
    } catch {
      // best effort
    }
  }
  let blessings: BlessingRow[]
  try {
    const filter =
      sessionIds.length > 0
        ? {
            _or: [{ bsc: { _eq: input.bscId } }, { session: { _in: sessionIds } }],
          }
        : { bsc: { _eq: input.bscId } }
    blessings = await readAll<BlessingRow>(event, scope, 'blessings', filter, [
      'service_date',
      'total_count',
      'count',
    ])
  } catch {
    blessings = []
  }
  if (newcomerDates.length === 0 && input.parentBranchId) {
    try {
      const visitors = await readAll<VisitorRow>(
        event,
        scope,
        'visitors',
        { branch: { _eq: input.parentBranchId } },
        ['visit_date'],
      )
      for (const visitor of visitors) newcomerDates.push(visitor.visit_date)
    } catch {
      // best effort
    }
  }
  const summary = summariseSessions(sessions)
  const anchor = anchorFromDates([
    ...sessions.map((s) => s.session_date),
    ...blessings.map((b) => b.service_date),
    ...newcomerDates,
  ])
  const trend = buildTrend(monthKeysEnding(anchor), sessions, blessings, newcomerDates)
  return {
    avgAttendance: summary.avg,
    attendanceTotal: summary.total,
    frequency: summary.frequency,
    blessingsTotal: blessings.reduce(
      (sum, row) => sum + Number(row.total_count ?? row.count ?? 0),
      0,
    ),
    newcomersTotal: newcomerDates.length,
    hasRecordedAttendance: summary.frequency > 0,
    trend,
  }
}

export async function buildConferenceCentreEngagement(
  event: H3Event,
  scope: PortalScope,
  input: { branchIds: string[] },
): Promise<CentreEngagement> {
  const branchIds = [...new Set(input.branchIds.filter(Boolean))]
  let conferenceSessions: SessionRow[] = []
  if (branchIds.length > 0) {
    try {
      const all = await readAll<SessionRow>(
        event,
        scope,
        'attendance_sessions',
        {
          _and: [
            { branch: { _in: branchIds } },
            { session_type: { _eq: 'conference_centre' } },
          ],
        },
        [
          'id',
          'branch',
          'session_date',
          'session_type',
          'sheet_service_key',
          'session_name',
          'headcount_total',
        ],
      )
      conferenceSessions = all.filter(
        (session) =>
          String(session.sheet_service_key ?? '') === 'conf_conference' ||
          /^conference/i.test(String(session.session_name ?? '')),
      )
    } catch {
      conferenceSessions = []
    }
  }
  const sessionIds = conferenceSessions.map((session) => String(session.id))
  const sessionDateById = new Map(
    conferenceSessions.map((session) => [String(session.id), session.session_date]),
  )
  const newcomerDates: string[] = []
  const legacyByDate = new Map<string, number>()
  if (sessionIds.length > 0) {
    try {
      const counts = await readAll<{ session: string | null; count: number | null }>(
        event,
        scope,
        'attendance_counts',
        {
          _and: [{ session: { _in: sessionIds } }, { category: { _eq: 'newcomers' } }],
        },
        ['session', 'count'],
      )
      for (const row of counts) {
        const amount = Number(row.count ?? 0)
        if (amount <= 0 || !row.session) continue
        const date = sessionDateById.get(String(row.session))
        if (date) legacyByDate.set(date, (legacyByDate.get(date) ?? 0) + amount)
      }
    } catch {
      // best effort
    }
  }
  let blessings: BlessingRow[] = []
  if (sessionIds.length > 0) {
    try {
      blessings = await readAll<BlessingRow>(
        event,
        scope,
        'blessings',
        { session: { _in: sessionIds } },
        ['service_date', 'total_count', 'count'],
      )
    } catch {
      blessings = []
    }
  }
  // Weekly conference-centre sheets store their Record of blessings on the
  // sheet row rather than the blessings register; include them in the
  // conference centre totals and trend.
  try {
    if (branchIds.length > 0) {
      const sheets = await readAll<Record<string, unknown>>(
        event,
        scope,
        'attendance_sheets',
        {
          _and: [{ branch: { _in: branchIds } }, { kind: { _eq: 'conference_centre' } }],
        },
        [
          'service_date',
          'salvation',
          'sanctification',
          'baptism_holy_ghost',
          'healing',
          'reanointing',
          'other_count',
        ],
      )
      for (const sheet of sheets) {
        const total =
          Number(sheet.salvation ?? 0) +
          Number(sheet.sanctification ?? 0) +
          Number(sheet.baptism_holy_ghost ?? 0) +
          Number(sheet.healing ?? 0) +
          Number(sheet.reanointing ?? 0) +
          Number(sheet.other_count ?? 0)
        if (total > 0 && sheet.service_date) {
          blessings.push({
            service_date: String(sheet.service_date).slice(0, 10),
            total_count: total,
            count: null,
          })
        }
      }
    }
  } catch {
    // Best-effort enrichment; the register rows still count.
  }
  const visitorByDate = new Map<string, number>()
  try {
    const sessionDates = [...new Set([...sessionDateById.values()])]
    if (branchIds.length > 0 && sessionDates.length > 0) {
      const visitors = await readAll<VisitorRow>(
        event,
        scope,
        'visitors',
        {
          _and: [
            { branch: { _in: branchIds } },
            { event: { _null: true } },
            { visit_date: { _in: sessionDates } },
          ],
        },
        ['visit_date'],
      )
      for (const visitor of visitors) {
        const date = String(visitor.visit_date ?? '').slice(0, 10)
        if (!date) continue
        visitorByDate.set(date, (visitorByDate.get(date) ?? 0) + 1)
      }
    }
  } catch {
    // best effort
  }
  for (const date of new Set([...legacyByDate.keys(), ...visitorByDate.keys()])) {
    // Official mark comes from the newcomer register when present; legacy
    // manual sheet counts are only a fallback for older records.
    const registered = visitorByDate.get(date) ?? 0
    const amount =
      registered > 0 ? registered : Math.max(legacyByDate.get(date) ?? 0, registered)
    for (let i = 0; i < amount; i += 1) newcomerDates.push(date)
  }
  if (newcomerDates.length === 0 && branchIds.length > 0) {
    try {
      const visitors = await readAll<VisitorRow>(
        event,
        scope,
        'visitors',
        { branch: { _in: branchIds } },
        ['visit_date'],
      )
      for (const visitor of visitors) newcomerDates.push(visitor.visit_date)
    } catch {
      // best effort
    }
  }
  const summary = summariseSessions(conferenceSessions)
  const anchor = anchorFromDates([
    ...conferenceSessions.map((s) => s.session_date),
    ...blessings.map((b) => b.service_date),
    ...newcomerDates,
  ])
  const trend = buildTrend(
    monthKeysEnding(anchor),
    conferenceSessions,
    blessings,
    newcomerDates,
  )
  return {
    avgAttendance: summary.avg,
    attendanceTotal: summary.total,
    frequency: summary.frequency,
    blessingsTotal: blessings.reduce(
      (sum, row) => sum + Number(row.total_count ?? row.count ?? 0),
      0,
    ),
    newcomersTotal: newcomerDates.length,
    hasRecordedAttendance: summary.frequency > 0,
    trend,
  }
}
