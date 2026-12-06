import { COLLECTIONS } from '@afc/shared'
import { directusAdminToken } from '../../../../../utils/directus-admin'
import { directusFetch } from '../../../../../utils/directus'
import {
  hashPairingCode,
  newPairingCode,
  pairingExpiry,
  safeDevice,
  type DeviceRow,
} from '../../../../../utils/device-auth'
import { qrSvgForText } from '../../../../../utils/qr'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../../../utils/portal'

/**
 * POST /api/events/:id/devices/:deviceId/pairing — issue a fresh one-time
 * pairing QR for a pending or retired kiosk/scanner.
 *
 * The previous code (if any) is replaced, so showing the QR again never
 * resurrects an old code. An already-active device is refused: re-enroll it
 * first if a new credential is really needed.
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
          fields: 'id,event,branch,label,kind,scope,status,created_at',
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
    if (row.kind === 'station') {
      throw createError({
        statusCode: 400,
        statusMessage: 'A station uses staff sign-in and has no pairing code',
        data: { code: 'station_has_no_credential' },
      })
    }
    if (row.status === 'active') {
      throw createError({
        statusCode: 409,
        statusMessage: 'That device is already paired',
        data: { code: 'device_already_active' },
      })
    }
    if (row.status === 'archived') {
      throw createError({
        statusCode: 410,
        statusMessage: 'That device is archived and cannot be paired again',
        data: { code: 'device_archived' },
      })
    }

    const code = newPairingCode()
    const pairingPath = `/events/${id}/kiosk#pair=${encodeURIComponent(code)}`
    // The QR carries the whole pairing URL: a tablet camera opens the kiosk
    // page with the code ready to exchange. The bare code is not openable.
    const base = String(useRuntimeConfig(event).public?.siteUrl ?? '').replace(/\/+$/, '')
    const updated = await directusFetch<{ data: DeviceRow }>(
      event,
      `/items/event_devices/${deviceId}`,
      {
        method: 'PATCH',
        accessToken,
        body: {
          status: 'pending',
          credential_hash: null,
          credential_issued_at: null,
          pairing_code_hash: hashPairingCode(code),
          pairing_expires_at: pairingExpiry(),
          paired_at: null,
          retired_at: null,
          retired_by: null,
          last_seen_at: null,
        },
      },
    )
    return {
      data: {
        device: safeDevice(updated.data),
        pairingCode: code,
        pairingPath,
        pairingQrSvg: qrSvgForText(base ? `${base}${pairingPath}` : code),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_devices', '0097')
  }
})
