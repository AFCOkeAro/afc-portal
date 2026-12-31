import { COLLECTIONS } from '@afc/shared'
import { getPortalScope, requireCan } from '../../utils/portal'
import { loadPastorLeaveOptions } from '../../utils/pastor-people'

/** GET /api/leave-requests/pastors — Pastors in scope for filing leave on their behalf. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, COLLECTIONS.leaveRequests, 'read')
  const data = await loadPastorLeaveOptions(event, scope)
  return { data }
})
