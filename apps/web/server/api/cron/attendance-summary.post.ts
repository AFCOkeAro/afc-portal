import type { H3Event } from 'h3'
import { lastSundayKey } from '@afc/shared'
import { loadAttendanceSummaryReport } from '../../utils/attendance-summary'
import {
  attendanceBranchSvg,
  attendanceZoneSvg,
  svgToPng,
} from '../../utils/attendance-report-image'
import { loadAttendanceReportRecipients } from '../../utils/attendance-recipients'
import { sendTelegramPhoto } from '../../utils/telegram-bot'
import { telegramConfigFromRuntime } from '../../utils/telegram'

function isLoopback(event: H3Event): boolean {
  const address = event.node.req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function safeFile(value: string): string {
  return value
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 50)
}

/**
 * POST /api/cron/attendance-summary?date=YYYY-MM-DD&dry=1
 *
 * Sunday 21:00 Africa/Lagos report: sends each branch's full Sunday printout
 * to its Branch Pastor, Usher and Secretary; sends each zone's all-branches
 * summary to the Zonal Pastor, Zone Usher and Zone Secretary, with a copy to
 * the Area Overseer, Area Usher and Area Secretary.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const secret = String(config.cronSecret ?? '').trim()
  const supplied = String(getHeader(event, 'x-afc-cron-secret') ?? '').trim()
  if (!isLoopback(event) && (!secret || supplied !== secret)) {
    throw createError({ statusCode: 403, statusMessage: 'Cron access only' })
  }
  const query = getQuery(event)
  const date =
    typeof query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date)
      ? query.date
      : lastSundayKey()
  const dry = String(query.dry ?? '') === '1'
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Attendance summary store is not configured',
      data: { code: 'attendance_summary_not_configured' },
    })
  }
  const telegram = telegramConfigFromRuntime(config)
  if (!dry && !telegram.token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Telegram is not configured',
      data: { code: 'telegram_not_configured' },
    })
  }
  const report = await loadAttendanceSummaryReport(event, serverToken, {
    date,
    scopeType: 'all',
  })
  const recipients = await loadAttendanceReportRecipients(event, serverToken)
  const results: Array<{
    kind: 'branch' | 'zone'
    scope: string
    recipients: Array<{ role: string; chatId: string; ok: boolean; error?: string }>
    bytes?: number
  }> = []

  for (const branch of report.branches) {
    if (!branch.hasSheet) continue
    const branchRecipients = recipients.branches.get(branch.branchId) ?? []
    if (branchRecipients.length === 0) {
      results.push({ kind: 'branch', scope: branch.branchName, recipients: [] })
      continue
    }
    const svg = attendanceBranchSvg(report, branch)
    const png = svgToPng(svg)
    const caption = `Sunday attendance report — ${branch.branchName} — ${report.date}`
    const filename = `sunday-attendance-${safeFile(branch.branchName)}-${report.date}.png`
    const sent: Array<{ role: string; chatId: string; ok: boolean; error?: string }> = []
    const uniqueChats = new Map<string, string>()
    for (const recipient of branchRecipients) {
      if (!uniqueChats.has(recipient.chatId)) {
        uniqueChats.set(recipient.chatId, recipient.role)
      }
    }
    for (const [chatId, role] of uniqueChats) {
      if (dry) {
        sent.push({ role, chatId, ok: false, error: 'dry-run' })
        continue
      }
      const result = await sendTelegramPhoto(
        telegram.token,
        chatId,
        png,
        filename,
        caption,
      )
      sent.push({
        role,
        chatId,
        ok: result.ok,
        ...(result.ok ? {} : { error: result.error }),
      })
    }
    results.push({
      kind: 'branch',
      scope: branch.branchName,
      recipients: sent,
      bytes: png.length,
    })
  }

  for (const zone of report.zones) {
    if (zone.recordedCount === 0) continue
    const svg = attendanceZoneSvg(report, zone.zoneId)
    const png = svgToPng(svg)
    const caption = `Zone Sunday attendance summary — ${zone.zoneName} — ${report.date}`
    const filename = `zone-attendance-${safeFile(zone.zoneName)}-${report.date}.png`
    const zoneRecipients = [...(recipients.zones.get(zone.zoneId) ?? [])]
    const areaRecipients = zone.areaId
      ? [...(recipients.areas.get(zone.areaId) ?? [])]
      : []
    const all = [...zoneRecipients, ...areaRecipients]
    const uniqueChats = new Map<string, string>()
    for (const recipient of all) {
      if (!uniqueChats.has(recipient.chatId)) {
        uniqueChats.set(recipient.chatId, recipient.role)
      }
    }
    const sent: Array<{ role: string; chatId: string; ok: boolean; error?: string }> = []
    for (const [chatId, role] of uniqueChats) {
      if (dry) {
        sent.push({ role, chatId, ok: false, error: 'dry-run' })
        continue
      }
      const result = await sendTelegramPhoto(
        telegram.token,
        chatId,
        png,
        filename,
        caption,
      )
      sent.push({
        role,
        chatId,
        ok: result.ok,
        ...(result.ok ? {} : { error: result.error }),
      })
    }
    results.push({
      kind: 'zone',
      scope: zone.zoneName,
      recipients: sent,
      bytes: png.length,
    })
  }
  return {
    data: {
      date,
      dry,
      branches_recorded: report.totals.recorded,
      zones_with_data: report.zones.filter((z) => z.recordedCount > 0).length,
      results,
    },
  }
})
