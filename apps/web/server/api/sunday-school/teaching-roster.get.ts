import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { loadTeachingRoster } from '../../utils/teaching-roster'

/**
 * GET /api/sunday-school/teaching-roster?service_date=YYYY-MM-DD&branch=
 *
 * Weekly Teaching Roster for one Sunday: every active class in scope with
 * its current teacher/assistant from that Sunday's register, plus eligible
 * teaching workers for the pickers.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'read')
  requireCan(scope, 'sunday_school_registers', 'read')
  const query = getQuery(event)
  const serviceDate =
    typeof query.service_date === 'string' ? query.service_date.trim() : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'service_date must be YYYY-MM-DD',
      data: {
        code: 'validation_error',
        fields: { service_date: 'Required (YYYY-MM-DD)' },
      },
    })
  }
  const branch =
    typeof query.branch === 'string' && query.branch.trim() !== ''
      ? query.branch.trim()
      : null
  try {
    const data = await loadTeachingRoster(event, scope, serviceDate, branch)
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
