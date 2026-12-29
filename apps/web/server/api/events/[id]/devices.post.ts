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
  // One-tap enroll: the name comes after pairing. Blank is minted
  // server-side as a numbered placeholder the portal user renames later.
  label: z.string().trim().max(120).default(''),
  kind: z.enum(['kiosk', 'station', 'scanner']).default('kiosk'),
  scope: z.enum(['event', 'branch']).default('event'),
  // Open kiosks check people in on their own; a closed tablet needs a staff
  // session (device_closed). Default open — current behaviour.
  open_access: z.boolean().default(true),
})

/**
 * POST /api/events/:id/devices — enroll a kiosk, scanner or station.
 *
 * One tap creates the device `pending` and returns its one-time pairing code
 * as a QR, a text code and a link. The QR encodes the full kiosk URL so a
 * camera scan opens the browser straight on the pairing screen — the code
 * alone is not enough. The portal user names the device afterwards via the
 * PATCH. Only the credential's SHA-256 hash is ever stored. A Station is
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
  // Numbered placeholder for a nameless enroll. Count-scoped per event so two
  // one-tap enrolls do not share a label; the active-label unique index is
  // the backstop and its 409 is already handled below.
  let label = form.label
  if (!label) {
    try {
      const accessToken = await directusAdminToken(event)
      const counted = await directusFetch<{ data: Array<{ count?: unknown }> }>(
        event,
        '/items/event_devices',
        {
          accessToken,
          query: { aggregate: { count: '*' }, filter: { event: { _eq: id } } },
        },
      )
      // Aggregate payloads nest the number one level deep ({ count: N } or
      // { count: { id: N } }); walk one level rather than trusting a shape.
      const first = (counted.data?.[0] ?? {}) as Record<string, unknown>
      const candidates = [
        first.count,
        (first.count as Record<string, unknown> | null)?.id,
      ]
      let n = 0
      for (const candidate of candidates) {
        if (typeof candidate === 'number' && Number.isFinite(candidate)) {
          n = candidate
          break
        }
        if (
          typeof candidate === 'string' &&
          candidate.trim() !== '' &&
          Number.isFinite(Number(candidate))
        ) {
          n = Number(candidate)
          break
        }
      }
      label = `Unnamed kiosk ${n + 1}`
    } catch {
      label = `Unnamed kiosk ${Date.now().toString(36).slice(-6)}`
    }
  }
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
          label,
          kind: form.kind,
          scope: form.scope,
          open_access: form.open_access,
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
    // The QR carries the whole pairing URL: a tablet camera opens the kiosk
    // page with the code ready to exchange. The bare code is not openable.
    const base = String(useRuntimeConfig(event).public?.siteUrl ?? '').replace(/\/+$/, '')
    const pairingPath = pairingCode
      ? `/events/${id}/kiosk#pair=${encodeURIComponent(pairingCode)}`
      : null
    return {
      data: {
        device: safeDevice(created.data),
        pairingCode,
        pairingPath,
        pairingQrSvg: pairingCode
          ? qrSvgForText(base ? `${base}${pairingPath}` : pairingCode)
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
    throwStoreUnavailable(error, 'event_devices', '0097')
  }
})
