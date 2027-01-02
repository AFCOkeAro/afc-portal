import { getHeader } from 'h3'
import { directusFetch } from '../../utils/directus'
import { telegramConfigFromRuntime } from '../../utils/telegram'
import {
  loadBotAttendance,
  loadBotUpcomingEvents,
  resolveTelegramBotRecipient,
  telegramBotServerToken,
  verifyTelegramInitData,
} from '../../utils/telegram-bot'
import { resolveTelegramMiniAccess } from '../../utils/telegram-mini-access'
import { buildMiniSections } from '../../utils/telegram-mini-sections'

/**
 * GET /api/telegram/mini — data for the Telegram mini app.
 * Authenticated by Telegram Web App initData (HMAC-SHA256 with the bot token).
 * Resolves the chat id against people.telegram_chat_id and returns only the
 * same scoped attendance/events/reports the bot/report already expose.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store, max-age=0')
  const config = useRuntimeConfig(event)
  const cfg = telegramConfigFromRuntime(config)
  if (!cfg.token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Telegram is not configured',
      data: { code: 'telegram_not_configured' },
    })
  }
  const primary = String(getHeader(event, 'x-telegram-init-data') ?? '')
  const candidatesRaw = String(getHeader(event, 'x-telegram-init-data-candidates') ?? '')
  const candidates: string[] = []
  if (primary) candidates.push(primary)
  if (candidatesRaw) {
    try {
      const decoded = Buffer.from(candidatesRaw, 'base64url').toString('utf8')
      const parsed = JSON.parse(decoded) as unknown
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item && !candidates.includes(item)) {
            candidates.push(item.slice(0, 8192))
          }
        }
      }
    } catch {
      // Ignore malformed candidate header.
    }
  }
  let verified = verifyTelegramInitData(cfg.token, primary)
  let verifiedFrom = primary
  if (!verified.ok || !verified.user) {
    for (const candidate of candidates.slice(0, 6)) {
      if (candidate === primary) continue
      const attempt = verifyTelegramInitData(cfg.token, candidate)
      if (attempt.ok && attempt.user) {
        verified = attempt
        verifiedFrom = candidate
        break
      }
    }
  }
  if (!verified.ok || !verified.user) {
    let keys: string[]
    try {
      keys = [...new URLSearchParams(verifiedFrom).keys()]
    } catch {
      keys = []
    }
    let debug: unknown = null
    const debugRaw = String(getHeader(event, 'x-telegram-debug') ?? '')
    if (debugRaw) {
      try {
        debug = JSON.parse(decodeURIComponent(debugRaw))
      } catch {
        debug = null
      }
    }
    console.warn('[telegram-mini] rejected initData', {
      error: verified.error,
      length: verifiedFrom.length,
      keys,
      candidateCount: candidates.length,
      candidateSummary: candidates.slice(0, 6).map((value) => {
        let candidateKeys: string[]
        try {
          candidateKeys = [...new URLSearchParams(value).keys()]
        } catch {
          candidateKeys = []
        }
        return { length: value.length, keys: candidateKeys }
      }),
      hasSignature: keys.includes('signature'),
      hasHash: keys.includes('hash'),
      percentEncoded: /%3D/i.test(verifiedFrom) && !verifiedFrom.includes('hash='),
      debug,
    })
    throw createError({
      statusCode: 401,
      statusMessage: verified.error ?? 'Open this mini app from Telegram',
      data: { code: 'invalid_telegram_init_data', reason: verified.error },
    })
  }
  const token = await telegramBotServerToken(event)
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The portal store is not configured',
      data: { code: 'directus_not_configured' },
    })
  }
  const chatId = verified.user.id
  const recipient = await resolveTelegramBotRecipient(event, token, chatId)
  if (!recipient) {
    return {
      data: {
        linked: false,
        chatId,
        name: [verified.user.first_name, verified.user.last_name]
          .filter(Boolean)
          .join(' '),
        scopeLabel: null,
        attendance: null,
        events: [],
        reports: [],
        sections: [],
      },
    }
  }
  const miniAccess = await resolveTelegramMiniAccess(event, chatId)
  const canViewAttendanceOverview = miniAccess?.canViewAttendanceOverview ?? false
  const canViewEventsOverview = miniAccess?.canViewEventsOverview ?? false
  const canViewReportsOverview = miniAccess?.canViewReportsOverview ?? false
  const canSubmitFeedback = miniAccess?.canSubmitFeedback ?? false
  const [attendance, events, reportsRes, branchesRes, feedbackRes] = await Promise.all([
    loadBotAttendance(
      event,
      token,
      canViewAttendanceOverview ? recipient.branchIds : [],
      recipient.youthOnly,
    ),
    loadBotUpcomingEvents(
      event,
      token,
      canViewEventsOverview ? recipient.branchIds : [],
      30,
      8,
      recipient.youthOnly,
    ),
    canViewReportsOverview
      ? directusFetch<{ data: Array<Record<string, unknown>> }>(
          event,
          '/items/youth_monthly_reports',
          {
            accessToken: token,
            query: {
              filter: recipient.branchIds
                ? { branch: { _in: recipient.branchIds } }
                : undefined,
              fields:
                'id,report_month,branch,status,youth_attendance_total,prayer_attendance_total,updated_at',
              sort: '-report_month,-updated_at',
              limit: 6,
            },
          },
        ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    directusFetch<{
      data: Array<{
        id: string
        name: string
        prayer_room_time_1?: string | null
        prayer_room_time_2?: string | null
      }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: {
        fields: 'id,name,prayer_room_time_1,prayer_room_time_2',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        name: string
        prayer_room_time_1?: string | null
        prayer_room_time_2?: string | null
      }>,
    })),
    canSubmitFeedback
      ? directusFetch<{
          data: Array<{
            id: string
            title?: string | null
            start_at?: string | null
            location?: string | null
            branch?: string | null
            feedback_questions?: unknown
          }>
        }>(event, '/items/events', {
          accessToken: token,
          query: {
            filter: {
              _and: [
                { status: { _eq: 'published' } },
                { feedback_enabled: { _eq: true } },
                ...(recipient.youthOnly
                  ? [
                      {
                        _or: [
                          { audience: { _eq: 'youth' } },
                          { event_type: { _eq: 'youth' } },
                        ],
                      },
                    ]
                  : []),
                ...(recipient.branchIds
                  ? [
                      {
                        _or: [
                          { branch: { _in: recipient.branchIds } },
                          { branch: { _null: true } },
                        ],
                      },
                    ]
                  : []),
              ],
            },
            fields: 'id,title,start_at,location,branch,feedback_questions',
            sort: '-start_at',
            limit: 20,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string
            title?: string | null
            start_at?: string | null
            location?: string | null
            branch?: string | null
            feedback_questions?: unknown
          }>,
        }))
      : Promise.resolve({
          data: [] as Array<{
            id: string
            title?: string | null
            start_at?: string | null
            location?: string | null
            branch?: string | null
            feedback_questions?: unknown
          }>,
        }),
  ])
  const branchNames = new Map(
    (branchesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
  )
  const reports = (reportsRes.data ?? []).map((row) => ({
    id: String(row.id),
    month: String(row.report_month ?? '').slice(0, 7),
    branchName: row.branch
      ? (branchNames.get(String(row.branch)) ?? null)
      : 'All branches',
    status: String(row.status ?? ''),
    youthAttendance: Number(row.youth_attendance_total ?? 0),
    prayerAttendance: Number(row.prayer_attendance_total ?? 0),
  }))
  interface FeedbackSourceRow {
    id?: string | null
    title?: string | null
    start_at?: string | null
    location?: string | null
    branch?: string | null
    feedback_questions?: unknown
  }
  const feedbackSourceRows: FeedbackSourceRow[] = [...(feedbackRes.data ?? [])]
  for (const attendeeEvent of miniAccess?.attendeeEvents ?? []) {
    if (!attendeeEvent.feedbackEnabled) continue
    if (feedbackSourceRows.some((row) => String(row.id) === attendeeEvent.id)) {
      continue
    }
    feedbackSourceRows.push({
      id: attendeeEvent.id,
      title: attendeeEvent.title,
      start_at: attendeeEvent.startAt,
      location: attendeeEvent.location,
      branch: attendeeEvent.branchId,
      feedback_questions: attendeeEvent.feedbackQuestions,
    })
  }
  const feedbackEvents = feedbackSourceRows.map((row) => ({
    id: String(row.id),
    title: String(row.title ?? 'Event'),
    startAt: row.start_at ? String(row.start_at) : null,
    location: row.location ? String(row.location) : null,
    branchId: row.branch ? String(row.branch) : null,
    branchName: row.branch
      ? (branchNames.get(String(row.branch)) ?? null)
      : 'All branches',
    feedbackQuestions: (Array.isArray(row.feedback_questions)
      ? (row.feedback_questions as Array<Record<string, unknown>>)
      : []
    )
      .filter((question) => question?.key)
      .map((question) => ({
        key: String(question.key),
        label: String(question.label ?? question.key),
        type: String(question.type ?? 'text'),
        options: Array.isArray(question.options)
          ? question.options.map((option) => String(option))
          : [],
        required: question.required === true,
        allow_note: question.allow_note === true,
      })),
  }))
  return {
    data: {
      linked: true,
      chatId,
      name: recipient.name,
      scopeLabel: recipient.scopeLabel,
      attendance,
      events,
      reports,
      feedbackEvents,
      attendeeEvents: miniAccess?.attendeeEvents ?? [],
      permissions: {
        canSubmitAttendance: miniAccess?.canSubmitAttendance ?? false,
        canSubmitYouthReport: miniAccess?.canSubmitYouthReport ?? false,
        canSubmitQuarterlyReport: miniAccess?.canSubmitQuarterlyReport ?? false,
        canSubmitFeedback: miniAccess?.canSubmitFeedback ?? false,
        canSubmitSundaySchool: miniAccess?.canSubmitSundaySchool ?? false,
        canViewCoverage: miniAccess?.canViewCoverage ?? false,
        canManageNewcomers: miniAccess?.canManageNewcomers ?? false,
        canCreateNewcomer: miniAccess?.canCreateNewcomer ?? false,
        canLogNewcomerFollowUp: miniAccess?.canLogNewcomerFollowUp ?? false,
        canAdvanceNewcomerJourney: miniAccess?.canAdvanceNewcomerJourney ?? false,
        canScanBadges: miniAccess?.canScanBadges ?? false,
        canViewProfile: miniAccess?.canViewProfile ?? false,
        canViewAttendanceOverview: miniAccess?.canViewAttendanceOverview ?? false,
        canViewEventsOverview: miniAccess?.canViewEventsOverview ?? false,
        canViewReportsOverview: miniAccess?.canViewReportsOverview ?? false,
        canCreateSundaySchoolClass: miniAccess?.canCreateSundaySchoolClass ?? false,
        canEnrolSundaySchool: miniAccess?.canEnrolSundaySchool ?? false,
        canViewBscs: miniAccess?.canViewBscs ?? false,
        canViewConferenceCentres: miniAccess?.canViewConferenceCentres ?? false,
        canViewLeave: miniAccess?.canViewLeave ?? false,
        canApproveLeave: miniAccess?.canApproveLeave ?? false,
        canViewBranchDepartments: miniAccess?.canViewBranchDepartments ?? false,
        canManageManagementTeam: miniAccess?.canManageManagementTeam ?? false,
        canSetCoordinates: miniAccess?.canSetCoordinates ?? false,
        isPastorLeader: miniAccess?.isPastorLeader ?? false,
        profileUnit: miniAccess?.canViewProfile ? (miniAccess.profileUnit ?? null) : null,
        profileUnits: miniAccess?.canViewProfile ? (miniAccess.profileUnits ?? []) : [],
        roles: miniAccess?.roles ?? [],
        roleLabel: miniAccess?.roleLabel ?? 'none',
      },
      sections: miniAccess ? buildMiniSections(miniAccess) : [],
      branches: miniAccess?.branches ?? [],
    },
  }
})
