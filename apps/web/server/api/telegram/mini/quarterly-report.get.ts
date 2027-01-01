import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  QUARTERLY_REPORT_FIELDS,
  loadTelegramReportPhotos,
} from '../../../utils/telegram-mini-reports'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const querySchema = z.object({
  branch: z.string().uuid('Choose a branch'),
  quarter: z.string().regex(/^\d{4}-Q[1-4]$/, 'Choose a quarter'),
})

/** GET /api/telegram/mini/quarterly-report — preload a branch quarter report. */
export default defineEventHandler(async (event) => {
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
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a branch and quarter',
      data: { code: 'validation_error' },
    })
  }
  const { branch, quarter } = parsed.data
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
    'quarter',
    'status',
    'submitted_at',
    'updated_at',
    ...QUARTERLY_REPORT_FIELDS,
  ].join(',')
  try {
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/church_quarterly_reports',
      {
        accessToken: access.scope.token,
        query: {
          filter: { branch: { _eq: branch }, quarter: { _eq: quarter } },
          fields,
          limit: 1,
        },
      },
    )
    const report = res.data?.[0] ?? null
    if (!report) return { data: { report: null, photos: [] } }
    const photos = await loadTelegramReportPhotos(
      event,
      'church_quarterly_report',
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
