/**
 * Pastor report builder (Dec 2026): upcoming birthdays + wedding
 * anniversaries with a celebration prompt, plus year-to-date church
 * numbers (average attendance, blessings, visitors).
 *
 * Scheduled sends go through POST /api/cron/pastor-report (loopback/secret,
 * same gate as the event-reminder cron) and out over the Telegram transport
 * in telegram.ts — one personal chat per pastor. This module only builds
 * text; it never sends and never reads with a user session. All reads use
 * the server token (the cron has no staff session), and every section is
 * fail-soft: a refused read degrades that section to "unavailable", never
 * to a failed report.
 *
 * Celebration projection reuses the owned recurring rules
 * (`recurringDates`/`turningAge` from people-celebrations.ts — the same
 * helpers the celebrations feed projects with), so the report can never
 * disagree with the portal about whose birthday is when. Birth years are
 * never rendered: turning age only, per the celebrations privacy rule.
 */
import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { recurringDates, turningAge } from './people-celebrations'

export type PastorReportKind = 'daily' | 'weekly'

export interface CelebrationLine {
  date: string
  title: string
  turning: number | null
  kind: 'birthday' | 'anniversary'
  branchId: string | null
  branchName?: string | null
}

export interface UpcomingEventLine {
  date: string
  startAt: string
  title: string
  location: string | null
  branchName: string | null
}

export interface PastorReportData {
  kind: PastorReportKind
  today: string
  from: string
  to: string
  birthdays: CelebrationLine[]
  anniversaries: CelebrationLine[]
  events: UpcomingEventLine[]
  /** Average headcount per service day, year to date (all sessions). */
  avgAttendance: number | null
  attendanceDays: number
  blessingsYtd: number | null
  visitorsYtd: number | null
  scopeLabel?: string | null
}

function lagosToday(now: Date): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
}

function addDaysISO(iso: string, days: number): string {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number)
  const rolled = new Date(Date.UTC(y, m - 1, d + days))
  return rolled.toISOString().slice(0, 10)
}

function personName(row: Record<string, unknown>): string {
  const preferred = String(row.preferred_name ?? '').trim()
  const full =
    `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim()
  return preferred || full || 'Member'
}

async function fetchAll<T>(
  event: H3Event,
  token: string,
  path: string,
  query: Record<string, unknown>,
): Promise<T[]> {
  const pageSize = 500
  const out: T[] = []
  for (let page = 1; page <= 20; page++) {
    const res = await directusFetch<{ data: T[]; meta?: { total?: number } }>(
      event,
      path,
      {
        accessToken: token,
        query: { ...query, page, limit: pageSize },
      },
    )
    const rows = res.data ?? []
    out.push(...rows)
    if (rows.length < pageSize) break
    const total = res.meta?.total
    if (typeof total === 'number' && out.length >= total) break
  }
  return out
}

/** Birthdays in [from,to] from the people register (server token read). */
async function youthPersonIds(
  event: H3Event,
  token: string,
  branchIds: string[] | null,
): Promise<Set<string>> {
  const rows = await fetchAll<Record<string, unknown>>(
    event,
    token,
    '/items/youth_profiles',
    {
      filter: branchIds ? { branch: { _in: branchIds } } : undefined,
      fields: 'person',
    },
  ).catch(() => [] as Array<Record<string, unknown>>)
  return new Set(
    rows
      .map((row) => (row.person ? String(row.person) : ''))
      .filter((id) => id.length > 0),
  )
}

export async function collectReportBirthdays(
  event: H3Event,
  token: string,
  from: string,
  to: string,
  branchIds: string[] | null = null,
  youthOnly = false,
): Promise<CelebrationLine[]> {
  if (branchIds && branchIds.length === 0) return []
  const youthIds = youthOnly ? await youthPersonIds(event, token, branchIds) : null
  if (youthOnly && (!youthIds || youthIds.size === 0)) return []
  const people = await fetchAll<Record<string, unknown>>(event, token, '/items/people', {
    filter: {
      _and: [
        { status: { _eq: 'active' } },
        { date_of_birth: { _nnull: true } },
        ...(branchIds ? [{ branch: { _in: branchIds } }] : []),
        ...(youthIds ? [{ id: { _in: [...youthIds] } }] : []),
      ],
    },
    fields: 'id,first_name,last_name,preferred_name,date_of_birth,branch',
  })
  const lines: CelebrationLine[] = []
  for (const row of people) {
    const raw = String(row.date_of_birth ?? '')
    const month = Number(raw.slice(5, 7))
    const day = Number(raw.slice(8, 10))
    const year = Number(raw.slice(0, 4))
    if (!Number.isFinite(month) || !Number.isFinite(day)) continue
    for (const iso of recurringDates(month, day, from, to)) {
      lines.push({
        date: iso,
        title: `${personName(row)}'s birthday`,
        turning: turningAge(year, iso),
        kind: 'birthday',
        branchId: row.branch ? String(row.branch) : null,
      })
    }
  }
  return lines.sort(
    (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title),
  )
}

/** Wedding anniversaries in [from,to] from marriage cases + households. */
export async function collectReportAnniversaries(
  event: H3Event,
  token: string,
  from: string,
  to: string,
  branchIds: string[] | null = null,
  youthOnly = false,
): Promise<CelebrationLine[]> {
  const lines: CelebrationLine[] = []
  if (branchIds && branchIds.length === 0) return lines
  const youthIds = youthOnly ? await youthPersonIds(event, token, branchIds) : null
  if (youthOnly && (!youthIds || youthIds.size === 0)) return lines
  const cases = await fetchAll<Record<string, unknown>>(
    event,
    token,
    '/items/marriage_cases',
    {
      filter: {
        _and: [
          { wedding_date: { _nnull: true } },
          ...(branchIds ? [{ branch: { _in: branchIds } }] : []),
        ],
      },
      fields: 'id,brother_person,sister_person,wedding_date,branch',
      meta: 'filter_count',
    },
  )
    .then((rows) =>
      youthOnly && youthIds
        ? rows.filter(
            (row) =>
              (row.brother_person && youthIds.has(String(row.brother_person))) ||
              (row.sister_person && youthIds.has(String(row.sister_person))),
          )
        : rows,
    )
    .catch(() => [] as Array<Record<string, unknown>>)
  const nameById = new Map<string, string>()
  const peopleNeeded = new Set<string>()
  for (const row of cases) {
    if (row.brother_person) peopleNeeded.add(String(row.brother_person))
    if (row.sister_person) peopleNeeded.add(String(row.sister_person))
  }
  if (peopleNeeded.size > 0) {
    const people = await fetchAll<Record<string, unknown>>(
      event,
      token,
      '/items/people',
      {
        filter: { id: { _in: [...peopleNeeded] } },
        fields: 'id,first_name,last_name,preferred_name',
      },
    ).catch(() => [] as Array<Record<string, unknown>>)
    for (const person of people) nameById.set(String(person.id), personName(person))
  }
  for (const row of cases) {
    const raw = String(row.wedding_date ?? '')
    const month = Number(raw.slice(5, 7))
    const day = Number(raw.slice(8, 10))
    const year = Number(raw.slice(0, 4))
    if (!Number.isFinite(month) || !Number.isFinite(day)) continue
    const a = row.brother_person ? nameById.get(String(row.brother_person)) : null
    const b = row.sister_person ? nameById.get(String(row.sister_person)) : null
    const title = a && b ? `${a} & ${b} anniversary` : 'Wedding anniversary'
    for (const iso of recurringDates(month, day, from, to)) {
      lines.push({
        date: iso,
        title,
        turning: turningAge(year, iso),
        kind: 'anniversary',
        branchId: row.branch ? String(row.branch) : null,
      })
    }
  }
  const households = youthOnly
    ? []
    : await fetchAll<Record<string, unknown>>(event, token, '/items/households', {
        filter: {
          _and: [
            { wedding_date: { _nnull: true } },
            ...(branchIds ? [{ branch: { _in: branchIds } }] : []),
          ],
        },
        fields: 'id,name,wedding_date,branch',
        meta: 'filter_count',
      }).catch(() => [] as Array<Record<string, unknown>>)
  for (const row of households) {
    const raw = String(row.wedding_date ?? '')
    const month = Number(raw.slice(5, 7))
    const day = Number(raw.slice(8, 10))
    const year = Number(raw.slice(0, 4))
    if (!Number.isFinite(month) || !Number.isFinite(day)) continue
    const title = `${String(row.name ?? 'Household')} wedding anniversary`
    for (const iso of recurringDates(month, day, from, to)) {
      lines.push({
        date: iso,
        title,
        turning: turningAge(year, iso),
        kind: 'anniversary',
        branchId: row.branch ? String(row.branch) : null,
      })
    }
  }
  return lines.sort(
    (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title),
  )
}

/**
 * Trailing-12-months window (not calendar YTD): the imported worship
 * history ends in 2025, so a calendar-year read in early 2026 would show
 * near-zero and mislead. The label in the rendered report says
 * "Last 12 months" so the window is never implicit.
 */
function trailing12mStart(iso: string): string {
  return addDaysISO(iso, -364)
}

/** YTD stats, each fail-soft to null (rendered as "unavailable"). */
export async function collectYtdStats(
  event: H3Event,
  token: string,
  today: string,
  branchIds: string[] | null = null,
  youthOnly = false,
): Promise<{
  avgAttendance: number | null
  attendanceDays: number
  blessingsYtd: number | null
  visitorsYtd: number | null
}> {
  const from = trailing12mStart(today)
  let avgAttendance: number | null = null
  let attendanceDays = 0
  if (branchIds && branchIds.length === 0) {
    return {
      avgAttendance: null,
      attendanceDays: 0,
      blessingsYtd: 0,
      visitorsYtd: 0,
    }
  }
  try {
    const sessions = await fetchAll<Record<string, unknown>>(
      event,
      token,
      '/items/attendance_sessions',
      {
        filter: {
          _and: [
            { session_date: { _gte: from } },
            { session_date: { _lte: today } },
            ...(branchIds ? [{ branch: { _in: branchIds } }] : []),
            ...(youthOnly ? [{ session_type: { _eq: 'youth_service' } }] : []),
          ],
        },
        fields: 'session_date,headcount_total',
        meta: 'filter_count',
      },
    )
    const byDay = new Map<string, number>()
    for (const row of sessions) {
      const day = String(row.session_date ?? '').slice(0, 10)
      if (!day) continue
      byDay.set(day, (byDay.get(day) ?? 0) + Number(row.headcount_total ?? 0))
    }
    attendanceDays = byDay.size
    if (attendanceDays > 0) {
      const total = [...byDay.values()].reduce((sum, v) => sum + v, 0)
      avgAttendance = Math.round((total / attendanceDays) * 10) / 10
    }
  } catch {
    avgAttendance = null
  }
  let blessingsYtd: number | null = null
  if (!youthOnly)
    try {
      const rows = await fetchAll<Record<string, unknown>>(
        event,
        token,
        '/items/blessings',
        {
          filter: {
            _and: [
              { service_date: { _gte: from } },
              ...(branchIds ? [{ branch: { _in: branchIds } }] : []),
            ],
          },
          fields: 'count',
          meta: 'filter_count',
        },
      )
      blessingsYtd = rows.reduce((sum, row) => sum + Number(row.count ?? 0), 0)
    } catch {
      blessingsYtd = null
    }
  let visitorsYtd: number | null = null
  if (!youthOnly)
    try {
      const res = await directusFetch<{ data: Array<{ count?: unknown }> }>(
        event,
        '/items/visitors',
        {
          accessToken: token,
          query: {
            aggregate: { count: '*' },
            filter: {
              _and: [
                { created_at: { _gte: `${from}T00:00:00Z` } },
                ...(branchIds ? [{ branch: { _in: branchIds } }] : []),
              ],
            },
          },
        },
      )
      const counted = Number(res.data?.[0]?.count ?? 0)
      visitorsYtd = Number.isFinite(counted) ? counted : null
    } catch {
      visitorsYtd = null
    }
  return { avgAttendance, attendanceDays, blessingsYtd, visitorsYtd }
}

/** Published events in the next 7 days, scoped to the recipient's branches. */
export async function collectUpcomingEvents(
  event: H3Event,
  token: string,
  now: Date,
  branchIds: string[] | null = null,
  branchNames?: Map<string, string>,
  youthOnly = false,
): Promise<UpcomingEventLine[]> {
  const today = lagosToday(now)
  const endDay = addDaysISO(today, 7)
  if (branchIds && branchIds.length === 0) return []
  const nowIso = now.toISOString()
  const endIso = `${endDay}T23:59:59.999Z`
  try {
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/events',
      {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { status: { _eq: 'published' } },
              { start_at: { _gte: nowIso, _lte: endIso } },
              ...(youthOnly
                ? [
                    {
                      _or: [
                        { audience: { _eq: 'youth' } },
                        { event_type: { _eq: 'youth' } },
                      ],
                    },
                  ]
                : []),
              ...(branchIds
                ? [
                    {
                      _or: [{ branch: { _in: branchIds } }, { branch: { _null: true } }],
                    },
                  ]
                : []),
            ],
          },
          fields: 'id,title,start_at,location,address,branch,event_type',
          sort: 'start_at',
          limit: 25,
        },
      },
    )
    return (res.data ?? []).map((row) => {
      const startAt = String(row.start_at ?? '')
      const branchId = row.branch ? String(row.branch) : null
      return {
        date: startAt.slice(0, 10),
        startAt,
        title: String(row.title ?? 'Untitled event'),
        location:
          (row.location as string | null) ?? (row.address as string | null) ?? null,
        branchName: branchId ? (branchNames?.get(branchId) ?? null) : 'All branches',
      }
    })
  } catch {
    return []
  }
}

export async function buildPastorReport(
  event: H3Event,
  token: string,
  kind: PastorReportKind,
  now: Date = new Date(),
  scope: { branchIds?: string[] | null; label?: string | null; youthOnly?: boolean } = {},
): Promise<PastorReportData> {
  const today = lagosToday(now)
  const from = today
  const to = kind === 'weekly' ? addDaysISO(today, 6) : today
  const branchIds = scope.branchIds ?? null
  const branchesRes = await directusFetch<{
    data: Array<{ id: string; name: string }>
  }>(event, '/items/branches', {
    accessToken: token,
    query: { fields: 'id,name', limit: -1 },
  }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
  const branchNames = new Map(
    (branchesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
  )
  const youthOnly = scope.youthOnly === true
  const [birthdaysRaw, anniversariesRaw, stats, events] = await Promise.all([
    collectReportBirthdays(event, token, from, to, branchIds, youthOnly).catch(() => []),
    collectReportAnniversaries(event, token, from, to, branchIds, youthOnly).catch(
      () => [],
    ),
    collectYtdStats(event, token, today, branchIds, youthOnly),
    collectUpcomingEvents(event, token, now, branchIds, branchNames, youthOnly),
  ])
  const withBranch = (lines: CelebrationLine[]): CelebrationLine[] =>
    lines.map((line) => ({
      ...line,
      branchName: line.branchId ? (branchNames.get(line.branchId) ?? null) : null,
    }))
  return {
    kind,
    today,
    from,
    to,
    birthdays: withBranch(birthdaysRaw),
    anniversaries: withBranch(anniversariesRaw),
    events,
    ...stats,
    scopeLabel: scope.label
      ? `${scope.label}${youthOnly ? ' · Youth only' : ''}`
      : youthOnly
        ? 'Youth only'
        : null,
  }
}

function fmtDay(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Lagos',
  })
}

function escapeTelegramHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function telegramBold(value: string): string {
  return `<b>${escapeTelegramHtml(value)}</b>`
}

function celebrationBlock(
  title: string,
  lines: CelebrationLine[],
  emptyText: string,
): string {
  if (lines.length === 0) {
    return `${telegramBold(title)}\n${escapeTelegramHtml(emptyText)}`
  }
  const shown = lines.map((line) => {
    const turning =
      line.turning !== null && line.turning !== undefined
        ? line.kind === 'birthday'
          ? ` (turns ${line.turning})`
          : ` (${line.turning} year${line.turning === 1 ? '' : 's'})`
        : ''
    const branch = line.branchName ? ` · ${escapeTelegramHtml(line.branchName)}` : ''
    return `• ${fmtDay(line.date)} — ${escapeTelegramHtml(`${line.title}${turning}`)}${branch}`
  })
  return [telegramBold(`${title} (${lines.length})`), ...shown].join('\n')
}

function fmtEventTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Lagos',
  })
}

function upcomingEventsBlock(events: UpcomingEventLine[]): string {
  const heading = telegramBold('📅 Upcoming events (next 7 days)')
  if (events.length === 0) {
    return `${heading}\nNo events scheduled in the next 7 days.`
  }
  const shown = events.map((event) => {
    const meta = [event.location, event.branchName].filter(Boolean).join(' · ')
    return `• ${fmtEventTime(event.startAt)} — ${escapeTelegramHtml(event.title)}${meta ? ` (${escapeTelegramHtml(meta)})` : ''}`
  })
  return [heading, ...shown].join('\n')
}

/** Telegram report text — HTML headings for bold rendering (also used by dry-run preview). */
export function renderPastorReport(report: PastorReportData): string {
  const weekly = report.kind === 'weekly'
  const head = telegramBold(
    weekly
      ? `🙏 Weekly celebrations — ${fmtDay(report.from)} to ${fmtDay(report.to)}`
      : `🙏 Today's celebrations — ${fmtDay(report.today)}`,
  )
  const scopeLine = report.scopeLabel
    ? `📍 ${escapeTelegramHtml(report.scopeLabel)}`
    : null
  const stats = [
    `Average attendance (last 12 months, per service day): ${
      report.avgAttendance === null
        ? 'unavailable'
        : `${report.avgAttendance} over ${report.attendanceDays} service days`
    }`,
    `Blessings recorded (last 12 months): ${report.blessingsYtd === null ? 'unavailable' : report.blessingsYtd}`,
    `First-time visitors (last 12 months): ${report.visitorsYtd === null ? 'unavailable' : report.visitorsYtd}`,
  ]
  const totalCelebrations = report.birthdays.length + report.anniversaries.length
  const prompt =
    totalCelebrations > 0
      ? weekly
        ? 'Please celebrate with them this week — a call, a prayer or a visit means a lot. 🎉'
        : 'Please wish them well today — a call or a prayer means a lot. 🎉'
      : 'No celebrations in this window — thank God for the church family.'
  return [
    head,
    ...(scopeLine ? [scopeLine] : []),
    '',
    celebrationBlock(
      '🎂 Birthdays',
      report.birthdays,
      weekly ? 'None in the next 7 days.' : 'None today.',
    ),
    '',
    celebrationBlock(
      '❤️ Wedding anniversaries',
      report.anniversaries,
      weekly ? 'None in the next 7 days.' : 'None today.',
    ),
    '',
    upcomingEventsBlock(report.events ?? []),
    '',
    prompt,
    '',
    telegramBold('📊 Last 12 months'),
    ...stats,
    '',
    '— Apostolic Faith Church, Lagos North (portal pastor report)',
  ].join('\n')
}
