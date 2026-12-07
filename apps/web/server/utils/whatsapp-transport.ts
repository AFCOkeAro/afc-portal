/**
 * Live WhatsApp transport — Meta WhatsApp Business Platform, Cloud API direct
 * (AFC-1307a / AFC-1308, CTO ADR on AFC-1307: no BSP).
 *
 * Wire contract (CTO ADR):
 *   POST https://graph.facebook.com/v{API_VERSION}/{PHONE_NUMBER_ID}/messages
 *   Authorization: Bearer {WHATSAPP_TOKEN}
 * Business-initiated messages are TEMPLATE messages: a Meta-approved template
 * name + language plus typed components (body text variables, optional image
 * header by PUBLIC LINK — the Cloud API accepts no inline image bytes).
 *
 * TWO SEND SHAPES, ONE FILE:
 *
 * 1. The async ticket send (`sendTicketWhatsappTemplate`) — the registration
 *    confirmation path (AFC-1286 hook, Slice 2). Awaits the provider so the
 *    caller can record the real outcome on its communications/log line:
 *    HTTP failures map to `{ accepted: false, providerReference: null,
 *    error }` with a stable reason code, never a thrown error.
 *
 * 2. The StubTransport-compatible sync `send()` (campaign-tick.ts, Slice 3).
 *    `runCampaignTick` is a pure rules engine that calls its transport
 *    synchronously (`const result = transport.send({...})`), so the live
 *    transport keeps that exact signature. A sync call cannot truthfully
 *    report a provider verdict, so it does the only honest thing it can do
 *    locally: validate + enqueue. It ACCEPTS a request only when the caller
 *    supplied the extended fields a real send needs (`to` in E.164 digits and
 *    a non-blank body); otherwise it refuses with a named reason — recorded,
 *    never thrown. Today the tick passes neither (renderedText is '' until
 *    the Notifier worker renders bodies), so live campaign sends are refused
 *    `invalid_recipient` rather than fabricating content. The refusal is the gate
 *    working, not a failure of the swap: when the worker passes the extended
 *    fields, the same transport delivers with zero further changes.
 *
 * STUB MODE: absent WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID (this file
 * names only env KEYS, never values) the resolver returns null and every
 * caller stays on the recording stubs — deploy remains safe before the
 * credentials land (board path on AFC-1282; never accept secrets in
 * comments or issues).
 *
 * SECRETS/PII: the token is read once into the resolved env object and never
 * logged. No function here logs message content, phone, name, or ticket
 * code; outcomes travel as ids, reason codes and provider references. The
 * provider's error payload is NOT echoed verbatim — it can contain the
 * recipient or message preview — only a stable reason code survives.
 *
 * Retention-gate note: this file deals in seconds and counts as numbers,
 * never as quoted duration strings, and the retention engine reads no table
 * this file touches.
 */

import {
  stubWhatsapp,
  type StubSendRequest,
  type StubSendResult,
  type StubTransport,
} from './campaign-tick'

// ---------------------------------------------------------------------------
// Env resolution. Names only — values live in the host .env, never here.
// ---------------------------------------------------------------------------

/** Pinned Cloud API version (CTO ADR: pin, never float). */
export const WHATSAPP_API_VERSION_DEFAULT = '21.0'
/** Template language default (`en_US` is Meta's largest approved locale). */
export const WHATSAPP_TEMPLATE_LANG_DEFAULT = 'en_US'

/** The minimal shape Nuxt runtimeConfig provides for these keys. */
export interface WhatsappRuntimeConfig {
  whatsappToken?: string | null
  whatsappPhoneNumberId?: string | null
  whatsappApiVersion?: string | null
  whatsappTemplateNameTicket?: string | null
  whatsappTemplateNameDigest?: string | null
  whatsappTemplateLang?: string | null
  /** Approved locale of the TICKET template only; falls back to whatsappTemplateLang. */
  whatsappTemplateLangTicket?: string | null
  /** Nuxt's PublicRuntimeConfig is an open index type; keep the seam wide. */
  public?: Record<string, unknown> | null
}

export interface WhatsappEnv {
  /** Bearer token for the Cloud API. Never logged, never sent to the browser. */
  readonly token: string
  /** The WABA phone number id the messages endpoint is scoped to. */
  readonly phoneNumberId: string
  /** Graph API version segment, e.g. '21.0'. */
  readonly apiVersion: string
  /** Meta-approved template for the ticket confirmation message. */
  readonly templateNameTicket: string
  /** Optional one-variable template for staff group digests (email fallback when absent). */
  readonly templateNameDigest: string
  /** Template language code, e.g. 'en_US'. */
  readonly templateLang: string
  /**
   * Approved locale of the TICKET template (e.g. generic 'en' when Meta
   * approved it as plain "English"). Falls back to templateLang, so deploys
   * whose templates share one locale set nothing extra.
   */
  readonly templateLangTicket: string
  /**
   * Public base URL of the portal (deploy var SITE_URL, Nuxt key
   * public.siteUrl) — the only public link source for QR images. Empty means
   * template messages go out WITHOUT the header image; the text ticket code
   * stays the source of truth either way.
   */
  readonly publicBaseUrl: string
}

/**
 * Resolve the live env from runtimeConfig. Null = stub mode: absent token or
 * absent phone-number id means no live send is possible, and every caller
 * records instead of sending (ground rule 2).
 */
export function resolveWhatsappEnv(config: WhatsappRuntimeConfig): WhatsappEnv | null {
  const token = String(config.whatsappToken ?? '').trim()
  const phoneNumberId = String(config.whatsappPhoneNumberId ?? '').trim()
  if (token === '' || phoneNumberId === '') return null
  const trimmed = (value: unknown, fallback: string): string => {
    const text = String(value ?? '').trim()
    return text === '' ? fallback : text
  }
  // Runtime config can coerce a numeric env value (27.0 -> 27). Graph API
  // versions need the decimal segment; without it Meta answers 400 with an
  // unsupported-version error. Pin the segment here, not in every caller.
  const rawApiVersion = trimmed(config.whatsappApiVersion, WHATSAPP_API_VERSION_DEFAULT)
  const apiVersion = rawApiVersion.includes('.') ? rawApiVersion : `${rawApiVersion}.0`
  return {
    token,
    phoneNumberId,
    apiVersion,
    templateNameTicket: trimmed(config.whatsappTemplateNameTicket, ''),
    templateNameDigest: trimmed(config.whatsappTemplateNameDigest, ''),
    templateLang: trimmed(config.whatsappTemplateLang, WHATSAPP_TEMPLATE_LANG_DEFAULT),
    templateLangTicket: trimmed(
      config.whatsappTemplateLangTicket,
      trimmed(config.whatsappTemplateLang, WHATSAPP_TEMPLATE_LANG_DEFAULT),
    ),
    publicBaseUrl: String(config.public?.siteUrl ?? '')
      .trim()
      .replace(/\/+$/, ''),
  }
}

// ---------------------------------------------------------------------------
// Recipient + link helpers. Pure.
// ---------------------------------------------------------------------------

/**
 * Normalize a stored phone to E.164 DIGITS (Meta requires digits only).
 * Nigerian shapes are the deployment's reality: a leading-0 national number
 * becomes 234-prefixed; an already-international 234… or other >7-digit
 * international form passes through as-is. Fewer than 7 digits is invalid
 * (mirrors resolveTicketChannel's invalid_contact rule).
 */
export function toE164Digits(phone: string | null | undefined): string {
  let digits = String(phone ?? '').replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = `234${digits.slice(1)}`
  }
  return digits
}

/** Public QR link for a ticket code, or null when no public base URL is configured. */
export function ticketQrLink(
  publicBaseUrl: string,
  ticketCode: string | null | undefined,
): string | null {
  const base = publicBaseUrl.trim().replace(/\/+$/, '')
  const code = String(ticketCode ?? '').trim()
  if (base === '' || code === '') return null
  return `${base}/api/tickets/qr/${encodeURIComponent(code)}`
}

// ---------------------------------------------------------------------------
// Payload builders. Pure: no env reads, no network, unit-testable.
// ---------------------------------------------------------------------------

export interface WhatsappTemplateComponentsInput {
  registrantName: string
  firstName?: string
  eventName: string
  /** Date/venue line (kept for callers; v6 body carries date/venue/area separately). */
  eventLine: string
  /** v6 {{7}} — team display, e.g. "Jasper – Red". */
  teamName?: string | null
  /** v6 {{3}} — friendly date, e.g. "Sat, 26 Dec 2026 · 9:00 AM". */
  eventDate?: string | null
  /** v6 {{4}} — venue, e.g. the event location. */
  eventVenue?: string | null
  /** v6 {{5}} — area detail, e.g. the event address. */
  eventArea?: string | null
  /** Body {{3}} (legacy v4/v5); caller may pass a fuller overview than eventLine. */
  eventOverview?: string
  ticketCode: string
  /** Public QR PNG link; absent means no header image component. */
  qrLink?: string | null
  /** Uploaded Cloud API media id; preferred over the link when present. */
  qrMediaId?: string | null
  /** Ticket-code suffix for the "Create Flyer & Invite" URL button. */
  flyerCode?: string | null
}

/** Base URL of the public confirmation page that hosts the flyer + invite. */
export const FLYER_PAGE_BASE_URL = 'https://afcokearo.org/register/confirmation'

/**
 * Friendly Lagos date range for v6 {{3}} — start and end datetimes, e.g.
 * "Sat, 12 Dec 2026 · 10:00 AM – 1:00 PM" (same day) or
 * "Fri, 25 Dec 2026 · 9:00 AM – Sun, 28 Dec 2026 · 2:00 PM" (multi-day).
 * Assembled from formatToParts (not the locale string) so the shape is
 * stable across Node/ICU versions. A missing/invalid end (or an end at or
 * before the start) falls back to the start alone; a missing/invalid start
 * yields '' and the caller substitutes its "to be confirmed" fallback.
 */
export function formatWhatsappEventDate(
  startAt: string | null | undefined,
  endAt?: string | null | undefined,
): string {
  const start = startAt ? new Date(startAt) : null
  if (!start || Number.isNaN(start.getTime())) return ''
  const formatDay = (date: Date): string => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lagos',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(date)
    const get = (type: string): string =>
      parts.find((part) => part.type === type)?.value ?? ''
    const period = get('dayPeriod').toUpperCase()
    return `${get('weekday')}, ${get('day')} ${get('month')} ${get('year')} · ${get('hour')}:${get('minute')} ${period}`.trim()
  }
  const formatTime = (date: Date): string => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lagos',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(date)
    const get = (type: string): string =>
      parts.find((part) => part.type === type)?.value ?? ''
    return `${get('hour')}:${get('minute')} ${get('dayPeriod').toUpperCase()}`.trim()
  }
  const end = endAt ? new Date(endAt) : null
  if (!end || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
    return formatDay(start)
  }
  const dayOf = (date: Date): string =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  if (dayOf(start) === dayOf(end)) {
    return `${formatDay(start)} – ${formatTime(end)}`
  }
  return `${formatDay(start)} – ${formatDay(end)}`
}

/** Personalized flyer + invite page link for one ticket code. */
export function flyerPageLink(ticketCode: string | null | undefined): string | null {
  const code = String(ticketCode ?? '').trim()
  if (code === '') return null
  return `${FLYER_PAGE_BASE_URL}/?ref=${encodeURIComponent(code)}`
}

export type WhatsappTemplateComponent =
  | {
      type: 'header'
      parameters: Array<{
        type: 'image'
        image: { link: string } | { id: string }
      }>
    }
  | {
      type: 'body'
      parameters: Array<{ type: 'text'; text: string }>
    }
  | {
      type: 'button'
      sub_type: 'url'
      index: string
      parameters: Array<{ type: 'text'; text: string }>
    }
  | {
      type: 'button'
      sub_type: 'quick_reply'
      index: string
      parameters: Array<{ type: 'payload'; payload: string }>
    }

/** Prefix for the "I Will Attend" quick-reply payload (ticket code follows). */
export const ATTEND_ACK_PAYLOAD_PREFIX = 'ATTEND:'

/** Quick-reply payload stamped on the v6 "I Will Attend" button for one ticket. */
export function attendAckPayload(ticketCode: string | null | undefined): string | null {
  const code = String(ticketCode ?? '').trim()
  if (code === '') return null
  return `${ATTEND_ACK_PAYLOAD_PREFIX}${code}`
}

/**
 * Parse an inbound button payload back to a ticket code. Returns the code for
 * an `ATTEND:<code>` payload, else null. The webhook also accepts the raw
 * button text ("I Will Attend") and falls back to sender-phone matching,
 * because Meta may return the text instead of the payload.
 */
export function parseAttendAckPayload(payload: string | null | undefined): string | null {
  const text = String(payload ?? '').trim()
  if (!text.startsWith(ATTEND_ACK_PAYLOAD_PREFIX)) return null
  const code = text.slice(ATTEND_ACK_PAYLOAD_PREFIX.length).trim()
  return code === '' ? null : code
}

/**
 * Components for the v6 ticket template (afc_event_ticket_qr_v6): one image
 * header (QR) and seven body variables in the template's declared order —
 * first name, event name, date, venue, area, ticket code, team — plus the
 * URL button 0 suffix (ticket code) for the flyer + invite page and the
 * quick-reply button 2 payload (ATTEND:<ticket>) for the "I Will Attend"
 * acknowledgement. The static Channel button (index 1) needs no component.
 */
export function buildTicketWhatsappComponents(
  input: WhatsappTemplateComponentsInput,
): WhatsappTemplateComponent[] {
  const components: WhatsappTemplateComponent[] = []
  if (input.qrMediaId) {
    components.push({
      type: 'header',
      parameters: [{ type: 'image', image: { id: input.qrMediaId } }],
    })
  } else if (input.qrLink) {
    components.push({
      type: 'header',
      parameters: [{ type: 'image', image: { link: input.qrLink } }],
    })
  }
  const firstName =
    input.firstName?.trim() || input.registrantName.trim().split(/\s+/)[0] || 'Friend'
  const team = String(input.teamName ?? '').trim() || 'General'
  components.push({
    type: 'body',
    parameters: [
      { type: 'text', text: firstName },
      { type: 'text', text: input.eventName || 'the event' },
      {
        type: 'text',
        text: String(input.eventDate ?? '').trim() || 'Date to be confirmed',
      },
      {
        type: 'text',
        text: String(input.eventVenue ?? '').trim() || 'Venue to be confirmed',
      },
      {
        type: 'text',
        text: String(input.eventArea ?? '').trim() || 'Address to be confirmed',
      },
      { type: 'text', text: input.ticketCode || '' },
      { type: 'text', text: team },
    ],
  })
  const suffix = String(input.flyerCode ?? input.ticketCode ?? '').trim()
  if (suffix !== '') {
    components.push({
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: suffix }],
    })
  }
  const ack = attendAckPayload(input.ticketCode)
  if (ack) {
    components.push({
      type: 'button',
      sub_type: 'quick_reply',
      index: '2',
      parameters: [{ type: 'payload', payload: ack }],
    })
  }
  return components
}

/**
 * Upload the ticket QR to the Cloud API media endpoint and return its id.
 *
 * A template header can carry either a public link or an uploaded media id.
 * The media upload path removes every CDN/fetch variable (Cloudflare, HEAD
 * probes, MIME sniffing) from delivery and is the fallback for error 131053.
 * Failure is non-fatal: the caller keeps the link header.
 */
export async function uploadTicketQrMedia(
  env: WhatsappEnv,
  png: Uint8Array,
  ticketCode: string,
): Promise<string | null> {
  if (png.length === 0) return null
  try {
    const form = new FormData()
    form.append('messaging_product', 'whatsapp')
    form.append('type', 'image/png')
    const bytes = png.buffer.slice(
      png.byteOffset,
      png.byteOffset + png.byteLength,
    ) as ArrayBuffer
    form.append(
      'file',
      new Blob([bytes], { type: 'image/png' }),
      `ticket-${ticketCode.replace(/[^A-Za-z0-9._-]/g, '_')}.png`,
    )
    const response = await fetch(
      `https://graph.facebook.com/v${env.apiVersion}/${env.phoneNumberId}/media`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.token}` },
        body: form,
        signal: AbortSignal.timeout(15_000),
      },
    )
    if (!response.ok) return null
    const body = (await response.json()) as { id?: unknown }
    return typeof body.id === 'string' && body.id.trim() !== '' ? body.id : null
  } catch {
    return null
  }
}

/** The full Cloud API messages payload for a template send. Pure. */
export function buildWhatsappTemplatePayload(input: {
  to: string
  templateName: string
  language: string
  components: WhatsappTemplateComponent[]
}): Record<string, unknown> {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: input.to,
    type: 'template',
    template: {
      name: input.templateName,
      language: { code: input.language },
      components: input.components,
    },
  }
}

/** Messages endpoint URL for the resolved env. Pure. */
export function whatsappMessagesUrl(
  env: Pick<WhatsappEnv, 'apiVersion' | 'phoneNumberId'>,
) {
  return `https://graph.facebook.com/v${env.apiVersion}/${env.phoneNumberId}/messages`
}

// ---------------------------------------------------------------------------
// Result types.
// ---------------------------------------------------------------------------

/** Structured async outcome (the brief's failure mapping). */
export interface WhatsappSendOutcome {
  sendKey: string
  accepted: boolean
  /** Meta message id (wamid) on success; null on any failure. */
  providerReference: string | null
  /** Stable reason code (no provider payload echo — it can carry PII). */
  error: WhatsappSendError | null
  /**
   * Numeric Meta error code on HTTP failures (e.g. 132000 parameter
   * mismatch, 131030 not-on-WhatsApp). Safe to log and surface: a number
   * carries no recipient or message preview. Null everywhere else.
   */
  providerCode: number | null
}

export type WhatsappSendError =
  'missing_template' | 'invalid_recipient' | 'empty_body' | 'http_error' | 'network_error'

/** The fetch shape both send paths use (injectable for tests). */
export type WhatsappFetch = (
  url: string,
  init: {
    method: 'POST'
    headers: Record<string, string>
    body: string
    /** F1: live sends are bounded; a Meta brownout must not hold registration. */
    signal?: AbortSignal
  },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>

// ---------------------------------------------------------------------------
// The async ticket send (registration path). Never throws.
// ---------------------------------------------------------------------------

export async function sendTicketWhatsappTemplate(input: {
  env: WhatsappEnv
  sendKey: string
  to: string
  templateName: string
  language: string
  components: WhatsappTemplateComponent[]
  fetchImpl?: WhatsappFetch
}): Promise<WhatsappSendOutcome> {
  const to = toE164Digits(input.to)
  if (to.length < 7) {
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'invalid_recipient',
      providerCode: null,
    }
  }
  if (input.templateName === '') {
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'missing_template',
      providerCode: null,
    }
  }
  const hasBody = input.components.some((component) => component.type === 'body')
  if (!hasBody) {
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'empty_body',
      providerCode: null,
    }
  }
  const payload = buildWhatsappTemplatePayload({
    to,
    templateName: input.templateName,
    language: input.language,
    components: input.components,
  })
  const doFetch: WhatsappFetch =
    input.fetchImpl ?? (globalThis.fetch as unknown as WhatsappFetch)
  let response: Awaited<ReturnType<WhatsappFetch>>
  try {
    response = await doFetch(whatsappMessagesUrl(input.env), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.env.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      // F1: do not let a provider brownout hold the anonymous registration
      // response for undici's 300 s default. Abort maps to network_error.
      signal: AbortSignal.timeout(5_000),
    })
  } catch {
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'network_error',
      providerCode: null,
    }
  }
  if (!response.ok) {
    // The numeric Meta error code is safe to keep (no recipient or message
    // preview); the message text is not — it can echo both. The code is
    // what distinguishes "template not approved" (132000-series) from
    // "recipient not on WhatsApp" (131030) in the resend UI and logs.
    let providerCode: number | null = null
    try {
      const failure = (await response.json()) as {
        error?: { code?: unknown }
      }
      const code = failure?.error?.code
      if (typeof code === 'number' && Number.isFinite(code)) providerCode = code
    } catch {
      // Unparseable error body: reason only, code unknown.
    }
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'http_error',
      providerCode,
    }
  }
  let providerReference: string | null = null
  try {
    const body = (await response.json()) as {
      messages?: Array<{ id?: string }>
    }
    const id = body?.messages?.[0]?.id
    if (typeof id === 'string' && id !== '') providerReference = id
  } catch {
    // 2xx without a parseable body: accepted, reference unknown.
  }
  return {
    sendKey: input.sendKey,
    accepted: true,
    providerReference,
    error: null,
    providerCode: null,
  }
}

// ---------------------------------------------------------------------------
// The StubTransport-compatible live transport (campaign tick path).
// ---------------------------------------------------------------------------

/**
 * What a real campaign send needs beyond `StubSendRequest`. The tick passes
 * neither field today (renderedText is '' until the Notifier worker renders
 * bodies), so `send` refuses with a named reason instead of fabricating a
 * message. The worker will pass both; the transport then delivers unchanged.
 */
export interface WhatsappCampaignSendRequest extends StubSendRequest {
  /** E.164 digits. */
  to?: string
  /** Meta-approved template name for this campaign step. */
  templateName?: string
  /** Optional: sendKey-scoped ticket components; blank body means refuse. */
  components?: WhatsappTemplateComponent[]
}

export interface LiveWhatsappTransport extends StubTransport {
  /** Full async outcomes of delivered attempts (ids and reason codes only). */
  outcomes: WhatsappSendOutcome[]
  send(request: WhatsappCampaignSendRequest): StubSendResult
}

export function makeLiveWhatsappTransport(
  env: WhatsappEnv,
  options: {
    fetchImpl?: WhatsappFetch
    onOutcome?: (outcome: WhatsappSendOutcome) => void
  } = {},
): LiveWhatsappTransport {
  const sent: StubSendResult[] = []
  const outcomes: WhatsappSendOutcome[] = []
  return {
    channel: 'whatsapp',
    sent,
    outcomes,
    send(request: WhatsappCampaignSendRequest): StubSendResult {
      const to = toE164Digits(request.to ?? '')
      const templateName = String(request.templateName ?? '').trim()
      const components = request.components ?? []
      const localRefusal = (error: WhatsappSendError): StubSendResult => {
        const result: StubSendResult = {
          sendKey: request.sendKey,
          accepted: false,
          providerReference: '',
        }
        sent.push(result)
        outcomes.push({
          sendKey: request.sendKey,
          accepted: false,
          providerReference: null,
          error,
          providerCode: null,
        })
        options.onOutcome?.(outcomes[outcomes.length - 1]!)
        return result
      }
      if (to.length < 7) return localRefusal('invalid_recipient')
      if (templateName === '') return localRefusal('missing_template')
      if (!components.some((component) => component.type === 'body')) {
        return localRefusal('empty_body')
      }
      // Accepted for delivery: the sync contract cannot carry a provider
      // verdict, so this records the queue hand-off; the async continuation
      // records the real outcome (wamid or reason code) in `outcomes`.
      const queued: StubSendResult = {
        sendKey: request.sendKey,
        accepted: true,
        providerReference: `wa:queued:${request.sendKey}`,
      }
      sent.push(queued)
      void sendTicketWhatsappTemplate({
        env,
        sendKey: request.sendKey,
        to,
        templateName,
        language: env.templateLang,
        components,
        fetchImpl: options.fetchImpl,
      }).then((outcome) => {
        outcomes.push(outcome)
        options.onOutcome?.(outcome)
      })
      return queued
    },
  }
}

/**
 * Resolve the whatsapp transport for a tick call: the live transport when
 * the deploy configured the provider, the recording stub otherwise. The
 * caller owns the env read (tests pass a config with no token → stub), so
 * campaign-tick.ts stays free of env and network concerns.
 */
export function whatsappTransportFor(
  config: WhatsappRuntimeConfig,
  options: {
    fetchImpl?: WhatsappFetch
    onOutcome?: (outcome: WhatsappSendOutcome) => void
  } = {},
): StubTransport {
  const env = resolveWhatsappEnv(config)
  return env ? makeLiveWhatsappTransport(env, options) : stubWhatsapp
}

// ---------------------------------------------------------------------------
// Member set-password WhatsApp (AFC-1403, template afc_member_setup_link_v3).
// Body carries the first name; the URL button carries ONLY the token
// suffix (Meta appends it to .../member/setup?token=), mirroring the
// ticket flow where only the ticket code is sent. Never throws: callers
// treat messaging as best-effort so registration never fails on it.
// ---------------------------------------------------------------------------

/** Approved member set-password template (UTILITY, en_US). */
export const MEMBER_SETUP_WHATSAPP_TEMPLATE = 'afc_member_setup_link_v3'
/** Approved locale of the member set-password template. */
export const MEMBER_SETUP_WHATSAPP_LANG = 'en_US'

export function buildMemberSetupWhatsappComponents(input: {
  firstName: string
  setupToken: string
}): WhatsappTemplateComponent[] {
  const name = String(input.firstName ?? '').trim() || 'Friend'
  return [
    { type: 'body', parameters: [{ type: 'text', text: name }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: String(input.setupToken ?? '').trim() }],
    },
  ]
}

export async function sendMemberSetupWhatsappTemplate(input: {
  env: WhatsappEnv
  sendKey: string
  to: string
  firstName: string
  setupToken: string
  templateName: string
  language: string
  fetchImpl?: WhatsappFetch
}): Promise<WhatsappSendOutcome> {
  const to = toE164Digits(input.to)
  if (to.length < 7) {
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'invalid_recipient',
      providerCode: null,
    }
  }
  if (input.templateName === '' || String(input.setupToken ?? '').trim() === '') {
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'missing_template',
      providerCode: null,
    }
  }
  const components = buildMemberSetupWhatsappComponents({
    firstName: input.firstName,
    setupToken: input.setupToken,
  })
  const payload = buildWhatsappTemplatePayload({
    to,
    templateName: input.templateName,
    language: input.language,
    components,
  })
  const doFetch: WhatsappFetch =
    input.fetchImpl ?? (globalThis.fetch as unknown as WhatsappFetch)
  let response: Awaited<ReturnType<WhatsappFetch>>
  try {
    response = await doFetch(whatsappMessagesUrl(input.env), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.env.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5_000),
    })
  } catch {
    return {
      sendKey: input.sendKey,
      accepted: false,
      providerReference: null,
      error: 'network_error',
      providerCode: null,
    }
  }
  if (response.ok) {
    let providerReference: string | null = null
    try {
      const body = (await response.json()) as { messages?: Array<{ id?: unknown }> }
      const id = body.messages?.[0]?.id
      providerReference = typeof id === 'string' && id.trim() !== '' ? id : null
    } catch {
      providerReference = null
    }
    return {
      sendKey: input.sendKey,
      accepted: true,
      providerReference,
      error: null,
      providerCode: null,
    }
  }
  let providerCode: number | null = null
  try {
    const body = (await response.json()) as { error?: { code?: unknown } }
    const code = body.error?.code
    providerCode = typeof code === 'number' ? code : null
  } catch {
    providerCode = null
  }
  return {
    sendKey: input.sendKey,
    accepted: false,
    providerReference: null,
    error: 'http_error',
    providerCode,
  }
}
