import { COLLECTIONS } from '@afc/shared'
import { z } from 'zod'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import {
  hashDeviceToken,
  newDeviceToken,
  safeDevice,
  type DeviceRow,
} from '../../../utils/device-auth'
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
 * The credential is generated here and returned once. Only its SHA-256 hash is
 * written, so the portal cannot show it again; re-enroll issues a new one. A
 * Station is a staff-sign-in surface and holds no credential by design.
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
    throwStoreUnavailable(error, 'event_store', '0096')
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

  const credential = form.kind === 'station' ? null : newDeviceToken()
  const now = new Date().toISOString()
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
          status: 'active',
          credential_hash: credential ? hashDeviceToken(credential) : null,
          credential_issued_at: credential ? now : null,
          created_by: scope.session.user.id,
        },
      },
    )
    return {
      data: {
        device: safeDevice(created.data),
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
