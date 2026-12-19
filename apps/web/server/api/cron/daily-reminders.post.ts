import type { H3Event } from 'h3'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import { notifyBranchSubmission, telegramPortalLink } from '../../utils/telegram-notify'

function isLoopback(event: H3Event): boolean {
  const address = event.node.req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function lagosToday(now: Date): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
}

function lastSundayIso(dateIso: string): string {
  const date = new Date(`${dateIso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - date.getUTCDay())
  return date.toISOString().slice(0, 10)
}

function previousMonthStart(dateIso: string): string {
  const [year = 0, month = 1] = dateIso.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, 1))
  date.setUTCMonth(date.getUTCMonth() - 1)
  return date.toISOString().slice(0, 10)
}

function monthLabel(dateIso: string): string {
  const date = new Date(`${dateIso}T12:00:00Z`)
  return Number.isNaN(date.getTime())
    ? dateIso.slice(0, 7)
    : date.toLocaleDateString('en-NG', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })
}

function previousQuarter(dateIso: string): string {
  const year = Number(dateIso.slice(0, 4))
  const month = Number(dateIso.slice(5, 7))
  const quarter = Math.floor((month - 1) / 3)
  if (quarter === 0) return `${year - 1}-Q4`
  return `${year}-Q${quarter}`
}

interface BranchRow {
  id: string
  name?: string | null
}

interface Reminder {
  branchId: string
  branchName: string
  kind: 'attendance' | 'youth_report' | 'quarterly_report'
  title: string
  lines: string[]
  path: string
}

async function submittedBranches(
  event: H3Event,
  token: string,
  path: string,
  filter: Record<string, unknown>,
): Promise<Set<string>> {
  const res = await directusFetch<{ data: Array<{ branch?: string | null }> }>(
    event,
    path,
    {
      accessToken: token,
      query: { filter, fields: 'branch', limit: -1 },
    },
  ).catch(() => ({ data: [] as Array<{ branch?: string | null }> }))
  return new Set(
    (res.data ?? []).map((row) => (row.branch ? String(row.branch) : '')).filter(Boolean),
  )
}

/**
 * POST /api/cron/daily-reminders?dry=1&date=YYYY-MM-DD
 *
 * Daily digest of due attendance and reports, sent over Telegram to the
 * branch pastor and zonal leaders. The host cron calls this through
 * container localhost (or with the shared cron secret).
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const secret = String(config.cronSecret ?? '').trim()
  const supplied = String(getHeader(event, 'x-afc-cron-secret') ?? '').trim()
  if (!isLoopback(event) && (!secret || supplied !== secret)) {
    throw createError({ statusCode: 403, statusMessage: 'Cron access only' })
  }
  const token = String(config.directusServerToken ?? '')
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The reminder store is not configured',
      data: { code: 'directus_not_configured' },
    })
  }
  const rawDate = String(getQuery(event).date ?? '')
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : lagosToday(new Date())
  const dry = String(getQuery(event).dry ?? '') === '1'
  const day = new Date(`${date}T12:00:00Z`)
  const weekday = day.getUTCDay()
  const dayOfMonth = Number(date.slice(8, 10))
  const month = Number(date.slice(5, 7))

  const branchesRes = await directusFetch<{ data: BranchRow[] }>(
    event,
    '/items/branches',
    {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'active' } },
        fields: 'id,name',
        sort: 'name',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as BranchRow[] }))
  const branches = branchesRes.data ?? []
  const reminders: Reminder[] = []

  // Weekly attendance: Sunday invite, Monday/Tuesday chase missing sheets.
  if (weekday === 0) {
    for (const branch of branches) {
      reminders.push({
        branchId: String(branch.id),
        branchName: String(branch.name ?? 'Branch'),
        kind: 'attendance',
        title: 'Reminder: record today’s weekly attendance',
        lines: ['Please complete the Sunday attendance sheet after service.'],
        path: `/attendance/weekly?branch=${branch.id}&date=${date}&kind=sunday`,
      })
    }
  } else if (weekday === 1 || weekday === 2) {
    const sunday = lastSundayIso(date)
    const submitted = await submittedBranches(event, token, '/items/attendance_sheets', {
      kind: { _eq: 'sunday' },
      service_date: { _eq: sunday },
    })
    for (const branch of branches) {
      if (submitted.has(String(branch.id))) continue
      reminders.push({
        branchId: String(branch.id),
        branchName: String(branch.name ?? 'Branch'),
        kind: 'attendance',
        title: 'Reminder: weekly attendance due',
        lines: [
          `Sunday attendance for ${sunday} has not been submitted.`,
          'Please record all services, blessings and newcomers.',
        ],
        path: `/attendance/weekly?branch=${branch.id}&date=${sunday}&kind=sunday`,
      })
    }
  }

  // Youth monthly report: due by the 5th for the previous month.
  if (dayOfMonth >= 1 && dayOfMonth <= 5) {
    const reportMonth = previousMonthStart(date)
    const submitted = await submittedBranches(
      event,
      token,
      '/items/youth_monthly_reports',
      {
        report_month: { _eq: reportMonth },
        status: { _neq: 'draft' },
      },
    )
    for (const branch of branches) {
      if (submitted.has(String(branch.id))) continue
      reminders.push({
        branchId: String(branch.id),
        branchName: String(branch.name ?? 'Branch'),
        kind: 'youth_report',
        title: 'Reminder: youth monthly report due',
        lines: [
          `The youth monthly report for ${monthLabel(reportMonth)} has not been submitted.`,
        ],
        path: '/youth/monthly-reports',
      })
    }
  }

  // Church quarterly report: due by the 10th after quarter end.
  if ([1, 4, 7, 10].includes(month) && dayOfMonth <= 10) {
    const quarter = previousQuarter(date)
    const submitted = await submittedBranches(
      event,
      token,
      '/items/church_quarterly_reports',
      { quarter: { _eq: quarter }, status: { _eq: 'submitted' } },
    )
    for (const branch of branches) {
      if (submitted.has(String(branch.id))) continue
      reminders.push({
        branchId: String(branch.id),
        branchName: String(branch.name ?? 'Branch'),
        kind: 'quarterly_report',
        title: 'Reminder: church quarterly report due',
        lines: [`The church quarterly report for ${quarter} has not been submitted.`],
        path: '/churches/quarterly-reports',
      })
    }
  }

  const byBranch = new Map<string, Reminder[]>()
  for (const reminder of reminders) {
    const list = byBranch.get(reminder.branchId) ?? []
    list.push(reminder)
    byBranch.set(reminder.branchId, list)
  }

  if (dry) {
    return {
      data: {
        date,
        dry: true,
        due: reminders.length,
        branches: byBranch.size,
        reminders: reminders.map((r) => ({
          branch: r.branchName,
          kind: r.kind,
          title: r.title,
        })),
      },
    }
  }

  const adminToken = await directusAdminToken(event)
  const already = await directusFetch<{ data: Array<{ branch: string }> }>(
    event,
    '/items/daily_reminder_deliveries',
    {
      accessToken: adminToken,
      query: {
        filter: {
          reminder_date: { _eq: date },
          item_key: { _eq: 'digest' },
        },
        fields: 'branch',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ branch: string }> }))
  const deliveredBranches = new Set((already.data ?? []).map((row) => String(row.branch)))

  const results: Array<{
    branchId: string
    kinds: string[]
    sent: number
    skipped?: string
  }> = []
  let sent = 0
  for (const [branchId, branchReminders] of byBranch) {
    if (deliveredBranches.has(branchId)) {
      results.push({
        branchId,
        kinds: branchReminders.map((r) => r.kind),
        sent: 0,
        skipped: 'already_sent_today',
      })
      continue
    }
    const first = branchReminders[0]!
    const lines = branchReminders.flatMap((reminder) => [
      `• ${reminder.title}`,
      ...reminder.lines.map((line) => `  ${line}`),
      `  Open: ${telegramPortalLink(event, reminder.path)}`,
    ])
    const count = await notifyBranchSubmission(event, {
      branchId,
      title: 'Daily attendance and report reminders',
      lines,
      path: first.path,
    })
    await directusFetch(event, '/items/daily_reminder_deliveries', {
      method: 'POST',
      accessToken: adminToken,
      body: {
        reminder_date: date,
        branch: branchId,
        item_key: 'digest',
        sent_count: count,
      },
    }).catch(() => null)
    sent += count
    results.push({
      branchId,
      kinds: branchReminders.map((r) => r.kind),
      sent: count,
    })
  }
  return {
    data: {
      date,
      due: reminders.length,
      branches: byBranch.size,
      sent,
      results,
    },
  }
})
