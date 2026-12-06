import { COLLECTIONS } from '@afc/shared'
import { z } from 'zod'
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
  throwValidation,
} from '../../../../../utils/portal'

const renameSchema = z.object({
  label: z.string().trim().min(1, 'Give the device a label').max(120),
})

/**
 * PATCH /api/events/:id/devices/:deviceId — rename a device label.
 *
 * Label-only: the kiosk can be labelled after a successful pairing without
 * re-enrolling. Status, credential and pairing fields are never writable
 * here — pairing, re-enroll and retire each keep their own route.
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

  const parsed = renameSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)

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
    if (row.status === 'retired') {
      throw createError({
        statusCode: 409,
        statusMessage: 'A retired device keeps its last label for the audit trail',
        data: { code: 'device_retired' },
      })
    }
    const updated = await directusFetch<{ data: DeviceRow }>(
      event,
      `/items/event_devices/${deviceId}`,
      { method: 'PATCH', accessToken, body: { label: parsed.data.label } },
    )
    return { data: safeDevice(updated.data) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_devices', '0096')
  }
})
