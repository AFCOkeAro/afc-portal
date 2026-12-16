import { getPortalScope, listItems, throwStoreUnavailable } from '../../utils/portal'

/** GET /api/custom-dashboards — the signed-in user's custom dashboards. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  try {
    const rows = await listItems(event, scope, 'custom_dashboards', {
      filter: { user: { _eq: scope.session.user.id } },
      fields: ['id', 'name', 'items', 'config', 'updated_at'],
      sort: '-updated_at',
      limit: 100,
    })
    return { data: rows.data, meta: rows.meta }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'dashboard_store', '0176')
  }
})
