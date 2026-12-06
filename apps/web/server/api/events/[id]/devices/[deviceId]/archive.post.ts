import { COLLECTIONS } from '@afc/shared'
import { directusAdminToken } from '../../../../../utils/directus-admin'
import { directusFetch } from '../../../../../utils/directus'
import {
  DEVICE_SAFE_FIELDS,
  safeDevice,
  type DeviceRow,
} from '../../../../../utils/device-auth'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../../../utils/portal'

/**
 * POST /api/events/:id/devices/:deviceId/archive — shelve a retired device.
 *
 * Retired rows linger in the live list; archiving moves them out of sight
 * without deleting them (the check-in audit keeps the device label, so no
 * hard delete exists). Only retired rows can be archived, and archived is
 * terminal: an archived tablet cannot be paired or re-enrolled.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const deviceId = getRouterParam(event, 'deviceId')
  if (!id || !deviceId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and device id are required',
    })
  }
  requireCan(scope, COLLECTIONS.eventDevices, 'update')

  try {
    await findScopedItem(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const accessToken = await directusAdminToken(event)
    const found = await directusFetch<{ data: DeviceRow[] }>(
      event,
      '/items/event_devices',
      {
        accessToken,
        query: {
          filter: { id: { _eq: deviceId }, event: { _eq: id } },
          fields: DEVICE_SAFE_FIELDS.join(','),
          limit: 1,
        },
      },
    )
    const row = found.data[0]
    if (!row) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That device is not enrolled for this event',
        data: { code: 'device_not_found' },
      })
    }
    if (row.status === 'archived') return { data: safeDevice(row) }
    if (row.status !== 'retired') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Only a retired device can be archived — retire it first',
        data: { code: 'device_not_retired' },
      })
    }
    const updated = await directusFetch<{ data: DeviceRow }>(
      event,
      `/items/event_devices/${deviceId}`,
      {
        method: 'PATCH',
        accessToken,
        body: { status: 'archived' },
      },
    )
    return { data: safeDevice(updated.data) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_devices', '0096')
  }
})
