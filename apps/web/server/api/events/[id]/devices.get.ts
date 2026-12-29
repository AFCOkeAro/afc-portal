import { COLLECTIONS } from '@afc/shared'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import {
  DEVICE_SAFE_FIELDS,
  safeDevice,
  type DeviceRow,
} from '../../../utils/device-auth'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../utils/portal'

/**
 * GET /api/events/:id/devices — the check-in device registry (AFC-985 Phase 2).
 *
 * The device table is read with the server administrator token because the
 * credential hash must never reach a caller. The portal gate and the event
 * scope check still run first; the safe field list is what leaves the server.
 */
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
    throwStoreUnavailable(error, 'event_store', '0096')
  }

  try {
    const accessToken = await directusAdminToken(event)
    const response = await directusFetch<{ data: DeviceRow[] }>(
      event,
      '/items/event_devices',
      {
        accessToken,
        query: {
          filter: { event: { _eq: id } },
          fields: DEVICE_SAFE_FIELDS.join(','),
          sort: 'label',
          limit: -1,
        },
      },
    )
    return { data: response.data.map(safeDevice) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_devices', '0096')
  }
})
