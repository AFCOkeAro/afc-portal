import { z } from 'zod'
import {
  QUARTERLY_REPORT_FIELDS,
  findMiniReport,
  loadTelegramReportPhotos,
  requireQuarterlyMiniAccess,
} from '../../../utils/telegram-mini-reports'
import { miniBranchInScope } from '../../../utils/telegram-mini-access'

const querySchema = z.object({
  branch: z.string().uuid('Choose a branch'),
  quarter: z.string().regex(/^\d{4}-Q[1-4]$/, 'Choose a quarter'),
})

const QUARTERLY_FIELDS = [
  'id',
  'branch',
  'quarter',
  'status',
  'submitted_at',
  'updated_at',
  ...QUARTERLY_REPORT_FIELDS,
].join(',')

/** GET /api/telegram/mini/quarterly-report — preload a branch quarter report. */
export default defineEventHandler(async (event) => {
  const access = await requireQuarterlyMiniAccess(event)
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
  try {
    const report = await findMiniReport(
      event,
      access,
      'church_quarterly_reports',
      QUARTERLY_FIELDS,
      { branch: { _eq: branch }, quarter: { _eq: quarter } },
    )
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
