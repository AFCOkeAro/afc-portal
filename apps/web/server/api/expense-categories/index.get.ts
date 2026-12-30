import { getQuery } from 'h3'
import { getPortalScope, listItems, requireCan } from '../../utils/portal'

/**
 * GET /api/expense-categories — the spend taxonomy (AFC-825). Active keys
 * ordered for form selects; staff-readable (the expense and budget forms
 * need the list). Area admins may pass ?includeInactive=1 to load the
 * management list (retired categories included) for editing. Writes ride
 * the area-only POST/PATCH next door.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'read')

  const query = getQuery(event)
  const includeInactive =
    scope.isArea && (query.includeInactive === '1' || query.includeInactive === 'true')
  const result = await listItems<{
    key: string
    label: string
    sort: number
    active: boolean
  }>(event, scope, 'expense_categories', {
    filter: includeInactive ? undefined : { active: { _eq: true } },
    fields: ['key', 'label', 'sort', 'active'],
    sort: 'sort',
    limit: -1,
  })
  return { data: result.data }
})
