import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  YOUTH_REPORT_FIELDS,
  loadTelegramReportPhotos,
} from '../../../utils/telegram-mini-reports'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const querySchema = z.object({
  branch: z.string().uuid('Choose a branch'),
  month: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, 'Choose the month'),
})

/** GET /api/telegram/mini/youth-report — preload a branch monthly youth report. */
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
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a branch and month',
      data: { code: 'validation_error' },
    })
  }
  const { branch, month } = parsed.data
  const reportMonth = month.length === 7 ? `${month}-01` : month
  if (!miniBranchInScope(access, branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const fields = [
    'id',
    'branch',
    'report_month',
    'status',
    'submitted_at',
    'updated_at',
    ...YOUTH_REPORT_FIELDS,
  ].join(',')
  try {
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_monthly_reports',
      {
        accessToken: access.scope.token,
        query: {
          filter: { branch: { _eq: branch }, report_month: { _eq: reportMonth } },
          fields,
          limit: 1,
        },
      },
    )
    const report = res.data?.[0] ?? null
    if (!report) return { data: { report: null, photos: [] } }
    const photos = await loadTelegramReportPhotos(
      event,
      'youth_monthly_report',
      String(report.id),
    )
    return { data: { report, photos } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Report storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
