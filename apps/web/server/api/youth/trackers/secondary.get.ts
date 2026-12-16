import { getPortalScope, requireCan } from '../../../utils/portal'
import { youthTrackerRows } from '../../../utils/youth-trackers'

/**
 * GET /api/youth/trackers/secondary?branch=&zone=&secondary_class=&secondary_department=
 * Secondary tracker list: scoped youth profiles with current class and
 * department for senior class.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const rows = await youthTrackerRows(event, scope, {
    branch: text('branch'),
    zone: text('zone'),
    secondary_class: text('secondary_class'),
    secondary_department: text('secondary_department'),
  })
  return { data: rows, meta: { total: rows.length } }
})
