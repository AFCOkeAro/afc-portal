import { COLLECTIONS } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  PRINT_AGENT_SAFE_FIELDS,
  safeAgent,
  type PrintAgentRow,
} from '../../../../utils/event-print'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../../utils/portal'

/** GET /api/events/:id/print-agents — badge print agents (no hashes). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  requireCan(scope, COLLECTIONS.eventDevices, 'read')
  try {
    await findScopedItem(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0189')
  }
  try {
    const accessToken = await directusAdminToken(event)
    const res = await directusFetch<{ data: PrintAgentRow[] }>(
      event,
      '/items/event_print_agents',
      {
        accessToken,
        query: {
          filter: { event: { _eq: id } },
          fields: PRINT_AGENT_SAFE_FIELDS.join(','),
          sort: '-created_at',
          limit: 50,
        },
      },
    )
    return { data: res.data.map(safeAgent) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_agents', '0189')
  }
})
