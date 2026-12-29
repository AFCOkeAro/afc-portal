import { getPortalScope, listItems, throwStoreUnavailable } from '../../utils/portal'

/** GET /api/queries — the signed-in user's saved queries. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  try {
    const rows = await listItems(event, scope, 'saved_queries', {
      filter: { user: { _eq: scope.session.user.id } },
      fields: ['id', 'name', 'description', 'spec', 'chart_type', 'updated_at'],
      sort: '-updated_at',
      limit: 200,
    })
    return { data: rows.data, meta: rows.meta }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'query_store', '0176')
  }
})
