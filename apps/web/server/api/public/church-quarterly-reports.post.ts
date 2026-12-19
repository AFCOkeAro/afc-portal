import { z } from 'zod'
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

const schema = z.object({
  branch: z.string().uuid('Choose a branch'),
  quarter: z.string().regex(/^\d{4}-Q[1-4]$/, 'Choose a quarter (YYYY-Q1 to Q4)'),
  worship_activities: optional(8000),
  special_programs: optional(8000),
  outreach_evangelism: optional(8000),
  welfare_followup: optional(8000),
  member_care: optional(8000),
  infrastructure_status: optional(8000),
  ongoing_projects: optional(8000),
  recent_projects: optional(8000),
  challenges: optional(8000),
  next_quarter_plan: optional(8000),
  testimony: optional(8000),
  other_notes: optional(8000),
  turnstile_token: z.string().optional(),
})

/** POST /api/public/church-quarterly-reports — public branch quarterly return. */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const headers = event.node.req.headers as Record<string, string | string[] | undefined>
  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      headers,
      event.node.req.socket?.remoteAddress,
      'church-quarterly-report',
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
      statusMessage: 'Attach at most 6 photos per quarterly report',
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
  await verifyTurnstileIfConfigured(event, raw, 'church-quarterly-report')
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
    quarter: form.quarter,
    worship_activities: form.worship_activities,
    special_programs: form.special_programs,
    outreach_evangelism: form.outreach_evangelism,
    welfare_followup: form.welfare_followup,
    member_care: form.member_care,
    infrastructure_status: form.infrastructure_status,
    ongoing_projects: form.ongoing_projects,
    recent_projects: form.recent_projects,
    challenges: form.challenges,
    next_quarter_plan: form.next_quarter_plan,
    testimony: form.testimony,
    other_notes: form.other_notes,
    status: 'submitted',
    submitted_at: now,
    updated_at: now,
  }
  try {
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/church_quarterly_reports',
      {
        accessToken: token,
        query: {
          filter: {
            branch: { _eq: form.branch },
            quarter: { _eq: form.quarter },
          },
          fields: 'id',
          limit: 1,
        },
      },
    )
    let reportId = ''
    if (existing.data?.[0]) {
      reportId = String(existing.data[0].id)
      await directusFetch(event, `/items/church_quarterly_reports/${reportId}`, {
        method: 'PATCH',
        accessToken: token,
        body,
      })
    } else {
      const created = await directusFetch<{ data: { id: string } }>(
        event,
        '/items/church_quarterly_reports',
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
        entityType: 'church_quarterly_report',
        entityId: reportId,
        uploadedBy: null,
      })
    }
    await notifyBranchSubmission(event, {
      branchId: form.branch,
      title: 'Church quarterly report submitted',
      lines: [`Quarter: ${form.quarter}`],
      path: '/churches/quarterly-reports',
    }).catch(() => 0)
    return {
      data: {
        id: reportId,
        branch: form.branch,
        quarter: form.quarter,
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
