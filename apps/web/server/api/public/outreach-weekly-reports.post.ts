import { outreachWeekStartKey, outreachWeeklyReportSchema } from '@afc/shared'
import { directusAdminToken } from '../../utils/directus-admin'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { applyPublicCors } from '../../utils/public-cors'
import { verifyTurnstileIfConfigured } from '../../utils/turnstile'
import {
  loadOutreachLocationInfo,
  notifyOutreachWeeklyReport,
  saveOutreachWeeklyReport,
  type OutreachLocationInfo,
} from '../../utils/outreach-weekly-report'

function enforceRateLimit(event: Parameters<typeof applyPublicCors>[0]): void {
  const headers = event.node.req.headers as Record<string, string | string[] | undefined>
  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      headers,
      event.node.req.socket?.remoteAddress,
      'avs-weekly-report',
    ),
    Date.now(),
    { maxRequests: 20 },
  )
  if (limit.allowed) return
  setResponseHeader(
    event,
    'Retry-After',
    Math.max(1, Math.ceil(limit.retryAfterMs / 1000)),
  )
  throw createError({
    statusCode: 429,
    statusMessage: 'Too many attempts — try again shortly',
  })
}

function parseWeeklyReport(body: unknown) {
  const parsed = outreachWeeklyReportSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and submit again',
      data: {
        code: 'invalid_weekly_report',
        fields: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            issue.path.join('.') || 'form',
            issue.message,
          ]),
        ),
      },
    })
  }
  const weekStart = outreachWeekStartKey(parsed.data.week_start)
  if (!weekStart) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a valid week starting date',
      data: { code: 'invalid_week', fields: { week_start: 'Choose a valid date' } },
    })
  }
  return { form: parsed.data, weekStart }
}

function buildPublicReportBody(
  form: ReturnType<typeof parseWeeklyReport>['form'],
  location: OutreachLocationInfo,
  weekStart: string,
  now: string,
) {
  return {
    location: form.location,
    branch: location.branch ? String(location.branch) : null,
    zone: location.zone ? String(location.zone) : null,
    secretary_person: form.secretary_person ?? null,
    secretary_name: form.secretary_name?.trim() || null,
    week_start: weekStart,
    visited: form.visited,
    nothing_to_report: form.nothing_to_report,
    challenges: form.challenges?.trim() || null,
    victories: form.victories?.trim() || null,
    notes: form.notes?.trim() || null,
    updated_at: now,
  }
}

/** POST /api/public/outreach-weekly-reports — public secretary AVS weekly report. */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  enforceRateLimit(event)
  const raw = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const { form, weekStart } = parseWeeklyReport(raw)
  await verifyTurnstileIfConfigured(event, raw, 'avs-weekly-report')
  const token = await directusAdminToken(event)
  const location = await loadOutreachLocationInfo(event, token, form.location)
  if (!location || (location.status && location.status !== 'active')) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That outreach school was not found',
      data: { code: 'not_found', fields: { location: 'Choose an active school' } },
    })
  }
  const now = new Date().toISOString()
  const body = buildPublicReportBody(form, location, weekStart, now)
  try {
    const id = await saveOutreachWeeklyReport(event, token, {
      location: form.location,
      weekStart,
      personId: form.secretary_person ?? null,
      body,
      now,
    })
    await notifyOutreachWeeklyReport(event, location, {
      title: 'AVS weekly school report submitted',
      weekStart,
      secretaryName: typeof body.secretary_name === 'string' ? body.secretary_name : null,
      visited: form.visited,
      nothingToReport: form.nothing_to_report,
    })
    return { data: { id, week_start: weekStart } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Weekly report storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
