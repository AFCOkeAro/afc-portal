import { z } from 'zod'
import { getPortalScope, listItems, throwStoreUnavailable } from '../../utils/portal'

/**
 * GET /api/me/dashboard-layout — the signed-in user's dashboard layout
 * document (0147), or { data: null } when they have none (the client keeps
 * its localStorage copy as the default).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const userId = scope.session.user.id
  try {
    const rows = await listItems<{ layout: unknown }>(event, scope, 'dashboard_layouts', {
      filter: { user: { _eq: userId } },
      fields: ['layout'],
      limit: 1,
    })
    const row = rows.data[0]
    return { data: row?.layout ?? null }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'layout_store', '0147')
  }
})
