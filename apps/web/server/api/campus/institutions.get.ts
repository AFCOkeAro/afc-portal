import { getPortalScope, requireCan } from '../../utils/portal'
import { loadCampusDirectory } from '../../utils/campus-institutions'

/** GET /api/campus/institutions — institutions with their campuses directory. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')
  const data = await loadCampusDirectory(event)
  return { data }
})
