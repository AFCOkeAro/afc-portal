import { createError, defineEventHandler, readBody, setHeader } from 'h3'
import { createHash } from 'node:crypto'
import { normalizePhoneE164 } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import {
  resolveTicketWhatsappRecipient,
  sendTicketWhatsappHook,
} from '../../utils/registration-confirmation'
import type { TicketWhatsappSendSeam } from '../../utils/registration-confirmation'
import {
  resolveWhatsappEnv,
  sendTicketWhatsappTemplate,
  ticketQrLink,
  uploadTicketQrMedia,
  type WhatsappEnv,
} from '../../utils/whatsapp-transport'
import {
  TICKET_WHATSAPP_TEMPLATE_KEY,
  ticketQrPng,
  type TicketTemplateRef,
} from '../../utils/ticket-delivery'
import { applyPublicCors } from '../../utils/public-cors'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { verifySpeakerLink } from '../../utils/speaker-link'
import { verifyTurnstileIfConfigured } from '../../utils/turnstile'
import { notifySpeakerRegistration } from '../../utils/telegram-notify'

interface EventRow {
  id: string
  slug: string | null
  title: string
  branch: string | null
  status: string
  visibility: string
  registration_open: boolean | null
  start_at: string | null
  end_at: string | null
  location: string
  address: string | null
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
 * POST /api/public/speaker-registration — private speaker/guest sign-up.
 *
 * A speaker or guest is not a member: this route never writes `people` and
 * never asks for the membership form. A speaker writes one event_registrations
 * row with `person = NULL` and `source = 'speaker'`, then one event_speakers
 * row carrying the contact facts and the pending status the programme team
 * moves to booked. A guest/assistant writes only an event_registrations row
 * with participant_category `guest` and source `speaker_guest`; a speaker may
 * also add one companion guest/assistant in the same submit.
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
  // WhatsApp ticket opt-in (unchecked by default): the same explicit-consent
  // rule as ordinary registrations — no box, no message.
  const consentWhatsapp = body?.consent_whatsapp === true
  const registrationRoleRaw = String(body?.registration_role ?? 'speaker')
    .trim()
    .toLowerCase()
  const withGuest = registrationRoleRaw === 'speaker' && body?.with_guest === true
  const guestName = withGuest ? String(body?.guest_name ?? '').trim() : ''
  const guestSex = withGuest ? String(body?.guest_sex ?? '').trim() : ''
  const guestEmail = withGuest
    ? String(body?.guest_email ?? '')
        .trim()
        .toLowerCase()
    : ''
  const guestPhone = withGuest
    ? normalizePhoneE164(String(body?.guest_phone ?? ''))
    : null
  const guestConsentWhatsapp = withGuest && body?.guest_consent_whatsapp === true

  if (!key || (!UUID.test(key) && !SLUG.test(key))) {
    throw createError({ statusCode: 400, statusMessage: 'A valid event is required' })
  }
  if (registrationRoleRaw !== 'speaker' && registrationRoleRaw !== 'guest') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select speaker or guest',
      data: { code: 'invalid_registration_role' },
    })
  }
  const registrationRole = registrationRoleRaw
  const primaryRoleLabel = registrationRole === 'guest' ? 'guest / assistant' : 'speaker'
  if (name.length < 2 || name.length > 200) {
    throw createError({
      statusCode: 400,
      statusMessage: `Enter the ${primaryRoleLabel} full name`,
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
  if (withGuest) {
    if (guestName.length < 2 || guestName.length > 200) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Enter the guest or assistant full name',
        data: { code: 'invalid_guest_name' },
      })
    }
    if (guestSex !== 'male' && guestSex !== 'female') {
      throw createError({
        statusCode: 400,
        statusMessage: 'Select the guest or assistant sex',
        data: { code: 'invalid_guest_sex' },
      })
    }
    if (!guestPhone) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Enter a valid guest or assistant phone number',
        data: { code: 'invalid_guest_phone' },
      })
    }
    if (!EMAIL.test(guestEmail) || guestEmail.length > 200) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Enter a valid guest or assistant email address',
        data: { code: 'invalid_guest_email' },
      })
    }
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

  // AFC-1429 F4 (2026-12-08 review): parity with the register edge. The
  // speaker form was the one public write route without Turnstile — rate
  // limit + honeypot only — while the register/membership/profile/lookup
  // edges all verify. Same fail-closed contract as everywhere else: with the
  // secret configured the client must pass a Cloudflare challenge; in
  // production with no secret the form closes (503) instead of silently
  // running honeypot-only. The speaker page renders the widget and sends
  // `turnstile_token` (pages/speaker/[slug].vue), mirroring register.vue.
  await verifyTurnstileIfConfigured(event, body, 'speaker-register')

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
        fields:
          'id,slug,title,branch,status,visibility,registration_open,start_at,end_at,location,address',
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

  // One registration per contact per role per event. A repeat submit returns
  // the existing row instead of creating a second speaker/guest or ticket.
  const registrationSource = registrationRole === 'guest' ? 'speaker_guest' : 'speaker'
  const existing = await findExistingSpeakerRegistration(
    event,
    serverToken,
    row.id,
    registrationSource,
    email,
    phone,
  )
  if (existing) {
    return {
      data: {
        registered: true,
        already_registered: true,
        registration_role: registrationRole,
        ticket_code: existing.ticket_code,
        guest: null,
        whatsapp: null,
      },
    }
  }

  const names = splitName(name)
  const baseRegistration = {
    event: row.id,
    person: null,
    registrant_first_name: names.first,
    registrant_last_name: names.last,
    email,
    phone,
    branch: row.branch ?? null,
    registration_status: 'confirmed',
  }
  const created = await directusFetch<{
    data: { id: string; ticket_code: string | null }
  }>(event, '/items/event_registrations', {
    method: 'POST',
    accessToken: serverToken,
    body:
      registrationRole === 'guest'
        ? {
            ...baseRegistration,
            participant_category: 'guest',
            source: 'speaker_guest',
          }
        : {
            ...baseRegistration,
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

  if (registrationRole === 'speaker') {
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
  }

  let guest: {
    id: string
    name: string
    ticket_code: string | null
    already_registered: boolean
    whatsapp: { outcome: string; reason: string | null } | null
  } | null = null
  if (withGuest) {
    const existingGuest = await findExistingSpeakerRegistration(
      event,
      serverToken,
      row.id,
      'speaker_guest',
      guestEmail,
      guestPhone ?? '',
    )
    if (existingGuest) {
      guest = {
        id: existingGuest.id,
        name: guestName,
        ticket_code: existingGuest.ticket_code,
        already_registered: true,
        whatsapp: null,
      }
    } else {
      const guestNames = splitName(guestName)
      const guestCreated = await directusFetch<{
        data: { id: string; ticket_code: string | null }
      }>(event, '/items/event_registrations', {
        method: 'POST',
        accessToken: serverToken,
        body: {
          event: row.id,
          person: null,
          registrant_first_name: guestNames.first,
          registrant_last_name: guestNames.last,
          email: guestEmail,
          phone: guestPhone,
          branch: row.branch ?? null,
          registration_status: 'confirmed',
          participant_category: 'guest',
          source: 'speaker_guest',
        },
      })
      guest = {
        id: guestCreated.data.id,
        name: guestName,
        ticket_code: guestCreated.data.ticket_code,
        already_registered: false,
        whatsapp: null,
      }
    }
  }

  // Best-effort notification to the programme team / branch leadership.
  // A Telegram or email failure must never block or roll back a registration.
  await notifySpeakerRegistration(event, {
    eventId: row.id,
    eventTitle: row.title,
    branchId: row.branch ?? null,
    speakerName: name,
    sex,
    email,
    phone,
    registrationRole,
    guestName: guest?.name ?? null,
  }).catch(() => 0)

  const whatsapp = await sendSpeakerTicketWhatsapp(
    event,
    serverToken,
    row,
    created.data,
    { firstName: names.first, phone, consentWhatsapp },
  )
  if (guest && !guest.already_registered) {
    guest.whatsapp = await sendSpeakerTicketWhatsapp(
      event,
      serverToken,
      row,
      { id: guest.id, ticket_code: guest.ticket_code },
      {
        firstName: splitName(guest.name).first,
        phone: guestPhone ?? '',
        consentWhatsapp: guestConsentWhatsapp,
      },
    )
  }

  return {
    data: {
      registered: true,
      already_registered: false,
      registration_role: registrationRole,
      ticket_code: created.data.ticket_code,
      whatsapp,
      guest: guest
        ? {
            name: guest.name,
            ticket_code: guest.ticket_code,
            already_registered: guest.already_registered,
            whatsapp: guest.whatsapp,
          }
        : null,
    },
  }
})

async function findExistingSpeakerRegistration(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  eventId: string,
  source: string,
  email: string,
  phone: string,
): Promise<{ id: string; ticket_code: string | null } | null> {
  const response = await directusFetch<{
    data: Array<{ id: string; ticket_code: string | null }>
  }>(event, '/items/event_registrations', {
    accessToken: serverToken,
    query: {
      filter: {
        event: { _eq: eventId },
        source: { _eq: source },
        _or: [{ email: { _eq: email } }, { phone: { _eq: phone } }],
      },
      limit: 1,
      fields: 'id,ticket_code',
    },
  })
  return response.data?.[0] ?? null
}

async function sendSpeakerTicketWhatsapp(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  eventRow: EventRow,
  registration: { id: string; ticket_code: string | null },
  contact: { firstName: string; phone: string; consentWhatsapp: boolean },
): Promise<{ outcome: string; reason: string | null } | null> {
  if (!contact.consentWhatsapp) return null
  // WhatsApp ticket leg (opt-in only): the same approved-template seam as
  // ordinary registrations — same gates (template approval, consent,
  // opt-out, rate limit), same history logging, best-effort and never a
  // 500 over a good registration. Speakers/guests are not team members, so
  // the event title fills the team slot and the leg is never held for a team.
  let whatsapp: { outcome: string; reason: string | null } | null = null
  try {
    const wrote = await writeSpeakerWhatsappConsent(event, serverToken, contact.phone)
    const personConsent = wrote
      ? await readSpeakerWhatsappConsent(event, serverToken, contact.phone)
      : null
    const recipient = resolveTicketWhatsappRecipient(
      { phone: contact.phone },
      personConsent,
    )
    const whatsappEnv = resolveWhatsappEnv(useRuntimeConfig(event))
    const templateRef = await readSpeakerTicketWhatsappTemplate(event, serverToken)
    const ticketCode = String(registration.ticket_code ?? '').trim()
    const qrMediaId =
      whatsappEnv && ticketCode
        ? await uploadTicketQrMedia(
            whatsappEnv,
            ticketQrPng(ticketCode, 16),
            ticketCode,
          ).catch(() => null)
        : null
    const confirmation = {
      registrationId: registration.id,
      registrantFirstName: contact.firstName,
      eventTitle: eventRow.title,
      eventStartAt: eventRow.start_at,
      eventEndAt: eventRow.end_at,
      eventLocation: eventRow.location,
      eventAddress: eventRow.address ?? null,
      ticketCode: registration.ticket_code,
      registrationStatus: 'confirmed' as const,
      ageGroup: 'adult',
      guardianName: null,
    }
    const sent = await sendTicketWhatsappHook({
      event,
      registrationId: registration.id,
      confirmation,
      recipient,
      template: templateRef ?? { approvalStatus: null, providerTemplateId: null },
      qrLink: whatsappEnv ? ticketQrLink(whatsappEnv.publicBaseUrl, ticketCode) : null,
      qrMediaId,
      teamName: eventRow.title,
      requireTeam: false,
      seam: whatsappEnv
        ? makeLiveSpeakerTicketSeam(whatsappEnv, registration.id)
        : undefined,
      log: (line) => console.info(line),
      logComms: whatsappEnv
        ? { serverToken, messageRef: TICKET_WHATSAPP_TEMPLATE_KEY, eventId: eventRow.id }
        : undefined,
      serverToken: whatsappEnv ? serverToken : undefined,
    })
    whatsapp = { outcome: sent.outcome, reason: sent.reason }
  } catch {
    // A WhatsApp failure is a logged outcome, never a registration failure.
    if (!whatsapp) whatsapp = { outcome: 'failed', reason: 'whatsapp_failed' }
  }
  return whatsapp
}

/**
 * Event-only WhatsApp consent row (mirrors register.post.ts): the speaker
 * has no person record, so the opt-in is recorded against the contact hash.
 * Fail closed — a failed write means no send.
 */
function hashSpeakerContactPhone(phone: string): string {
  const normalised = phone.trim().replace(/[\s\-().]+/g, '')
  return `sha256:${createHash('sha256').update(normalised, 'utf8').digest('hex')}`
}

async function writeSpeakerWhatsappConsent(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  phone: string,
): Promise<boolean> {
  try {
    await directusFetch(event, '/items/consent_records', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        contact_hash: hashSpeakerContactPhone(phone),
        channel: 'whatsapp',
        granted: true,
        consent_type: 'channel',
        basis: 'explicit_opt_in',
        method: 'digital',
        captured_at: new Date().toISOString(),
      },
    })
    return true
  } catch {
    return false
  }
}

async function readSpeakerWhatsappConsent(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  phone: string,
): Promise<{ consentWhatsapp: boolean; optedOut: boolean } | null> {
  try {
    const response = await directusFetch<{
      data: Array<{ granted: boolean | null }>
    }>(event, '/items/consent_records', {
      accessToken: serverToken,
      query: {
        filter: {
          contact_hash: { _eq: hashSpeakerContactPhone(phone) },
          channel: { _eq: 'whatsapp' },
        },
        fields: 'granted',
        sort: '-captured_at',
        limit: 1,
      },
    })
    const latest = response.data?.[0]
    if (!latest) return null
    return {
      consentWhatsapp: latest.granted === true,
      optedOut: latest.granted === false,
    }
  } catch {
    return null
  }
}

/**
 * Approved ticket template lookup (mirrors register.post.ts): fail closed,
 * an unreadable template reads as unapproved and the WhatsApp leg records a
 * `template_not_approved` skip instead of sending.
 */
async function readSpeakerTicketWhatsappTemplate(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
): Promise<TicketTemplateRef | null> {
  try {
    const response = await directusFetch<{
      data: Array<{ approval_status: string | null; provider_template_id: string | null }>
    }>(event, '/items/message_templates', {
      method: 'GET',
      accessToken: serverToken,
      query: {
        filter: { key: { _eq: TICKET_WHATSAPP_TEMPLATE_KEY } },
        limit: 1,
        fields: 'approval_status,provider_template_id',
      },
    })
    const row = response.data[0]
    if (!row) return null
    return {
      approvalStatus: row.approval_status ?? null,
      providerTemplateId: row.provider_template_id ?? null,
    }
  } catch {
    return null
  }
}

/** Live transport seam (mirrors register.post.ts; stub mode records instead). */
function makeLiveSpeakerTicketSeam(
  env: WhatsappEnv,
  registrationId: string,
): TicketWhatsappSendSeam {
  return {
    async send(request) {
      return sendTicketWhatsappTemplate({
        env,
        sendKey: `ticket:${registrationId}`,
        to: request.to,
        templateName: env.templateNameTicket,
        language: env.templateLangTicket,
        components: request.components,
      })
    },
  }
}
