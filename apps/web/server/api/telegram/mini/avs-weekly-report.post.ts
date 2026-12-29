import { outreachWeekStartKey, outreachWeeklyReportSchema } from '@afc/shared'
import { telegramBotServerToken } from '../../../utils/telegram-bot'
import {
  loadOutreachLocationInfo,
  notifyOutreachWeeklyReport,
  saveOutreachWeeklyReport,
  type OutreachLocationInfo,
} from '../../../utils/outreach-weekly-report'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
  type TelegramMiniAccess,
} from '../../../utils/telegram-mini-access'

async function resolveAvsTelegramContext(
  event: Parameters<typeof verifyTelegramMiniRequest>[0],
): Promise<{ access: TelegramMiniAccess; token: string }> {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access)
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  if (!access.canSubmitAvsWeekly) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit AVS weekly reports',
      data: { code: 'forbidden' },
    })
  }
  const token = await telegramBotServerToken(event)
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The outreach register is not configured',
    })
  }
  return { access, token }
}

function parseTelegramReport(body: unknown) {
  const parsed = outreachWeeklyReportSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted report fields',
      data: { code: 'validation_error' },
    })
  }
  const weekStart = outreachWeekStartKey(parsed.data.week_start)
  if (!weekStart) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a valid week starting date',
    })
  }
  return { form: parsed.data, weekStart }
}

function assertLocationScope(
  access: TelegramMiniAccess,
  location: OutreachLocationInfo,
): void {
  if (access.allBranches || !location.branch) return
  if (access.scope.branchIds.includes(String(location.branch))) return
  throw createError({
    statusCode: 403,
    statusMessage: 'That school is outside your branch scope',
    data: { code: 'branch_out_of_scope' },
  })
}

function buildTelegramReportBody(
  form: ReturnType<typeof parseTelegramReport>['form'],
  location: OutreachLocationInfo,
  access: TelegramMiniAccess,
  weekStart: string,
  now: string,
) {
  return {
    location: form.location,
    branch: location.branch ? String(location.branch) : null,
    zone: location.zone ? String(location.zone) : null,
    secretary_person: access.personId ?? null,
    secretary_name: access.recipient.name || null,
    week_start: weekStart,
    visited: form.visited,
    nothing_to_report: form.nothing_to_report,
    challenges: form.challenges?.trim() || null,
    victories: form.victories?.trim() || null,
    notes: form.notes?.trim() || null,
    submitted_by: access.userId,
    updated_at: now,
  }
}

/** POST /api/telegram/mini/avs-weekly-report — submit a secretary weekly report. */
export default defineEventHandler(async (event) => {
  const { access, token } = await resolveAvsTelegramContext(event)
  const { form, weekStart } = parseTelegramReport(await readBody(event))
  const location = await loadOutreachLocationInfo(event, token, form.location)
  if (!location || (location.status && location.status !== 'active')) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That outreach school was not found',
    })
  }
  assertLocationScope(access, location)
  const now = new Date().toISOString()
  const body = buildTelegramReportBody(form, location, access, weekStart, now)
  try {
    const id = await saveOutreachWeeklyReport(event, token, {
      location: form.location,
      weekStart,
      personId: access.personId,
      body,
      now,
    })
    await notifyOutreachWeeklyReport(event, location, {
      title: 'AVS weekly school report submitted from Telegram',
      weekStart,
      secretaryName: access.recipient.name || null,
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
