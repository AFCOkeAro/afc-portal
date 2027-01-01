import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { isEmailBlockedForSend } from './email-bounces'
import { buildChurchGrowthReport, type ChurchGrowthReport } from './church-growth'
import { sendTelegramTextToChatIds, telegramPortalLink } from './telegram-notify'

export interface GrowthDigestLeader {
  kind: 'area' | 'zone' | 'branch'
  unitId: string
  unitName: string
  scopeLabel: string
  branchIds: string[]
  leaderName: string
  personId: string
  chatId: string | null
  email: string | null
}

export interface GrowthDigestHierarchy {
  branches: Map<
    string,
    { id: string; name: string; zoneId: string | null; areaId: string | null }
  >
}

export interface GrowthDigestResult {
  dry?: boolean
  years: number[]
  recipients: number
  telegram_sent: number
  email_sent: number
  failed: Array<{ scope: string; channel: 'telegram' | 'email'; error: string }>
  previews?: Array<{ scope: string; leader: string; text: string }>
}

interface AreaRow {
  id: string
  name?: string | null
  overseer?: string | null
}
interface ZoneRow {
  id: string
  name?: string | null
  leader?: string | null
  area?: string | null
}
interface BranchRow {
  id: string
  name?: string | null
  zone?: string | null
  area?: string | null
  pastor?: string | null
}
interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  email?: string | null
  telegram_chat_id?: string | null
}
interface UserRow {
  id: string
  email?: string | null
  telegram_chat_id?: string | null
  person?: string | null
  member_person?: string | null
  status?: string | null
}
interface DigestRows {
  areas: AreaRow[]
  zones: ZoneRow[]
  branches: BranchRow[]
  users: UserRow[]
}
interface LeaderContact {
  personId: string
  chatId: string | null
  email: string | null
  name: string
}
interface DigestMessage {
  leader: GrowthDigestLeader
  subject: string
  text: string
  link: string
}
interface DeliveryResult {
  telegram_sent: number
  email_sent: number
  failed: GrowthDigestResult['failed']
}

function lagosYear(now: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
    }).format(now),
  )
}

/** Selected years, else the latest four complete calendar years. */
export function resolveGrowthDigestYears(input: Record<string, unknown>): number[] {
  const raw = input.years
  let parsed: number[] = []
  if (typeof raw === 'string') {
    parsed = raw.split(',').map((value) => Number(value.trim()))
  } else if (Array.isArray(raw)) {
    parsed = raw.map((value) => Number(value))
  }
  parsed = [
    ...new Set(
      parsed.filter((value) => Number.isInteger(value) && value >= 2000 && value <= 2100),
    ),
  ].sort((a, b) => a - b)
  if (parsed.length > 0) return parsed.slice(-6)
  const latest = lagosYear(new Date()) - 1
  return [latest - 3, latest - 2, latest - 1, latest]
}

function validChatId(value: string | null | undefined): string | null {
  const chat = String(value ?? '').trim()
  return /^-?\d{6,20}$/.test(chat) ? chat : null
}
function validEmail(value: string | null | undefined): string | null {
  const email = String(value ?? '').trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}
function unitScopeLabel(
  name: string | null | undefined,
  suffix: 'Area' | 'Zone',
): string {
  const clean = String(name ?? '').trim() || suffix
  return clean.toLowerCase().endsWith(suffix.toLowerCase()) ? clean : `${clean} ${suffix}`
}

function personName(person: PersonRow | undefined, fallback: string): string {
  if (!person) return fallback
  return (
    [person.preferred_name || person.first_name, person.last_name]
      .filter(Boolean)
      .join(' ')
      .trim() || fallback
  )
}
function chunkIds(ids: string[], size = 100): string[][] {
  const chunks: string[][] = []
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size))
  }
  return chunks
}

async function fetchPeopleByIds(
  event: H3Event,
  token: string,
  ids: string[],
): Promise<Map<string, PersonRow>> {
  const results = await Promise.all(
    chunkIds(ids).map((chunk) =>
      directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk } },
          fields: 'id,first_name,last_name,preferred_name,email,telegram_chat_id',
          limit: -1,
        },
      }).catch(() => ({ data: [] as PersonRow[] })),
    ),
  )
  const map = new Map<string, PersonRow>()
  for (const row of results.flatMap((result) => result.data ?? [])) {
    map.set(String(row.id), row)
  }
  return map
}

async function loadDigestRows(event: H3Event, token: string): Promise<DigestRows> {
  const [areasRes, zonesRes, branchesRes, usersRes] = await Promise.all([
    directusFetch<{ data: AreaRow[] }>(event, '/items/areas', {
      accessToken: token,
      query: { fields: 'id,name,overseer', limit: -1 },
    }).catch(() => ({ data: [] as AreaRow[] })),
    directusFetch<{ data: ZoneRow[] }>(event, '/items/zones', {
      accessToken: token,
      query: { fields: 'id,name,leader,area', limit: -1 },
    }).catch(() => ({ data: [] as ZoneRow[] })),
    directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
      accessToken: token,
      query: { fields: 'id,name,zone,area,pastor', limit: -1 },
    }).catch(() => ({ data: [] as BranchRow[] })),
    directusFetch<{ data: UserRow[] }>(event, '/users', {
      accessToken: token,
      query: {
        fields: 'id,email,telegram_chat_id,person,member_person,status',
        limit: -1,
      },
    }).catch(() => ({ data: [] as UserRow[] })),
  ])
  return {
    areas: areasRes.data ?? [],
    zones: zonesRes.data ?? [],
    branches: branchesRes.data ?? [],
    users: usersRes.data ?? [],
  }
}

function branchAreaId(branch: BranchRow, zoneById: Map<string, ZoneRow>): string | null {
  if (branch.area) return String(branch.area)
  const zone = branch.zone ? zoneById.get(String(branch.zone)) : null
  return zone?.area ? String(zone.area) : null
}

function buildHierarchy(
  branches: BranchRow[],
  zoneById: Map<string, ZoneRow>,
): GrowthDigestHierarchy {
  const hierarchy: GrowthDigestHierarchy = { branches: new Map() }
  for (const branch of branches) {
    hierarchy.branches.set(String(branch.id), {
      id: String(branch.id),
      name: String(branch.name ?? 'Branch'),
      zoneId: branch.zone ? String(branch.zone) : null,
      areaId: branchAreaId(branch, zoneById),
    })
  }
  return hierarchy
}

function buildContactResolver(
  people: Map<string, PersonRow>,
  users: UserRow[],
): (personId: string | null | undefined) => LeaderContact | null {
  const usersByPerson = new Map<string, UserRow>()
  for (const user of users) {
    if (user.status && !['active', 'published'].includes(String(user.status))) continue
    for (const personId of [user.person, user.member_person]) {
      if (personId && !usersByPerson.has(String(personId))) {
        usersByPerson.set(String(personId), user)
      }
    }
  }
  return (personId) => {
    if (!personId) return null
    const id = String(personId)
    const person = people.get(id)
    const user = usersByPerson.get(id)
    const chatId =
      validChatId(person?.telegram_chat_id) ?? validChatId(user?.telegram_chat_id)
    const email = validEmail(person?.email) ?? validEmail(user?.email)
    return { personId: id, chatId, email, name: personName(person, 'Leader') }
  }
}

function makeLeader(
  kind: GrowthDigestLeader['kind'],
  unitId: string,
  unitName: string,
  scopeLabel: string,
  branchIds: string[],
  personId: string | null | undefined,
  contactFor: (personId: string | null | undefined) => LeaderContact | null,
): GrowthDigestLeader | null {
  const contact = contactFor(personId)
  if (!contact || (!contact.chatId && !contact.email)) return null
  return {
    kind,
    unitId,
    unitName,
    scopeLabel,
    branchIds,
    leaderName: contact.name,
    personId: contact.personId,
    chatId: contact.chatId,
    email: contact.email,
  }
}

function areaLeaders(
  rows: DigestRows,
  hierarchy: GrowthDigestHierarchy,
  contactFor: (personId: string | null | undefined) => LeaderContact | null,
): GrowthDigestLeader[] {
  const leaders: GrowthDigestLeader[] = []
  for (const area of rows.areas) {
    const branchIds = [...hierarchy.branches.values()]
      .filter((branch) => branch.areaId === String(area.id))
      .map((branch) => branch.id)
    const leader = makeLeader(
      'area',
      String(area.id),
      String(area.name ?? 'Area'),
      unitScopeLabel(area.name, 'Area'),
      branchIds,
      area.overseer,
      contactFor,
    )
    if (leader) leaders.push(leader)
  }
  return leaders
}

function zoneLeaders(
  rows: DigestRows,
  hierarchy: GrowthDigestHierarchy,
  contactFor: (personId: string | null | undefined) => LeaderContact | null,
): GrowthDigestLeader[] {
  const leaders: GrowthDigestLeader[] = []
  for (const zone of rows.zones) {
    const branchIds = [...hierarchy.branches.values()]
      .filter((branch) => branch.zoneId === String(zone.id))
      .map((branch) => branch.id)
    const leader = makeLeader(
      'zone',
      String(zone.id),
      String(zone.name ?? 'Zone'),
      unitScopeLabel(zone.name, 'Zone'),
      branchIds,
      zone.leader,
      contactFor,
    )
    if (leader) leaders.push(leader)
  }
  return leaders
}

function branchLeaders(
  rows: DigestRows,
  contactFor: (personId: string | null | undefined) => LeaderContact | null,
): GrowthDigestLeader[] {
  const leaders: GrowthDigestLeader[] = []
  for (const branch of rows.branches) {
    const leader = makeLeader(
      'branch',
      String(branch.id),
      String(branch.name ?? 'Branch'),
      String(branch.name ?? 'Branch'),
      [String(branch.id)],
      branch.pastor,
      contactFor,
    )
    if (leader) leaders.push(leader)
  }
  return leaders
}

function buildLeaders(
  rows: DigestRows,
  hierarchy: GrowthDigestHierarchy,
  contactFor: (personId: string | null | undefined) => LeaderContact | null,
): GrowthDigestLeader[] {
  return [
    ...areaLeaders(rows, hierarchy, contactFor),
    ...zoneLeaders(rows, hierarchy, contactFor),
    ...branchLeaders(rows, contactFor),
  ]
}

export async function loadGrowthDigestLeaders(
  event: H3Event,
  token: string,
): Promise<{ leaders: GrowthDigestLeader[]; hierarchy: GrowthDigestHierarchy }> {
  const rows = await loadDigestRows(event, token)
  const zoneById = new Map(rows.zones.map((row) => [String(row.id), row]))
  const hierarchy = buildHierarchy(rows.branches, zoneById)
  const pointerIds = [
    ...new Set(
      [
        ...rows.areas.map((row) => row.overseer),
        ...rows.zones.map((row) => row.leader),
        ...rows.branches.map((row) => row.pastor),
      ]
        .filter((value): value is string => Boolean(value))
        .map(String),
    ),
  ]
  const people = await fetchPeopleByIds(event, token, pointerIds)
  const contactFor = buildContactResolver(people, rows.users)
  return { leaders: buildLeaders(rows, hierarchy, contactFor), hierarchy }
}

function adminScope(token: string): PortalScope {
  const now = new Date().toISOString()
  return {
    session: {
      user: {
        id: '00000000-0000-0000-0000-000000000000',
        email: 'growth-digest@afc.local',
        firstName: null,
        staffRole: 'super_admin',
        staffRoles: ['super_admin'],
        branchId: null,
        branchIds: [],
        departmentIds: [],
        personId: null,
        areaId: null,
        zoneId: null,
        zoneIds: [],
      },
      issuedAt: now,
      expiresAt: now,
    },
    role: 'super_admin',
    roles: ['super_admin'],
    isArea: true,
    branchIds: [],
    areaId: null,
    zoneIds: [],
    hiddenFields: {},
    token,
    customGrants: [],
    overrides: [],
    positionalAccess: null,
    positionalOnly: false,
  } as unknown as PortalScope
}

function fmtInt(value: number): string {
  return Math.round(value).toLocaleString('en-US')
}
function pctText(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'n/a'
  return `${value >= 0 ? '+' : ''}${value}%`
}
function simplePct(first: number, last: number): number | null {
  return first > 0 ? Math.round(((last - first) / first) * 1000) / 10 : null
}

interface MetricLine {
  label: string
  first: number
  last: number
  changePct: number | null
}

function scorecardMetrics(report: ChurchGrowthReport): MetricLine[] {
  const defs: Array<[string, string]> = [
    ['attendance', 'Attendance'],
    ['newcomers', 'Newcomers'],
    ['blessings', 'Blessings'],
    ['specialProgramAttendance', 'Special programme attendance'],
  ]
  return defs.map(([key, label]) => {
    const row = report.scorecard.find((entry) => entry.key === key)
    return {
      label,
      first: row?.first ?? 0,
      last: row?.last ?? 0,
      changePct: row?.changePct ?? null,
    }
  })
}

function branchMetrics(
  branch: ChurchGrowthReport['branches'][number],
  years: number[],
): MetricLine[] {
  const first = branch.byYear[String(years[0])]
  const last = branch.byYear[String(years[years.length - 1])]
  const specialFirst = first?.specialProgramAttendance ?? 0
  const specialLast = last?.specialProgramAttendance ?? 0
  return [
    {
      label: 'Attendance',
      first: first?.attendance ?? 0,
      last: last?.attendance ?? 0,
      changePct: branch.attendance.changePct,
    },
    {
      label: 'Newcomers',
      first: first?.newcomers ?? 0,
      last: last?.newcomers ?? 0,
      changePct: branch.newcomers.changePct,
    },
    {
      label: 'Blessings',
      first: first?.blessings ?? 0,
      last: last?.blessings ?? 0,
      changePct: branch.blessings.changePct,
    },
    {
      label: 'Special programme attendance',
      first: specialFirst,
      last: specialLast,
      changePct: simplePct(specialFirst, specialLast),
    },
  ]
}

function targetLineForBranch(
  branch: ChurchGrowthReport['branches'][number],
  latestYear: number,
): string {
  const row = branch.targetsByYear[String(latestYear)]
  if (!row) return `Targets ${latestYear}: not set`
  const parts = [
    `Attendance ${fmtInt(row.attendance_actual)}/${fmtInt(row.attendance_target)} (${row.attendance_pct ?? 'n/a'}%)`,
    `Newcomers ${fmtInt(row.newcomers_actual)}/${fmtInt(row.newcomers_target)} (${row.newcomers_pct ?? 'n/a'}%)`,
    `Blessings ${fmtInt(row.blessings_actual)}/${fmtInt(row.blessings_target)} (${row.blessings_pct ?? 'n/a'}%)`,
    `Special programme attendance ${fmtInt(row.special_program_attendance_actual)}/${fmtInt(row.special_program_attendance_target)} (${row.special_program_attendance_pct ?? 'n/a'}%)`,
  ]
  return `Targets ${latestYear}: ${parts.join(' · ')}`
}

function targetLinesForScope(report: ChurchGrowthReport, latestYear: number): string[] {
  const rows = report.targetComparisons.filter((row) => row.year === latestYear)
  if (rows.length === 0) return [`No branch targets set for ${latestYear}.`]
  const count = (status: string) => rows.filter((row) => row.status === status).length
  const behind = rows
    .filter((row) => row.status === 'below' || row.status === 'near')
    .sort((a, b) => (a.achievement_pct ?? 0) - (b.achievement_pct ?? 0))
    .slice(0, 3)
    .map((row) => `${row.branchName} (${row.achievement_pct ?? 0}%)`)
  return [
    `Branch targets ${latestYear}: ${count('met')} met · ${count('near')} near · ${count('below')} below${behind.length ? ` · Focus: ${behind.join(', ')}` : ''}`,
  ]
}

function reportHighlights(report: ChurchGrowthReport): string[] {
  const topBranches = report.branches
    .filter((row) => row.attendance.last > 0)
    .slice(0, 3)
    .map(
      (row) =>
        `${row.branchName} (${fmtInt(row.attendance.last)}, ${pctText(row.attendance.changePct)})`,
    )
  const declining = report.services
    .filter((row) => row.last > 0 && row.changePct !== null && row.changePct < 0)
    .sort((a, b) => (a.changePct ?? 0) - (b.changePct ?? 0))
    .slice(0, 3)
    .map((row) => `${row.label} (${pctText(row.changePct)})`)
  const programme = report.programmes[0]
  const lines = [
    `Top branches: ${topBranches.length ? topBranches.join('; ') : 'no branch data'}`,
    `Declining services: ${declining.length ? declining.join('; ') : 'none'}`,
  ]
  if (programme) {
    lines.push(
      `Special programmes: ${programme.label} led with ${fmtInt(programme.last)} attendance (${pctText(programme.changePct)})`,
    )
  }
  return lines
}

function formatDigestText(input: {
  event: H3Event
  scopeLabel: string
  years: number[]
  metrics: MetricLine[]
  branch?: ChurchGrowthReport['branches'][number]
  report?: ChurchGrowthReport
  linkPath: string
}): string {
  const { event, scopeLabel, years, metrics, branch, report, linkPath } = input
  const latestYear = years[years.length - 1] ?? 0
  const firstYear = years[0] ?? 0
  const lines = [
    `Church Growth Digest — ${scopeLabel}`,
    `Years: ${years.join('–')} · Latest: ${latestYear}`,
    '',
    ...metrics.map(
      (metric) =>
        `${metric.label}: ${fmtInt(metric.last)} (${pctText(metric.changePct)} vs ${fmtInt(metric.first)} in ${firstYear})`,
    ),
  ]
  if (branch) {
    lines.push('', `Branch rank in ${latestYear}: #${branch.rankLastYear}`)
    lines.push('', targetLineForBranch(branch, latestYear))
  }
  if (report) {
    lines.push('', ...reportHighlights(report))
    lines.push('', ...targetLinesForScope(report, latestYear))
  }
  lines.push('', `Open report: ${telegramPortalLink(event, linkPath)}`)
  return lines.join('\n')
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function sendDigestEmail(
  event: H3Event,
  recipient: string,
  subject: string,
  text: string,
  link: string,
): Promise<{ ok: boolean; error?: string }> {
  const host = String(process.env.NUXT_SMTP_HOST ?? '')
  const port = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const user = String(process.env.NUXT_SMTP_USER ?? '')
  const password = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!host || !user || !password) return { ok: false, error: 'smtp_not_configured' }
  try {
    const nodemailer = await import('nodemailer')
    const transporter = nodemailer.default.createTransport({
      host,
      port,
      secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
      auth: { user, pass: password },
    })
    const from = String(
      process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
    )
    await transporter.sendMail({
      from,
      to: recipient,
      subject,
      text,
      html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111;max-width:680px;margin:0 auto"><pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${escapeHtml(text)}</pre><p><a href="${escapeHtml(link)}">Open the growth report</a></p></div>`,
    })
    return { ok: true }
  } catch (cause) {
    return {
      ok: false,
      error: cause instanceof Error ? cause.message : 'email_send_failed',
    }
  }
}

function branchAllowedForScope(
  meta: { zoneId: string | null; areaId: string | null },
  id: string,
  filters: { area: string | null; zone: string | null; branch: string | null },
  scope?: PortalScope,
): boolean {
  if (filters.area && meta.areaId !== filters.area) return false
  if (filters.zone && meta.zoneId !== filters.zone) return false
  if (filters.branch && id !== filters.branch) return false
  if (!scope) return true
  if (scope.isArea) {
    return !(
      scope.areaId &&
      !scope.roles.includes('super_admin') &&
      meta.areaId !== scope.areaId
    )
  }
  return scope.branchIds.includes(id)
}

function selectLeaders(
  leaders: GrowthDigestLeader[],
  hierarchy: GrowthDigestHierarchy,
  filters: { area: string | null; zone: string | null; branch: string | null },
  scope?: PortalScope,
): GrowthDigestLeader[] {
  const allowed = new Set<string>()
  for (const [id, meta] of hierarchy.branches) {
    if (branchAllowedForScope(meta, id, filters, scope)) allowed.add(id)
  }
  return leaders.filter(
    (leader) =>
      leader.branchIds.length > 0 && leader.branchIds.every((id) => allowed.has(id)),
  )
}

function branchDigestMessage(
  event: H3Event,
  leader: GrowthDigestLeader,
  years: number[],
  fullReport: ChurchGrowthReport,
): DigestMessage | null {
  if (leader.kind !== 'branch') return null
  const branch = fullReport.branches.find((row) => row.branchId === leader.unitId)
  if (!branch) return null
  const params = new URLSearchParams({ branch: leader.unitId, years: years.join(',') })
  const linkPath = `/reports/church-growth?${params.toString()}`
  const latestYear = years[years.length - 1] ?? ''
  return {
    leader,
    subject: `Church growth digest — ${leader.scopeLabel} (${latestYear})`,
    text: formatDigestText({
      event,
      scopeLabel: leader.scopeLabel,
      years,
      metrics: branchMetrics(branch, years),
      branch,
      linkPath,
    }),
    link: telegramPortalLink(event, linkPath),
  }
}

async function loadScopedReport(
  event: H3Event,
  admin: PortalScope,
  leader: GrowthDigestLeader,
  years: number[],
  cache: Map<string, ChurchGrowthReport>,
): Promise<ChurchGrowthReport> {
  const key = `${leader.kind}:${leader.unitId}`
  const cached = cache.get(key)
  if (cached) return cached
  const report = await buildChurchGrowthReport(event, admin, {
    years: years.join(','),
    [leader.kind]: leader.unitId,
  })
  cache.set(key, report)
  return report
}

async function preloadScopedReports(
  event: H3Event,
  admin: PortalScope,
  leaders: GrowthDigestLeader[],
  years: number[],
  cache: Map<string, ChurchGrowthReport>,
  index = 0,
): Promise<void> {
  if (index >= leaders.length) return
  const leader = leaders[index]
  if (!leader) return
  if (leader.kind !== 'branch') {
    await loadScopedReport(event, admin, leader, years, cache)
  }
  await preloadScopedReports(event, admin, leaders, years, cache, index + 1)
}

function scopedDigestMessage(
  event: H3Event,
  leader: GrowthDigestLeader,
  years: number[],
  cache: Map<string, ChurchGrowthReport>,
): DigestMessage | null {
  const report = cache.get(`${leader.kind}:${leader.unitId}`)
  if (!report) return null
  const params = new URLSearchParams({
    [leader.kind]: leader.unitId,
    years: years.join(','),
  })
  const linkPath = `/reports/church-growth?${params.toString()}`
  const latestYear = years[years.length - 1] ?? ''
  return {
    leader,
    subject: `Church growth digest — ${leader.scopeLabel} (${latestYear})`,
    text: formatDigestText({
      event,
      scopeLabel: leader.scopeLabel,
      years,
      metrics: scorecardMetrics(report),
      report,
      linkPath,
    }),
    link: telegramPortalLink(event, linkPath),
  }
}

async function buildDigestMessages(
  event: H3Event,
  leaders: GrowthDigestLeader[],
  years: number[],
  admin: PortalScope,
): Promise<DigestMessage[]> {
  const fullReport = await buildChurchGrowthReport(event, admin, {
    years: years.join(','),
  })
  const cache = new Map<string, ChurchGrowthReport>()
  await preloadScopedReports(event, admin, leaders, years, cache)
  const messages: DigestMessage[] = []
  for (const leader of leaders) {
    const message =
      leader.kind === 'branch'
        ? branchDigestMessage(event, leader, years, fullReport)
        : scopedDigestMessage(event, leader, years, cache)
    if (message) messages.push(message)
  }
  return messages
}

async function deliverTelegram(
  event: H3Event,
  leader: GrowthDigestLeader,
  text: string,
  result: DeliveryResult,
): Promise<void> {
  if (!leader.chatId) return
  const sent = await sendTelegramTextToChatIds(event, [leader.chatId], text).catch(
    () => [] as string[],
  )
  if (sent.length > 0) result.telegram_sent += 1
  else
    result.failed.push({
      scope: leader.scopeLabel,
      channel: 'telegram',
      error: 'send_failed_or_not_configured',
    })
}

async function deliverEmail(
  event: H3Event,
  message: DigestMessage,
  result: DeliveryResult,
): Promise<void> {
  const email = message.leader.email
  if (!email) return
  const blocked = await isEmailBlockedForSend(event, email).catch(() => ({
    blocked: false,
  }))
  if (blocked.blocked) {
    result.failed.push({
      scope: message.leader.scopeLabel,
      channel: 'email',
      error: 'email_suppressed',
    })
    return
  }
  const sent = await sendDigestEmail(
    event,
    email,
    message.subject,
    message.text,
    message.link,
  )
  if (sent.ok) result.email_sent += 1
  else
    result.failed.push({
      scope: message.leader.scopeLabel,
      channel: 'email',
      error: sent.error ?? 'email_send_failed',
    })
}

async function deliverMessage(
  event: H3Event,
  message: DigestMessage,
  result: DeliveryResult,
): Promise<void> {
  await deliverTelegram(event, message.leader, message.text, result)
  await deliverEmail(event, message, result)
}

async function deliverAll(
  event: H3Event,
  messages: DigestMessage[],
  result: DeliveryResult,
  index = 0,
): Promise<void> {
  if (index >= messages.length) return
  const batch = messages.slice(index, index + 8)
  await Promise.all(batch.map((message) => deliverMessage(event, message, result)))
  await deliverAll(event, messages, result, index + 8)
}

export async function sendGrowthDigest(
  event: H3Event,
  options: {
    years: number[]
    token?: string
    scope?: PortalScope
    filters?: Record<string, unknown>
    dry?: boolean
  },
): Promise<GrowthDigestResult> {
  const years = [...options.years].sort((a, b) => a - b)
  const token = options.token ?? (await directusAdminToken(event))
  const { leaders, hierarchy } = await loadGrowthDigestLeaders(event, token)
  const filterValue = (key: string) => {
    const value = options.filters?.[key]
    return typeof value === 'string' && value.trim() ? value.trim() : null
  }
  const filters = {
    area: filterValue('area'),
    zone: filterValue('zone'),
    branch: filterValue('branch'),
  }
  const selected = selectLeaders(leaders, hierarchy, filters, options.scope)
  const messages = await buildDigestMessages(event, selected, years, adminScope(token))
  if (options.dry) {
    return {
      dry: true,
      years,
      recipients: messages.length,
      telegram_sent: 0,
      email_sent: 0,
      failed: [],
      previews: messages.slice(0, 5).map((message) => ({
        scope: message.leader.scopeLabel,
        leader: message.leader.leaderName,
        text: message.text,
      })),
    }
  }
  const result: DeliveryResult = {
    telegram_sent: 0,
    email_sent: 0,
    failed: [],
  }
  await deliverAll(event, messages, result)
  return {
    years,
    recipients: messages.length,
    telegram_sent: result.telegram_sent,
    email_sent: result.email_sent,
    failed: result.failed,
  }
}
