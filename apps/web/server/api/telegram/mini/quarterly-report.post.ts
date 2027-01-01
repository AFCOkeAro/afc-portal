import { z } from 'zod'
import type { H3Event } from 'h3'
import { directusFetch } from '../../../utils/directus'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'
import { uploadPhotoFiles } from '../../../utils/photo-attachments'
import {
  MAX_TELEGRAM_QUARTERLY_PHOTOS,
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

/** POST /api/telegram/mini/quarterly-report — submit or update a church quarterly report. */
export default defineEventHandler(async (event) => {
  const access = await requireQuarterlyAccess(event)
  const { raw, photos } = await readTelegramReportRequest(event)
  validateTelegramReportPhotos(photos, MAX_TELEGRAM_QUARTERLY_PHOTOS)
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
    const existingId = existing.data?.[0] ? String(existing.data[0].id) : null
    if (existingId) {
      await assertTelegramReportPhotoCapacity(
        event,
        'church_quarterly_report',
        existingId,
        photos.length,
        MAX_TELEGRAM_QUARTERLY_PHOTOS,
      )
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
    let reportId = ''
    if (existingId) {
      reportId = existingId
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
      title: existingId
        ? 'Church quarterly report updated from Telegram'
        : 'Church quarterly report submitted from Telegram',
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
