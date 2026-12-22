import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { getRequestURL } from 'h3'
import { telegramSiteUrl } from './telegram-bot'

/**
 * Short-lived signed download links for Telegram attendee files (Dec 2026).
 *
 * Telegram's in-app browser blocks blob/anchor downloads, so the mini app
 * needs a real GET URL it can hand to Telegram.WebApp.downloadFile/openLink.
 * The token is HMAC(sessionSecret) over the event/person/file/registration
 * claim and expires after 20 minutes; the receiving route re-checks the
 * attendee relationship and resource visibility before streaming bytes.
 */
export type AttendeeDownloadKind = 'resource' | 'contact'

export interface AttendeeDownloadClaim {
  purpose: 'attendee-download'
  kind: AttendeeDownloadKind
  personId: string
  eventId: string
  fileId?: string | null
  registrationId?: string | null
  filename?: string | null
  exp: number
}

const TTL_MS = 20 * 60 * 1000

function secretOf(event: H3Event): string {
  const config = useRuntimeConfig(event)
  const secret = String(config.sessionSecret ?? process.env.NUXT_SESSION_SECRET ?? '')
  if (!secret) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Download signing is not configured',
      data: { code: 'download_signing_unavailable' },
    })
  }
  return secret
}

export function signAttendeeDownload(
  event: H3Event,
  input: Omit<AttendeeDownloadClaim, 'purpose' | 'exp'>,
): string {
  const payload: AttendeeDownloadClaim = {
    purpose: 'attendee-download',
    ...input,
    exp: Date.now() + TTL_MS,
  }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = createHmac('sha256', secretOf(event)).update(body).digest('base64url')
  return `${body}.${signature}`
}

export function verifyAttendeeDownload(
  event: H3Event,
  token: unknown,
): AttendeeDownloadClaim | null {
  if (typeof token !== 'string' || token.length < 20) return null
  const dot = token.lastIndexOf('.')
  if (dot < 1) return null
  const body = token.slice(0, dot)
  const signature = token.slice(dot + 1)
  if (!body || !signature) return null
  let secret: string
  try {
    secret = secretOf(event)
  } catch {
    return null
  }
  const expected = createHmac('sha256', secret).update(body).digest('base64url')
  const given = Buffer.from(signature, 'utf8')
  const wanted = Buffer.from(expected, 'utf8')
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null
  try {
    const claim = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as AttendeeDownloadClaim
    if (
      !claim ||
      claim.purpose !== 'attendee-download' ||
      !['resource', 'contact'].includes(String(claim.kind)) ||
      typeof claim.personId !== 'string' ||
      !claim.personId ||
      typeof claim.eventId !== 'string' ||
      !claim.eventId ||
      typeof claim.exp !== 'number' ||
      claim.exp < Date.now()
    ) {
      return null
    }
    return claim
  } catch {
    return null
  }
}

export function attendeeDownloadUrl(event: H3Event, path: string, token: string): string {
  let origin: string
  try {
    origin = telegramSiteUrl(event)
  } catch {
    origin = ''
  }
  if (!origin) {
    try {
      origin = getRequestURL(event).origin
    } catch {
      origin = ''
    }
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const separator = cleanPath.includes('?') ? '&' : '?'
  return `${origin}${cleanPath}${separator}token=${encodeURIComponent(token)}`
}
