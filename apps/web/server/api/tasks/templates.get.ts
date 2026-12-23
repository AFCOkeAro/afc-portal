import { loadEffectiveTaskTemplates } from '../../utils/task-templates'
import { getPortalScope, requireCan } from '../../utils/portal'

/** GET /api/tasks/templates — built-in checklists with saved edits applied. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'tasks', 'read')
  const data = await loadEffectiveTaskTemplates(event, scope)
  return { data }
})
