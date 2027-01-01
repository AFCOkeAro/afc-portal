import type { H3Event } from 'h3'
import type { PhotoEntityType } from '@afc/shared'
import type { TelegramMiniAccess } from './telegram-mini-access'
import { directusFetch } from './directus'
import {
  PHOTO_MAX_BYTES,
  PHOTO_MIME_TYPES,
  getPhotoAttachment,
  listPhotoAttachments,
  photoToken,
  type PhotoAttachmentRow,
} from './photo-attachments'
import { miniBranchInScope } from './telegram-mini-access'

export const MAX_TELEGRAM_QUARTERLY_PHOTOS = 6
export const MAX_TELEGRAM_YOUTH_PHOTOS = 6

export const QUARTERLY_REPORT_FIELDS = [
  'worship_activities',
  'special_programs',
  'outreach_evangelism',
  'welfare_followup',
  'member_care',
  'infrastructure_status',
  'ongoing_projects',
  'recent_projects',
  'challenges',
  'next_quarter_plan',
  'testimony',
  'other_notes',
] as const

export const YOUTH_REPORT_FIELDS = [
  'youth_service_held',
  'youth_services_count',
  'youth_attendance_total',
  'prayer_meeting_held',
  'prayer_meetings_count',
  'prayer_attendance_total',
  'outreach_held',
  'outreach_count',
  'outreach_types',
  'souls_won',
  'follow_ups',
  'campuses_covered',
  'campus_fellowships_count',
  'campus_student_attendance',
  'major_activities',
  'revivals_count',
  'special_programs',
  'youth_initiatives',
  'challenges',
  'achievements',
  'next_month_plans',
] as const

export interface TelegramReportPhotoFile {
  data: Buffer
  type?: string
  filename?: string
}

export interface TelegramReportPhoto {
  id: string
  filename: string | null
  mime_type: string | null
  size_bytes: number | null
  created_at: string | null
  url: string
}

export async function readTelegramReportRequest(
  event: H3Event,
): Promise<{ raw: Record<string, unknown>; photos: TelegramReportPhotoFile[] }> {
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

export function validateTelegramReportPhotos(
  photos: TelegramReportPhotoFile[],
  maxPhotos: number,
): void {
  if (photos.length > maxPhotos) {
    throw createError({
      statusCode: 400,
      statusMessage: `Attach at most ${maxPhotos} photos per report`,
      data: {
        code: 'too_many_photos',
        fields: { photos: `Attach up to ${maxPhotos} photos` },
      },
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

export function mapTelegramReportPhoto(row: PhotoAttachmentRow): TelegramReportPhoto {
  return {
    id: row.id,
    filename: row.filename,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    created_at: row.created_at,
    url: `/api/telegram/mini/photo/${row.id}`,
  }
}

export async function loadTelegramReportPhotos(
  event: H3Event,
  entityType: PhotoEntityType,
  entityId: string,
): Promise<TelegramReportPhoto[]> {
  const photos = await listPhotoAttachments(event, entityType, entityId)
  return photos.map(mapTelegramReportPhoto)
}

export async function assertTelegramReportPhotoCapacity(
  event: H3Event,
  entityType: PhotoEntityType,
  entityId: string,
  incoming: number,
  maxPhotos: number,
): Promise<void> {
  if (incoming <= 0) return
  const existing = await listPhotoAttachments(event, entityType, entityId)
  if (existing.length + incoming > maxPhotos) {
    throw createError({
      statusCode: 400,
      statusMessage: `This report can hold at most ${maxPhotos} photos (${existing.length} already attached)`,
      data: {
        code: 'too_many_photos',
        fields: { photos: `Attach up to ${maxPhotos} photos in total` },
      },
    })
  }
}

/**
 * Verify the Telegram caller can read or manage the photo's parent report.
 * Used by the mini app photo stream and delete routes.
 */
export async function requireMiniPhotoAccess(
  event: H3Event,
  access: TelegramMiniAccess,
  photo: PhotoAttachmentRow,
): Promise<void> {
  const token = await photoToken(event)
  if (photo.entity_type === 'church_quarterly_report') {
    if (!access.canSubmitQuarterlyReport) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot view quarterly report photos',
        data: { code: 'forbidden' },
      })
    }
    const res = await directusFetch<{ data: { branch?: string | null } | null }>(
      event,
      `/items/church_quarterly_reports/${photo.entity_id}`,
      { accessToken: token, query: { fields: 'branch' } },
    ).catch(() => ({ data: null }))
    const branch = res.data?.branch ? String(res.data.branch) : ''
    if (!branch || !miniBranchInScope(access, branch)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That report photo was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    return
  }
  if (photo.entity_type === 'youth_monthly_report') {
    if (!access.canSubmitYouthReport) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot view youth report photos',
        data: { code: 'forbidden' },
      })
    }
    const res = await directusFetch<{ data: { branch?: string | null } | null }>(
      event,
      `/items/youth_monthly_reports/${photo.entity_id}`,
      { accessToken: token, query: { fields: 'branch' } },
    ).catch(() => ({ data: null }))
    const branch = res.data?.branch ? String(res.data.branch) : ''
    if (!branch || !miniBranchInScope(access, branch)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That report photo was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    return
  }
  throw createError({
    statusCode: 403,
    statusMessage: 'That photo is not available in Telegram',
    data: { code: 'forbidden' },
  })
}

export async function loadPhotoForMini(
  event: H3Event,
  id: string,
): Promise<PhotoAttachmentRow> {
  const photo = await getPhotoAttachment(event, id)
  if (!photo) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That photo was not found',
      data: { code: 'not_found' },
    })
  }
  return photo
}
