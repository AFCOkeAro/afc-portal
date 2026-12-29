import { createHash, randomBytes } from 'node:crypto'
import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'

/**
 * Device credential resolution for the public kiosk (AFC-985 Phase 2).
 *
 * A kiosk used to depend on a staff login left on the tablet: the check-in ran
 * with the usher's grant and nothing named the device. Enrollment issues a
 * one-time bearer credential; only its SHA-256 hash is stored. The kiosk sends
 * it in `x-afc-device-token`, and this helper proves three things before any
 * registrant is looked up: the credential exists, the device is active, and the
 * device is usable at the event in the URL.
 *
 * Refusals are deliberately identical to the caller. The kiosk shows one plain
 * sentence; the reason stays in the server log/error data for staff, never in a
 * message that would tell a lost tablet which event it used to serve.
 */

export type DeviceKind = 'kiosk' | 'station' | 'scanner'
export type DeviceScope = 'event' | 'branch'

export interface DeviceRow {
  id: string
  event: string
  branch: string | null
  label: string
  kind: DeviceKind
  scope: DeviceScope
  status: 'pending' | 'active' | 'retired' | 'archived'
  /** False makes the tablet staff-only: the check-in route refuses the device path. */
  open_access: boolean
  credential_issued_at?: string | null
  last_seen_at?: string | null
  retired_at?: string | null
  created_at?: string
  pairing_expires_at?: string | null
  paired_at?: string | null
}

/** Fields safe to return to the portal: never the hash. */
export const DEVICE_SAFE_FIELDS = [
  'id',
  'event',
  'branch',
  'label',
  'kind',
  'scope',
  'status',
  'open_access',
  'credential_issued_at',
  'last_seen_at',
  'created_at',
  'retired_at',
  'pairing_expires_at',
  'paired_at',
] as const

/** The portal-visible shape. Never carries the credential hash or actor id. */
export function safeDevice(row: DeviceRow): DeviceRow {
  return {
    id: String(row.id),
    event: String(row.event),
    branch: row.branch ?? null,
    label: String(row.label),
    kind: row.kind,
    scope: row.scope,
    status: row.status,
    open_access: row.open_access ?? true,
    credential_issued_at: row.credential_issued_at ?? null,
    last_seen_at: row.last_seen_at ?? null,
    created_at: row.created_at,
    retired_at: row.retired_at ?? null,
    pairing_expires_at: row.pairing_expires_at ?? null,
    paired_at: row.paired_at ?? null,
  }
}

export function newDeviceToken(): string {
  return `afcdev_${randomBytes(32).toString('base64url')}`
}

export function hashDeviceToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** The short-lived code the admin QR carries; never stored in plaintext. */
export function newPairingCode(): string {
  return `afcpair_${randomBytes(24).toString('base64url')}`
}

export function hashPairingCode(code: string): string {
  return createHash('sha256').update(code).digest('hex')
}

export const PAIRING_TTL_MINUTES = 15

export function pairingExpiry(now = Date.now()): string {
  return new Date(now + PAIRING_TTL_MINUTES * 60_000).toISOString()
}

function refused(reason: string): never {
  throw createError({
    statusCode: 403,
    statusMessage: 'This device is not enrolled for this event',
    data: { code: 'device_refused', reason },
  })
}

export async function resolveDeviceForEvent(
  event: H3Event,
  eventId: string,
  token: string,
): Promise<DeviceRow> {
  if (typeof token !== 'string' || token.trim().length < 20) refused('unknown')
  const accessToken = await directusAdminToken(event)
  const response = await directusFetch<{ data: DeviceRow[] }>(
    event,
    '/items/event_devices',
    {
      accessToken,
      query: {
        filter: { credential_hash: { _eq: hashDeviceToken(token.trim()) } },
        fields: [
          'id',
          'event',
          'branch',
          'label',
          'kind',
          'scope',
          'status',
          'open_access',
        ].join(','),
        limit: 1,
      },
    },
  )
  const device = response.data[0]
  if (!device) refused('unknown')
  if (device.status !== 'active') refused('retired')

  if (device.scope === 'event') {
    if (String(device.event) !== eventId) refused('other_event')
    return device
  }

  if (device.scope === 'branch') {
    const parent = await directusFetch<{ data: { id: string; branch: string | null } }>(
      event,
      `/items/events/${eventId}`,
      { accessToken, query: { fields: 'id,branch' } },
    )
    if (!device.branch || device.branch !== parent.data.branch) {
      refused('other_branch')
    }
    return device
  }

  refused('unknown')
}

/** Record that a valid device just performed a request. Best effort. */
export async function touchDevice(event: H3Event, deviceId: string): Promise<void> {
  try {
    const accessToken = await directusAdminToken(event)
    await directusFetch(event, `/items/event_devices/${deviceId}`, {
      method: 'PATCH',
      accessToken,
      body: { last_seen_at: new Date().toISOString() },
      tolerateError: true,
    })
  } catch {
    /* Last-seen is telemetry, not a check-in gate. */
  }
}
