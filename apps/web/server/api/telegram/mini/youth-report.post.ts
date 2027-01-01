import { z } from 'zod'
import { formatFriendlyMonth } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'
import { uploadPhotoFiles } from '../../../utils/photo-attachments'
import {
  MAX_TELEGRAM_YOUTH_PHOTOS,
  assertTelegramReportPhotoCapacity,
  readTelegramReportRequest,
  validateTelegramReportPhotos,
} from '../../../utils/telegram-mini-reports'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))
const count = z.coerce.number().int().min(0).max(100000).default(0)
const flag = z.coerce.boolean().default(false)

const schema = z.object({
  branch: z.string().uuid('Choose a branch'),
  report_month: z
    .string()
    .regex(/^\d{4}-\d{2}(-\d{2})?$/, 'Choose the month')
    .transform((value) => (value.length === 7 ? `${value}-01` : value)),
  youth_service_held: flag,
  youth_services_count: count,
  youth_attendance_total: count,
  prayer_meeting_held: flag,
  prayer_meetings_count: count,
  prayer_attendance_total: count,
  outreach_held: flag,
  outreach_count: count,
  outreach_types: optional(500),
  souls_won: count,
  follow_ups: count,
  campuses_covered: optional(500),
  campus_fellowships_count: count,
  campus_student_attendance: count,
  major_activities: optional(4000),
  revivals_count: count,
  special_programs: optional(4000),
  youth_initiatives: optional(4000),
  challenges: optional(4000),
  achievements: optional(4000),
  next_month_plans: optional(4000),
})

/** POST /api/telegram/mini/youth-report — submit or update a branch youth monthly report. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitYouthReport) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit youth monthly reports',
      data: { code: 'forbidden' },
    })
  }
  const { raw, photos } = await readTelegramReportRequest(event)
  validateTelegramReportPhotos(photos, MAX_TELEGRAM_YOUTH_PHOTOS)
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted report fields',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  if (!miniBranchInScope(access, form.branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const token = access.scope.token
  try {
    const branchRes = await directusFetch<{
      data: { id: string; zone?: string | null } | null
    }>(event, `/items/branches/${form.branch}`, {
      accessToken: token,
      query: { fields: 'id,zone' },
    })
    const branch = branchRes.data
    if (!branch) {
      throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
    }
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/youth_monthly_reports',
      {
        accessToken: token,
        query: {
          filter: {
            branch: { _eq: form.branch },
            report_month: { _eq: form.report_month },
          },
          fields: 'id',
          limit: 1,
        },
      },
    )
    const existingId = existing.data?.[0] ? String(existing.data[0].id) : null
    if (existingId) {
      await assertTelegramReportPhotoCapacity(
        event,
        'youth_monthly_report',
        existingId,
        photos.length,
        MAX_TELEGRAM_YOUTH_PHOTOS,
      )
    }
    const now = new Date().toISOString()
    let reporterPhone: string | null = null
    if (access.personId) {
      const personRow = await directusFetch<{
        data: { phone?: string | null } | null
      }>(event, `/items/people/${access.personId}`, {
        accessToken: token,
        query: { fields: 'phone' },
      }).catch(() => ({ data: null }))
      reporterPhone = personRow.data?.phone ? String(personRow.data.phone) : null
    }
    const body: Record<string, unknown> = {
      branch: form.branch,
      zone: branch.zone ? String(branch.zone) : null,
      report_month: form.report_month,
      reporter_name: access.recipient.name,
      reporter_phone: reporterPhone,
      youth_service_held: form.youth_service_held,
      youth_services_count: form.youth_services_count,
      youth_attendance_total: form.youth_attendance_total,
      prayer_meeting_held: form.prayer_meeting_held,
      prayer_meetings_count: form.prayer_meetings_count,
      prayer_attendance_total: form.prayer_attendance_total,
      outreach_held: form.outreach_held,
      outreach_count: form.outreach_count,
      outreach_types: form.outreach_types,
      souls_won: form.souls_won,
      follow_ups: form.follow_ups,
      campuses_covered: form.campuses_covered,
      campus_fellowships_count: form.campus_fellowships_count,
      campus_student_attendance: form.campus_student_attendance,
      major_activities: form.major_activities,
      revivals_count: form.revivals_count,
      special_programs: form.special_programs,
      youth_initiatives: form.youth_initiatives,
      challenges: form.challenges,
      achievements: form.achievements,
      next_month_plans: form.next_month_plans,
      status: 'submitted',
      submitted_by: access.userId,
      submitted_at: now,
      updated_at: now,
    }
    let reportId = ''
    if (existingId) {
      reportId = existingId
      await directusFetch(event, `/items/youth_monthly_reports/${reportId}`, {
        method: 'PATCH',
        accessToken: token,
        body,
      })
    } else {
      const created = await directusFetch<{ data: { id: string } }>(
        event,
        '/items/youth_monthly_reports',
        {
          method: 'POST',
          accessToken: token,
          body: { ...body, created_at: now },
        },
      )
      reportId = String(created.data.id)
    }
    if (photos.length > 0) {
      await uploadPhotoFiles(event, photos, {
        entityType: 'youth_monthly_report',
        entityId: reportId,
        uploadedBy: access.userId,
      })
    }
    await notifyBranchSubmission(event, {
      branchId: form.branch,
      includeYouthOfficers: true,
      title: existingId
        ? 'Youth monthly report updated from Telegram'
        : 'Youth monthly report submitted from Telegram',
      lines: [
        `Month: ${formatFriendlyMonth(form.report_month)}`,
        `Youth attendance: ${form.youth_attendance_total}`,
        `Prayer attendance: ${form.prayer_attendance_total}`,
        `Souls won: ${form.souls_won}`,
        `Photos: ${photos.length}`,
      ],
      path: '/youth/monthly-reports',
    }).catch(() => 0)
    return { data: { id: reportId, photos_uploaded: photos.length } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Report storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
