import { findScopedItem, getPortalScope, requireCan } from '../../../utils/portal'
import { deleteLeaveGroupRule, syncLeaveBalances } from '../../../utils/leave-settings'

/** DELETE /api/leave-settings/groups/:id — remove a department duration and re-sync its members to the global duration. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leave_balances', 'create')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A rule id is required' })
  }
  const query = getQuery(event)
  const year = Math.min(
    2100,
    Math.max(2000, Number(query.year) || new Date().getFullYear()),
  )
  const removed = await deleteLeaveGroupRule(event, id)
  if (!removed.department) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That group rule was not found',
      data: { code: 'not_found' },
    })
  }
  await findScopedItem(event, scope, 'departments', removed.department, {
    fields: ['id'],
  })
  const synced = await syncLeaveBalances(event, scope, year, {
    department: removed.department,
    userId: scope.session.user.id,
  })
  return { data: { deleted: true, department: removed.department, synced } }
})
