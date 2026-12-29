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

/** DELETE /api/events/:id/print-agents/:agentId — retire one print agent. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const agentId = getRouterParam(event, 'agentId')
  if (!id || !agentId)
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and agent ids are required',
    })
  requireCan(scope, COLLECTIONS.eventDevices, 'update')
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
    const existing = await directusFetch<{ data: PrintAgentRow[] }>(
      event,
      '/items/event_print_agents',
      {
        accessToken,
        query: {
          filter: { id: { _eq: agentId }, event: { _eq: id } },
          fields: PRINT_AGENT_SAFE_FIELDS.join(','),
          limit: 1,
        },
      },
    )
    if (!existing.data[0]) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That print agent was not found for this event',
        data: { code: 'not_found' },
      })
    }
    const updated = await directusFetch<{ data: PrintAgentRow }>(
      event,
      `/items/event_print_agents/${agentId}`,
      {
        method: 'PATCH',
        accessToken,
        body: { status: 'retired', retired_at: new Date().toISOString() },
      },
    )
    return { data: safeAgent(updated.data) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_agents', '0189')
  }
})
