import {
  deleteItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
} from '../../utils/portal'

/** DELETE /api/queries/:id — delete an owned saved query. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id') ?? ''
  const owned = await listItems(event, scope, 'saved_queries', {
    filter: { _and: [{ id: { _eq: id } }, { user: { _eq: scope.session.user.id } }] },
    fields: ['id'],
    limit: 1,
  })
  if (!owned.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Saved query not found',
      data: { code: 'query_not_found' },
    })
  }
  try {
    await deleteItem(event, scope, 'saved_queries', id)
    return { data: { id, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'query_store', '0176')
  }
})
