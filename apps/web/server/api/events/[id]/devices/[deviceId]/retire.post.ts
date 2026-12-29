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
 * POST /api/events/:id/devices/:deviceId/retire — revoke a device now.
 *
 * Retiring clears the credential hash in the same write, so a lost tablet stops
 * checking anyone in immediately and without a deploy. The row and its check-in
 * history stay; only the credential is gone.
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
    if (row.status === 'retired') return { data: safeDevice(row) }
    if (row.status === 'archived') {
      throw createError({
        statusCode: 410,
        statusMessage: 'That device is archived and cannot be retired again',
        data: { code: 'device_archived' },
      })
    }

    const updated = await directusFetch<{ data: DeviceRow }>(
      event,
      `/items/event_devices/${deviceId}`,
      {
        method: 'PATCH',
        accessToken,
        body: {
          status: 'retired',
          credential_hash: null,
          pairing_code_hash: null,
          pairing_expires_at: null,
          paired_at: null,
          retired_at: new Date().toISOString(),
          retired_by: scope.session.user.id,
        },
      },
    )
    return { data: safeDevice(updated.data) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_devices', '0096')
  }
})
