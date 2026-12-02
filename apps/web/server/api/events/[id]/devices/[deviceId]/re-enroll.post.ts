import { COLLECTIONS } from '@afc/shared'
import { directusAdminToken } from '../../../../../utils/directus-admin'
import { directusFetch } from '../../../../../utils/directus'
import {
  DEVICE_SAFE_FIELDS,
  hashDeviceToken,
  newDeviceToken,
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
 * POST /api/events/:id/devices/:deviceId/re-enroll — reactivate a retired
 * device and issue a fresh credential.
 *
 * The old hash is gone; the new plaintext is returned once, exactly like first
 * enrollment. A station is reactivated without a credential.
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
          fields: [...DEVICE_SAFE_FIELDS, 'kind'].join(','),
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
    if (row.status === 'active') {
      throw createError({
        statusCode: 409,
        statusMessage: 'That device is already active',
        data: { code: 'device_already_active' },
      })
    }

    const credential = row.kind === 'station' ? null : newDeviceToken()
    const updated = await directusFetch<{ data: DeviceRow }>(
      event,
      `/items/event_devices/${deviceId}`,
      {
        method: 'PATCH',
        accessToken,
        body: {
          status: 'active',
          credential_hash: credential ? hashDeviceToken(credential) : null,
          credential_issued_at: credential ? new Date().toISOString() : null,
          retired_at: null,
          retired_by: null,
          last_seen_at: null,
        },
      },
    )
    return {
      data: {
        device: safeDevice(updated.data),
        credential,
        kioskPath: credential
          ? `/events/${id}/kiosk#device=${encodeURIComponent(credential)}`
          : null,
      },
    }
  } catch (error) {
    const message = String((error as { message?: string })?.message ?? '')
    if (/duplicate|unique/i.test(message)) {
      throw createError({
        statusCode: 409,
        statusMessage: 'An active device with that label already exists',
        data: { code: 'device_label_taken', fields: { label: 'Already in use' } },
      })
    }
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_devices', '0096')
  }
})
