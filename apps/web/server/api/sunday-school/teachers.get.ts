import { getPortalScope, requireCan } from '../../utils/portal'
import { fetchTeachingWorkers } from '../../utils/teaching-workers'

/** GET /api/sunday-school/teachers?branch= — Teacher/Minister labelled workers in scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'read')
  const query = getQuery(event)
  const branch =
    typeof query.branch === 'string' && query.branch.length > 0 ? query.branch : null
  const teachers = await fetchTeachingWorkers(event, scope, branch)
  return { data: teachers, meta: { total: teachers.length } }
})
