import { z } from 'zod'
import { formatFriendlyMonth } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { applyPublicCors } from '../../utils/public-cors'
import { verifyTurnstileIfConfigured } from '../../utils/turnstile'
import {
  PHOTO_MAX_BYTES,
  PHOTO_MIME_TYPES,
  uploadPhotoFiles,
} from '../../utils/photo-attachments'
import { notifyBranchSubmission } from '../../utils/telegram-notify'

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
  reporter_name: optional(160),
  reporter_phone: optional(40),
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
  turnstile_token: z.string().optional(),
})

/** POST /api/public/youth-monthly-reports — public branch monthly youth return. */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const headers = event.node.req.headers as Record<string, string | string[] | undefined>
  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      headers,
      event.node.req.socket?.remoteAddress,
      'youth-monthly-report',
    ),
    Date.now(),
    { maxRequests: 20 },
  )
  if (!limit.allowed) {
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
  const contentType = String(headers['content-type'] ?? '')
  let raw: Record<string, unknown> = {}
  let photos: Array<{ data: Buffer; type?: string; filename?: string }> = []
  if (contentType.includes('multipart/form-data')) {
    const parts = await readMultipartFormData(event).catch(() => null)
    if (!parts) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Could not read the report upload',
        data: { code: 'invalid_report' },
      })
    }
    const payloadPart = parts.find((part) => part.name === 'payload')
    try {
      raw = JSON.parse(String(payloadPart?.data?.toString('utf8') ?? '{}')) as Record<
        string,
        unknown
      >
    } catch {
      throw createError({
        statusCode: 400,
        statusMessage: 'Could not read the report fields',
        data: { code: 'invalid_report' },
      })
    }
    photos = parts
      .filter(
        (part) => (part.name === 'photos' || part.name === 'file') && part.data?.length,
      )
      .map((part) => ({
        data: part.data,
        type: part.type,
        filename: part.filename,
      }))
  } else {
    raw = ((await readBody(event)) ?? {}) as Record<string, unknown>
  }
  if (photos.length > 6) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Attach at most 6 photos per monthly report',
      data: { code: 'too_many_photos', fields: { photos: 'Attach up to 6 photos' } },
    })
  }
  for (const photo of photos) {
    if (photo.data.length > PHOTO_MAX_BYTES) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Each photo must be 15 MB or smaller',
        data: {
          code: 'photo_too_large',
          fields: { photos: 'Keep each photo under 15 MB' },
        },
      })
    }
    const mime = String(photo.type ?? '').toLowerCase()
    if (!PHOTO_MIME_TYPES.has(mime)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Photos must be JPEG, PNG, WebP, GIF, HEIC or AVIF',
        data: { code: 'invalid_photo_type', fields: { photos: 'Send image files only' } },
      })
    }
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and submit again',
      data: {
        code: 'invalid_report',
        fields: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            issue.path.join('.') || 'form',
            issue.message,
          ]),
        ),
      },
    })
  }
  const form = parsed.data
  await verifyTurnstileIfConfigured(event, raw, 'youth-monthly-report')
  const token = await directusAdminToken(event)
  const branch = await directusFetch<{
    data: { id: string; zone?: string | null; status?: string } | null
  }>(event, `/items/branches/${form.branch}`, {
    accessToken: token,
    query: { fields: 'id,zone,status' },
  })
    .then((response) => response.data)
    .catch(() => null)
  if (!branch || (branch.status && branch.status !== 'active')) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That branch was not found',
      data: { code: 'not_found', fields: { branch: 'Choose an active branch' } },
    })
  }
  const now = new Date().toISOString()
  const body = {
    branch: form.branch,
    zone: branch.zone ? String(branch.zone) : null,
    report_month: form.report_month,
    reporter_name: form.reporter_name,
    reporter_phone: form.reporter_phone,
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
    submitted_by: null,
    submitted_at: now,
    updated_at: now,
  }
  try {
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
    let reportId = ''
    if (existing.data?.[0]) {
      reportId = String(existing.data[0].id)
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
        uploadedBy: null,
      })
    }
    await notifyBranchSubmission(event, {
      branchId: form.branch,
      includeYouthOfficers: true,
      title: 'Youth monthly report submitted',
      lines: [
        `Month: ${formatFriendlyMonth(form.report_month)}`,
        `Youth attendance: ${form.youth_attendance_total}`,
        `Prayer attendance: ${form.prayer_attendance_total}`,
        `Souls won: ${form.souls_won}`,
      ],
      path: '/youth/monthly-reports',
    }).catch(() => 0)
    return {
      data: {
        id: reportId,
        branch: form.branch,
        report_month: form.report_month,
        photos_uploaded: photos.length,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Report storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
