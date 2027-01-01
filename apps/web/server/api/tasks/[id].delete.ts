import {
  departmentLeaderTaskScopeFilter,
  findScopedItem,
  getPortalScope,
  mergeFilters,
  requireCan,
  scopeFilter,
  updateItem,
  zoneScopeFilter,
} from '../../utils/portal'
import { writeOfficeAudit } from '../../utils/office'

/**
 * DELETE /api/tasks/:id — remove a probe/duplicate task (UX round 4).
 * Admins and area staff only (role check, not just the update grant).
 * The row is cancelled, never deleted: history and audit stay intact.
 * Real work should be done/completed, never deleted — the UI says so.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'tasks', 'update')
  const role = scope.session.user.staffRole
  if (role !== 'super_admin' && role !== 'area_admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only admins can remove tasks',
      data: { code: 'not_permitted' },
    })
  }
  const id = String(getRouterParam(event, 'id'))
  const deptScope = await departmentLeaderTaskScopeFilter(event, scope)
  await findScopedItem(event, scope, 'tasks', id, {
    scope: mergeFilters(
      scope.isArea
        ? {}
        : scope.zoneIds.length > 0
          ? zoneScopeFilter(scope)
          : scopeFilter(scope),
      deptScope,
    ),
  })
  const now = new Date().toISOString()
  const updated = await updateItem<Record<string, unknown>>(event, scope, 'tasks', id, {
    status: 'cancelled',
    updated_at: now,
  })
  await writeOfficeAudit(event, scope, 'task_events', {
    task: id,
    event_type: 'status_changed',
    detail: 'Status → cancelled (removed by admin)',
    actor_user: scope.session.user.id,
    created_at: now,
  })
  return { data: updated }
})
