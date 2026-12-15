import { getPortalScope, listItems, throwStoreUnavailable } from '../../utils/portal'

/** GET /api/queries/:id — one owned saved query. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id') ?? ''
  try {
    const rows = await listItems(event, scope, 'saved_queries', {
      filter: { _and: [{ id: { _eq: id } }, { user: { _eq: scope.session.user.id } }] },
      fields: ['id', 'name', 'description', 'spec', 'chart_type', 'updated_at'],
      limit: 1,
    })
    if (!rows.data[0]) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Saved query not found',
        data: { code: 'query_not_found' },
      })
    }
    return { data: rows.data[0] }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'query_store', '0176')
  }
})
