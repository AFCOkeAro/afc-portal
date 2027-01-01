import { z } from 'zod'
import type { H3Event } from 'h3'
import { directusFetch } from '../../../utils/directus'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'
import {
  PHOTO_MAX_BYTES,
  PHOTO_MIME_TYPES,
  uploadPhotoFiles,
} from '../../../utils/photo-attachments'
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

const schema = z.object({
  branch: z.string().uuid('Choose a branch'),
  quarter: z.string().regex(/^\d{4}-Q[1-4]$/, 'Choose a quarter'),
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
})

interface QuarterlyPhoto {
  data: Buffer
  type?: string
  filename?: string
}

const MAX_QUARTERLY_PHOTOS = 6

async function requireQuarterlyAccess(event: H3Event) {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitQuarterlyReport) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit church quarterly reports',
      data: { code: 'forbidden' },
    })
  }
  return access
}

async function readQuarterlyRequest(
  event: H3Event,
): Promise<{ raw: Record<string, unknown>; photos: QuarterlyPhoto[] }> {
  const contentType = String(getHeader(event, 'content-type') ?? '')
  if (!contentType.includes('multipart/form-data')) {
    return {
      raw: ((await readBody(event)) ?? {}) as Record<string, unknown>,
      photos: [],
    }
  }
  const parts = await readMultipartFormData(event).catch(() => null)
  if (!parts) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Could not read the report upload',
      data: { code: 'invalid_report' },
    })
  }
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(
      String(
        parts.find((part) => part.name === 'payload')?.data?.toString('utf8') ?? '{}',
      ),
    ) as Record<string, unknown>
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'Could not read the report fields',
      data: { code: 'invalid_report' },
    })
  }
  const photos = parts
    .filter(
      (part) => (part.name === 'photos' || part.name === 'file') && part.data?.length,
    )
    .map((part) => ({
      data: part.data,
      type: part.type,
      filename: part.filename,
    }))
  return { raw, photos }
}

function validateQuarterlyPhotos(photos: QuarterlyPhoto[]): void {
  if (photos.length > MAX_QUARTERLY_PHOTOS) {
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
    if (!PHOTO_MIME_TYPES.has(String(photo.type ?? '').toLowerCase())) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Photos must be JPEG, PNG, WebP, GIF, HEIC or AVIF',
        data: { code: 'invalid_photo_type', fields: { photos: 'Send image files only' } },
      })
    }
  }
}

/** POST /api/telegram/mini/quarterly-report — submit a church quarterly report. */
export default defineEventHandler(async (event) => {
  const access = await requireQuarterlyAccess(event)
  const { raw, photos } = await readQuarterlyRequest(event)
  validateQuarterlyPhotos(photos)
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
    const now = new Date().toISOString()
    const body: Record<string, unknown> = {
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
      updated_by: access.userId,
      submitted_by: access.userId,
      submitted_at: now,
      updated_at: now,
    }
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
          body: { ...body, created_by: access.userId, created_at: now },
        },
      )
      reportId = String(created.data.id)
    }
    if (photos.length > 0) {
      await uploadPhotoFiles(event, photos, {
        entityType: 'church_quarterly_report',
        entityId: reportId,
        uploadedBy: access.userId,
      })
    }
    await notifyBranchSubmission(event, {
      branchId: form.branch,
      title: 'Church quarterly report submitted from Telegram',
      lines: [`Quarter: ${form.quarter}`, `Photos: ${photos.length}`],
      path: '/churches/quarterly-reports',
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
