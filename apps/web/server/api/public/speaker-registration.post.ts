import { createError, defineEventHandler, readBody, setHeader } from 'h3'
import { normalizePhoneE164 } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { verifySpeakerLink } from '../../utils/speaker-link'

interface EventRow {
  id: string
  slug: string | null
  title: string
  branch: string | null
  status: string
  visibility: string
  registration_open: boolean | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9-]{1,80}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/)
  const first = parts[0] ?? ''
  if (parts.length === 1) return { first, last: '' }
  return { first, last: parts.slice(1).join(' ') }
}

/**
 * POST /api/public/speaker-registration — private speaker sign-up.
 *
 * A speaker is not a member: this route never writes `people` and never asks
 * for the membership form. It writes one event_registrations row with
 * `person = NULL` and `source = 'speaker'` (so the speaker appears on the
 * roster and receives a ticket), then one event_speakers row carrying the
 * contact facts and the pending status the programme team moves to booked.
 *
 * The link token is verified against the event id before any write. The body
 * is projected onto an explicit allowlist; no other field can be set.
 */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const body = await readBody<Record<string, unknown>>(event)
  const key = String(body?.event ?? '').trim()
  const token = String(body?.t ?? '').trim()
  const name = String(body?.name ?? '').trim()
  const sex = String(body?.sex ?? '').trim()
  const email = String(body?.email ?? '')
    .trim()
    .toLowerCase()
  const phone = normalizePhoneE164(String(body?.phone ?? ''))

  if (!key || (!UUID.test(key) && !SLUG.test(key))) {
    throw createError({ statusCode: 400, statusMessage: 'A valid event is required' })
  }
  if (name.length < 2 || name.length > 200) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter your full name',
      data: { code: 'invalid_name' },
    })
  }
  if (sex !== 'male' && sex !== 'female') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select male or female',
      data: { code: 'invalid_sex' },
    })
  }
  if (!phone) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a valid phone number',
      data: { code: 'invalid_phone' },
    })
  }
  if (!EMAIL.test(email) || email.length > 200) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a valid email address',
      data: { code: 'invalid_email' },
    })
  }

  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      event.node.req.headers as Record<string, string | string[] | undefined>,
      event.node.req.socket?.remoteAddress,
      'speaker-register',
    ),
  )
  if (!limit.allowed) {
    setHeader(event, 'Retry-After', Math.max(1, Math.ceil(limit.retryAfterMs / 1000)))
    throw createError({ statusCode: 429, statusMessage: 'Try again shortly' })
  }

  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Speaker registration is not configured',
    })
  }

  const eventResponse = await directusFetch<{ data: EventRow[] }>(
    event,
    '/items/events',
    {
      query: {
        filter: UUID.test(key) ? { id: { _eq: key } } : { slug: { _eq: key } },
        limit: 1,
        fields: 'id,slug,title,branch,status,visibility,registration_open',
      },
    },
  )
  const row = eventResponse.data?.[0]
  if (!row || row.status !== 'published' || row.visibility !== 'public') {
    throw createError({ statusCode: 404, statusMessage: 'That event was not found' })
  }
  const secret = String(config.sessionSecret ?? '')
  if (!verifySpeakerLink(row.id, token, secret)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This speaker link is not valid',
      data: { code: 'invalid_speaker_link' },
    })
  }
  if (row.registration_open === false) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Speaker registration is closed for this programme',
      data: { code: 'registration_closed' },
    })
  }

  // One registration per contact per event. A repeat submit returns the
  // existing row instead of creating a second speaker or a second ticket.
  const existing = await directusFetch<{
    data: Array<{ id: string; ticket_code: string | null }>
  }>(event, '/items/event_registrations', {
    accessToken: serverToken,
    query: {
      filter: {
        event: { _eq: row.id },
        source: { _eq: 'speaker' },
        _or: [{ email: { _eq: email } }, { phone: { _eq: phone } }],
      },
      limit: 1,
      fields: 'id,ticket_code',
    },
  })
  if (existing.data?.[0]) {
    return {
      data: {
        registered: true,
        already_registered: true,
        ticket_code: existing.data[0].ticket_code,
      },
    }
  }

  const names = splitName(name)
  const created = await directusFetch<{
    data: { id: string; ticket_code: string | null }
  }>(event, '/items/event_registrations', {
    method: 'POST',
    accessToken: serverToken,
    body: {
      event: row.id,
      person: null,
      registrant_first_name: names.first,
      registrant_last_name: names.last,
      email,
      phone,
      branch: row.branch ?? null,
      registration_status: 'confirmed',
      participant_category: 'speaker',
      source: 'speaker',
    },
  })

  let zone: string | null = null
  if (row.branch) {
    const branches = await directusFetch<{ data: Array<{ zone: string | null }> }>(
      event,
      '/items/branches',
      {
        accessToken: serverToken,
        query: { filter: { id: { _eq: row.branch } }, limit: 1, fields: 'zone' },
      },
    ).catch(() => ({ data: [] as Array<{ zone: string | null }> }))
    zone = branches.data?.[0]?.zone ?? null
  }

  await directusFetch(event, '/items/event_speakers', {
    method: 'POST',
    accessToken: serverToken,
    body: {
      event: row.id,
      branch: row.branch ?? null,
      zone,
      person: null,
      external_name: name,
      email,
      phone,
      sex,
      status: 'pending',
      registration: created.data.id,
    },
  })

  return {
    data: {
      registered: true,
      already_registered: false,
      ticket_code: created.data.ticket_code,
    },
  }
})
