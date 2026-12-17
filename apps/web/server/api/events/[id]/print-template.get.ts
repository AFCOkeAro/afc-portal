import { COLLECTIONS } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../utils/portal'

const DEFAULTS = {
  label_width_mm: 60,
  label_height_mm: 40,
  qr_x_mm: 3,
  qr_y_mm: 9,
  qr_cell: 6,
  name_x_mm: 27,
  name_y_mm: 18,
  name_font: '3',
  show_branch: true,
  show_team: true,
}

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
    return { data: { ...DEFAULTS, ...(rows.data[0] ?? {}) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_template', '0193')
  }
})
