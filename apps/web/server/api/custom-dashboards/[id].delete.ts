import {
  deleteItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
} from '../../utils/portal'

/** DELETE /api/custom-dashboards/:id — delete an owned custom dashboard. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id') ?? ''
  const owned = await listItems(event, scope, 'custom_dashboards', {
    filter: { _and: [{ id: { _eq: id } }, { user: { _eq: scope.session.user.id } }] },
    fields: ['id'],
    limit: 1,
  })
  if (!owned.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Custom dashboard not found',
      data: { code: 'custom_dashboard_not_found' },
    })
  }
  try {
    await deleteItem(event, scope, 'custom_dashboards', id)
    return { data: { id, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'dashboard_store', '0176')
  }
})
