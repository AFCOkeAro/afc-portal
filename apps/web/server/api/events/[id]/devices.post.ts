import { COLLECTIONS } from '@afc/shared'
import { z } from 'zod'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import {
  hashPairingCode,
  newPairingCode,
  pairingExpiry,
  safeDevice,
  type DeviceRow,
} from '../../../utils/device-auth'
import { qrSvgForText } from '../../../utils/qr'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

const enrollSchema = z.object({
  label: z.string().trim().min(1, 'Give the device a label').max(120),
  kind: z.enum(['kiosk', 'station', 'scanner']).default('kiosk'),
  scope: z.enum(['event', 'branch']).default('event'),
})

/**
 * POST /api/events/:id/devices — enroll a kiosk, scanner or station.
 *
 * A kiosk/scanner is created `pending` and gets a one-time pairing code. The
 * admin shows its QR; the kiosk scans it and exchanges the code for the
 * credential. Only the credential's SHA-256 hash is ever stored. A Station is
 * a staff-sign-in surface and holds no credential by design.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  requireCan(scope, COLLECTIONS.eventDevices, 'create')

  const parsed = enrollSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  let parent: { id: string; branch?: string | null }
  try {
    parent = await findScopedItem<{ id: string; branch?: string | null }>(
      event,
      scope,
      'events',
      id,
      { fields: ['id', 'branch'], scope: eventScopeFilter(scope) },
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0097')
  }
  const branch =
    typeof parent.branch === 'string' && parent.branch !== '' ? parent.branch : null
  if (form.scope === 'branch' && !branch) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'This event has no branch, so a branch-wide device cannot be enrolled',
      data: { code: 'validation_error', fields: { scope: 'This event has no branch' } },
    })
  }

  const pairingCode = form.kind === 'station' ? null : newPairingCode()
  const expiry = pairingCode ? pairingExpiry() : null
  try {
    const accessToken = await directusAdminToken(event)
    const created = await directusFetch<{ data: DeviceRow }>(
      event,
      '/items/event_devices',
      {
        method: 'POST',
        accessToken,
        body: {
          event: id,
          branch,
          label: form.label,
          kind: form.kind,
          scope: form.scope,
          status: pairingCode ? 'pending' : 'active',
          credential_hash: null,
          credential_issued_at: null,
          pairing_code_hash: pairingCode ? hashPairingCode(pairingCode) : null,
          pairing_expires_at: expiry,
          paired_at: null,
          created_by: scope.session.user.id,
        },
      },
    )
    return {
      data: {
        device: safeDevice(created.data),
        pairingCode,
        pairingPath: pairingCode
          ? `/events/${id}/kiosk#pair=${encodeURIComponent(pairingCode)}`
          : null,
        pairingQrSvg: pairingCode ? qrSvgForText(pairingCode) : null,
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
    throwStoreUnavailable(error, 'event_devices', '0097')
  }
})
