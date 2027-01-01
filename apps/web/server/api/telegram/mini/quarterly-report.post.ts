import { z } from 'zod'
import type { H3Event } from 'h3'
import type { TelegramMiniAccess } from '../../../utils/telegram-mini-access'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'
import { uploadPhotoFiles } from '../../../utils/photo-attachments'
import {
  MAX_TELEGRAM_QUARTERLY_PHOTOS,
  assertTelegramReportPhotoCapacity,
  findMiniReport,
  loadMiniBranch,
  readTelegramReportRequest,
  requireQuarterlyMiniAccess,
  saveMiniReport,
  validateTelegramReportPhotos,
} from '../../../utils/telegram-mini-reports'
import { miniBranchInScope } from '../../../utils/telegram-mini-access'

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

type QuarterlyForm = z.infer<typeof schema>

function quarterlyPayload(
  form: QuarterlyForm,
  branch: { zone?: string | null },
  access: TelegramMiniAccess,
  now: string,
): Record<string, unknown> {
  return {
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
}

async function notifyQuarterlySaved(
  event: H3Event,
  form: QuarterlyForm,
  photos: Awaited<ReturnType<typeof readTelegramReportRequest>>['photos'],
  existingId: string | null,
): Promise<void> {
  await notifyBranchSubmission(event, {
    branchId: form.branch,
    title: existingId
      ? 'Church quarterly report updated from Telegram'
      : 'Church quarterly report submitted from Telegram',
    lines: [`Quarter: ${form.quarter}`, `Photos: ${photos.length}`],
    path: '/churches/quarterly-reports',
  }).catch(() => 0)
}

async function saveQuarterlyReport(
  event: H3Event,
  access: TelegramMiniAccess,
  form: QuarterlyForm,
  branch: { zone?: string | null },
  photos: Awaited<ReturnType<typeof readTelegramReportRequest>>['photos'],
  now: string,
): Promise<{ id: string; photos_uploaded: number }> {
  const existing = await findMiniReport(event, access, 'church_quarterly_reports', 'id', {
    branch: { _eq: form.branch },
    quarter: { _eq: form.quarter },
  })
  const existingId = existing?.id ? String(existing.id) : null
  if (existingId) {
    await assertTelegramReportPhotoCapacity(
      event,
      'church_quarterly_report',
      existingId,
      photos.length,
      MAX_TELEGRAM_QUARTERLY_PHOTOS,
    )
  }
  const reportId = await saveMiniReport(
    event,
    access,
    'church_quarterly_reports',
    existingId,
    quarterlyPayload(form, branch, access, now),
    { created_by: access.userId, created_at: now },
  )
  if (photos.length > 0) {
    await uploadPhotoFiles(event, photos, {
      entityType: 'church_quarterly_report',
      entityId: reportId,
      uploadedBy: access.userId,
    })
  }
  await notifyQuarterlySaved(event, form, photos, existingId)
  return { id: reportId, photos_uploaded: photos.length }
}

/** POST /api/telegram/mini/quarterly-report — submit or update a church quarterly report. */
export default defineEventHandler(async (event) => {
  const access = await requireQuarterlyMiniAccess(event)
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
  try {
    const branch = await loadMiniBranch(event, access, form.branch)
    const data = await saveQuarterlyReport(
      event,
      access,
      form,
      branch,
      photos,
      new Date().toISOString(),
    )
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Report storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
