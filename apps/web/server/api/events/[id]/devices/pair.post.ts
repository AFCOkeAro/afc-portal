import { z } from 'zod'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { directusFetch } from '../../../../utils/directus'
import {
  hashDeviceToken,
  hashPairingCode,
  newDeviceToken,
  safeDevice,
  type DeviceRow,
} from '../../../../utils/device-auth'
import { checkPublicRateLimit } from '../../../../utils/public-rate-limit'

const pairSchema = z.object({
  code: z.string().trim().min(10, 'Scan the pairing code').max(200),
})

function refused(reason: string): never {
  throw createError({
    statusCode: 403,
    statusMessage: 'That pairing code is not valid',
    data: { code: 'pairing_refused', reason },
  })
}

/**
 * POST /api/events/:id/devices/pair — exchange a one-time pairing code for a
 * device credential.
 *
 * Public by design: the kiosk has no staff session. The code is high-entropy,
 * expires after 15 minutes, is consumed on first use, and is rate-limited per
 * IP. Nothing about a registrant is read here.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const verdict = checkPublicRateLimit(`device-pair:${id}:${ip}`, Date.now())
  if (!verdict.allowed) {
    setResponseHeader(event, 'Retry-After', Math.ceil(verdict.retryAfterMs / 1000))
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many pairing attempts — wait a moment and try again',
      data: { code: 'pairing_rate_limited' },
    })
  }

  const parsed = pairSchema.safeParse(await readBody(event))
  if (!parsed.success) refused('invalid')

  const accessToken = await directusAdminToken(event)
  const found = await directusFetch<{ data: DeviceRow[] }>(
    event,
    '/items/event_devices',
    {
      accessToken,
      query: {
        filter: { pairing_code_hash: { _eq: hashPairingCode(parsed.data.code) } },
        fields: 'id,event,branch,label,kind,scope,status,pairing_expires_at,created_at',
        limit: 1,
      },
    },
  )
  const device = found.data[0]
  if (!device || device.status !== 'pending' || String(device.event) !== id) {
    refused('unknown')
  }
  const expiresAt = device.pairing_expires_at
    ? Date.parse(String(device.pairing_expires_at))
    : 0
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) refused('expired')

  const credential = newDeviceToken()
  const now = new Date().toISOString()
  const updated = await directusFetch<{ data: DeviceRow }>(
    event,
    `/items/event_devices/${device.id}`,
    {
      method: 'PATCH',
      accessToken,
      body: {
        status: 'active',
        credential_hash: hashDeviceToken(credential),
        credential_issued_at: now,
        paired_at: now,
        pairing_code_hash: null,
        pairing_expires_at: null,
        last_seen_at: null,
      },
    },
  )

  return {
    data: {
      device: safeDevice(updated.data),
      credential,
      kioskPath: `/events/${id}/kiosk#device=${encodeURIComponent(credential)}`,
    },
  }
})
