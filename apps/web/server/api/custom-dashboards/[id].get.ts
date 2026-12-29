import { getPortalScope, listItems, throwStoreUnavailable } from '../../utils/portal'

/** GET /api/custom-dashboards/:id — one owned custom dashboard. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id') ?? ''
  try {
    const rows = await listItems(event, scope, 'custom_dashboards', {
      filter: { _and: [{ id: { _eq: id } }, { user: { _eq: scope.session.user.id } }] },
      fields: ['id', 'name', 'items', 'config', 'updated_at'],
      limit: 1,
    })
    if (!rows.data[0]) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Custom dashboard not found',
        data: { code: 'custom_dashboard_not_found' },
      })
    }
    return { data: rows.data[0] }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'dashboard_store', '0176')
  }
})
