import {
  COLLECTIONS,
  DEFAULT_BADGE_TEMPLATE,
  normalizeBadgeExtraLines,
} from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../utils/portal'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  requireCan(scope, COLLECTIONS.eventDevices, 'read')
  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  try {
    const accessToken = await directusAdminToken(event)
    const rows = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_print_templates',
      { accessToken, query: { filter: { event: { _eq: id } }, fields: '*', limit: 1 } },
    )
    const row = rows.data[0] ?? {}
    return {
      data: {
        ...DEFAULT_BADGE_TEMPLATE,
        ...row,
        extra_lines: normalizeBadgeExtraLines(row.extra_lines),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_template', '0193')
  }
})
