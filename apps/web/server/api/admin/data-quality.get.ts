import { getPortalScope, requireCan } from '../../utils/portal'
import { loadDataQualityReport } from '../../utils/data-quality'

/** GET /api/admin/data-quality — scoped data quality dashboard metrics and samples. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'read')
  try {
    return { data: await loadDataQualityReport(event, scope) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Data quality report is temporarily unavailable',
      data: { code: 'data_quality_unavailable' },
    })
  }
})
