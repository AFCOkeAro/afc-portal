/**
 * Registration confirmation hook — transactional email/SMS with ticket code
 * (AFC-1286, parent AFC-1283 audit follow-up).
 *
 * POST /api/register returned `{ id, ticket_code, registration_status }` but
 * nothing notified the registrant afterwards: the only confirmation was the
 * success card in `apps/web/pages/register.vue`. This module is the
 * server-side send path the register route calls after a successful create.
 *
 * SHAPE (deliberate, mirrors `campaign-tick.ts`):
 *
 * - Pure builders (`buildConfirmationEmail`, `buildConfirmationSms`,
 *   `resolveConfirmationRecipients`) hold every rule and are unit-tested
 *   without Directus, secrets, or network.
 * - Transports are stubs that record instead of sending. Procurement (SMTP
 *   credential, Termii sender ID, template approval) is out of scope, so a
 *   stub is the only honest transport in this tree. Swapping a stub for the
 *   real provider is a transport change, never a rule change: every rule
 *   below keeps the same contract.
 * - The hook is BEST-EFFORT and never blocks the registration response. A
 *   mail failure answers `failed` in the confirmation field; it never turns
 *   a successful registration into a 500. When volume grows, move the send
 *   into the Directus Flow `registration_confirmation`
 *   (`services/directus/flows/registration_confirmation.json`) so the
 *   Notifier worker owns delivery; the builders here stay the content
 *   authority either way.
 *
 * PROVIDER (build-vs-buy lens, infra-spec §8: Resend free / Postmark $0-15):
 *
 * - Prototype: Resend free tier over SMTP (no card, ~3k emails/month — far
 *   above the Youth Summit / Teen Camp registration volume). Wire as the
 *   SMTP DSN behind `EMAIL_SMTP_*` (services/directus/.env.example); the
 *   transport swap is a DSN change, not a code change.
 * - Production if volume or deliverability demands it: Postmark ($15 for
 *   10k emails/month), same SMTP swap. Revisit only if sustained sends
 *   exceed the free tier.
 * - SMS stays stubbed until the Termii sender ID is procured
 *   (integrations-spec §4, ADR-0009 procurement lead time). The SMS text
 *   builder ships now so the content rule is pinned; the transport flips
 *   when procurement lands.
 *
 * MAUTIC SCOPE (adr-mautic-vs-in-app): Youth Summit / Teen Camp comms do NOT
 * go through Mautic. The ADR rejects Mautic (second contact store, second
 * database engine, sync forever) and reaffirms in-app for all eight campaign
 * families. This hook is TRANSACTIONAL ONLY — one registration receipt per
 * signup — and lives inside the same in-app decision. No broadcast, drip,
 * or marketing content passes through here.
 *
 * SECURITY lens:
 *
 * - Least privilege: the send credential is a send-only SMTP/API key stored
 *   as an env secret at deploy (Paperclip secret flow), never in the repo,
 *   never in the database. The anonymous register path never sees it — the
 *   send runs server-side after the public-token create.
 * - No PII in logs: `formatConfirmationLog` carries the registration id,
 *   channel, outcome and reason only. It never carries email, phone, name,
 *   ticket code, or rendered text. The ticket code is a check-in bearer and
 *   is treated like a secret in logs.
 *
 * OBSERVABILITY lens: every attempt increments `confirmationMetrics`
 * (attempted/sent/failed/skipped); failures log a structured
 * `registration_confirmation` line with outcome + reason so delivery
 * failures are countable without reading message content.
 *
 * Retention-gate note: this file deals in counts only and names no duration
 * literals, so `scripts/retention-literal-gate.sh` stays clean.
 */

import type { H3Event } from 'h3'
import { logCommsSend } from './communication-log'
import { directusFetch } from './directus'
import {
  resolveTicketChannel,
  type TicketBlockReason,
  type TicketRecipient,
  type TicketTemplateRef,
} from './ticket-delivery'
import {
  buildTicketWhatsappComponents,
  formatWhatsappEventDate,
  type WhatsappSendOutcome,
  type WhatsappTemplateComponent,
} from './whatsapp-transport'

export type ConfirmationChannel = 'email' | 'sms'

export type ConfirmationOutcome = 'sent' | 'failed' | 'skipped'

export type ConfirmationSkipReason = 'no_recipient' | null

export interface ConfirmationInput {
  registrationId: string
  registrantFirstName: string
  eventTitle: string
  eventStartAt: string | null
  eventEndAt?: string | null
  eventLocation: string | null
  /** v6 {{5}} — event address (area detail under the venue line). */
  eventAddress?: string | null
  ticketCode: string | null
  registrationStatus: 'pending' | 'confirmed' | 'waitlisted'
  ageGroup: string
  guardianName: string | null
}

export interface ConfirmationRecipients {
  /** Registrant email, else guardian email for a minor, else null. */
  emailTo: string | null
  /** Registrant phone, else guardian phone, else null (SMS path). */
  smsTo: string | null
  skipReason: ConfirmationSkipReason
}

export interface ConfirmationEmail {
  subject: string
  text: string
  html: string
}

export interface ConfirmationLogFields {
  registrationId: string
  channel: ConfirmationChannel
  outcome: ConfirmationOutcome
  reason: string | null
}

/**
 * Minor rule for confirmation copy (mirrors the registration schema:
 * child/teen groups, plus unknown-without-proof treated as minor per F5).
 * An unknown age group gets the guardian paragraph too — the safe default
 * when age is unstated is to assume a guardian is in the loop.
 */
export function isMinorConfirmation(ageGroup: unknown): boolean {
  return ageGroup === 'child' || ageGroup === 'teen' || ageGroup === 'unknown'
}

function firstNameOf(name: unknown): string {
  const text = String(name ?? '').trim()
  return text || 'Friend'
}

function eventLine(input: ConfirmationInput): string {
  const date = (input.eventStartAt ?? '').slice(0, 10) || 'date to be confirmed'
  const place = (input.eventLocation ?? '').trim() || 'venue to be confirmed'
  return `${input.eventTitle} · ${date} · ${place}`
}

function statusLine(status: 'pending' | 'confirmed' | 'waitlisted'): string {
  return status === 'waitlisted'
    ? 'You are on the waitlist. We will confirm your place if one opens up — keep this code either way.'
    : 'Your place is registered. Show this code at the welcome desk for check-in.'
}

function guardianParagraph(input: ConfirmationInput): string {
  const guardian = (input.guardianName ?? '').trim()
  const addressed = guardian ? `Dear ${guardian}, ` : ''
  return (
    `${addressed}this registration is for a minor and was received with guardian consent. ` +
    'A guardian should accompany the child to the venue and remain reachable during the event.'
  )
}

/** Minimal HTML escaping for the interpolated fields (names/titles are user input). */
export function escapeConfirmationHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Transactional receipt content. Carries the ticket code, the event details
 * (title/date/venue), the status line, and the guardian paragraph for
 * minors — the four items the issue requires. No medical, allergy, or
 * emergency-contact detail ever enters the message.
 */
export function buildConfirmationEmail(input: ConfirmationInput): ConfirmationEmail {
  const ticket =
    (input.ticketCode ?? '').trim() || 'pending — shown on the confirmation page'
  const subject = `Your registration for ${input.eventTitle}: ticket ${ticket}`
  const lines = [
    `Hello ${firstNameOf(input.registrantFirstName)},`,
    '',
    `Thank you for registering for ${eventLine(input)}.`,
    statusLine(input.registrationStatus),
    '',
    `Ticket code: ${ticket}`,
  ]
  if (isMinorConfirmation(input.ageGroup)) {
    lines.push('', guardianParagraph(input))
  }
  lines.push(
    '',
    'If you did not make this registration, please reply to this email so we can remove it.',
  )
  const text = lines.join('\n')
  const htmlBody = lines
    .map((line) => (line === '' ? '<br>' : `<p>${escapeConfirmationHtml(line)}</p>`))
    .join('\n')
  const html =
    `<div><p><strong>${escapeConfirmationHtml(input.eventTitle)}</strong></p>` +
    `${htmlBody}</div>`
  return { subject, text, html }
}

/** Short-form receipt for the SMS path (Termii transport lands later). */
export function buildConfirmationSms(input: ConfirmationInput): string {
  const ticket = (input.ticketCode ?? '').trim() || 'pending'
  const date = (input.eventStartAt ?? '').slice(0, 10) || 'date TBC'
  const minor = isMinorConfirmation(input.ageGroup)
    ? ' Guardian: accompany the child to the venue.'
    : ''
  return `Apostolic Faith Church ${input.eventTitle} (${date}): ticket ${ticket}. ${statusLine(input.registrationStatus)}${minor}`.slice(
    0,
    480,
  )
}

function cleanEmail(value: unknown): string | null {
  const text = String(value ?? '').trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? text : null
}

function cleanPhone(value: unknown): string | null {
  const text = String(value ?? '')
    .trim()
    .replace(/[\s\-().]/g, '')
  return text.length >= 7 ? text : null
}

/**
 * Recipient resolution. Registrant contact wins; a minor falls back to the
 * guardian contact. Both empty means `skipped` with reason `no_recipient` —
 * the registration still succeeds, the receipt is just not sendable.
 */
export function resolveConfirmationRecipients(form: {
  email?: unknown
  phone?: unknown
  guardian_email?: unknown
  guardian_phone?: unknown
  age_group?: unknown
}): ConfirmationRecipients {
  const minor = isMinorConfirmation(form.age_group)
  const emailTo =
    cleanEmail(form.email) ?? (minor ? cleanEmail(form.guardian_email) : null)
  const smsTo = cleanPhone(form.phone) ?? (minor ? cleanPhone(form.guardian_phone) : null)
  return {
    emailTo,
    smsTo,
    skipReason: emailTo === null && smsTo === null ? 'no_recipient' : null,
  }
}

// ---------------------------------------------------------------------------
// Stubbed transports. They record instead of sending: the hook runs end to
// end with no SMTP credential, no Termii key, and no network call. Swapping
// a stub for Resend/Postmark SMTP (email) or Termii (SMS) keeps every rule
// above untouched.
// ---------------------------------------------------------------------------

export interface ConfirmationSendRequest {
  to: string
  subject: string
  text: string
  html?: string
}

export interface ConfirmationSendResult {
  to: string
  accepted: boolean
  providerReference: string
}

export interface ConfirmationTransport {
  readonly channel: ConfirmationChannel
  sent: ConfirmationSendResult[]
  send(request: ConfirmationSendRequest): Promise<ConfirmationSendResult>
}

function makeStubTransport(channel: ConfirmationChannel): ConfirmationTransport {
  const sent: ConfirmationSendResult[] = []
  return {
    channel,
    sent,
    send(request: ConfirmationSendRequest): Promise<ConfirmationSendResult> {
      const result = {
        to: request.to,
        accepted: true,
        providerReference: `stub:${channel}:${sent.length + 1}`,
      }
      sent.push(result)
      return Promise.resolve(result)
    },
  }
}

export const stubConfirmationEmail: ConfirmationTransport = makeStubTransport('email')
export const stubConfirmationSms: ConfirmationTransport = makeStubTransport('sms')

export function confirmationTransportFor(
  channel: ConfirmationChannel,
): ConfirmationTransport {
  return channel === 'email' ? stubConfirmationEmail : stubConfirmationSms
}

export function resetConfirmationStubs(): void {
  stubConfirmationEmail.sent.length = 0
  stubConfirmationSms.sent.length = 0
}

// ---------------------------------------------------------------------------
// Observability. Counters plus a structured log line. Ids, channel, outcome
// and reason only — never email, phone, name, ticket code, or message text.
// ---------------------------------------------------------------------------

export interface ConfirmationMetrics {
  attempted: number
  sent: number
  failed: number
  skipped: number
}

export const confirmationMetrics: ConfirmationMetrics = {
  attempted: 0,
  sent: 0,
  failed: 0,
  skipped: 0,
}

export function resetConfirmationMetrics(): void {
  confirmationMetrics.attempted = 0
  confirmationMetrics.sent = 0
  confirmationMetrics.failed = 0
  confirmationMetrics.skipped = 0
}

/** Structured `registration_confirmation` line: countable, PII-free. */
export function formatConfirmationLog(fields: ConfirmationLogFields): string {
  return JSON.stringify({
    event: 'registration_confirmation',
    registration_id: fields.registrationId,
    channel: fields.channel,
    outcome: fields.outcome,
    reason: fields.reason,
  })
}

/**
 * Best-effort send after a successful create. Resolves to the outcome the
 * route reports in its `confirmation` field; never throws, so a mail
 * failure can never turn a good registration into a 500. `transports` is
 * the seam for tests and for the production Resend/Postmark/Termii swap.
 */
export async function sendRegistrationConfirmation(input: {
  recipients: ConfirmationRecipients
  email: ConfirmationEmail
  smsText: string
  registrationId: string
  log?: (line: string) => void
  transports?: { email?: ConfirmationTransport; sms?: ConfirmationTransport }
}): Promise<{ confirmation: ConfirmationOutcome; reason: string | null }> {
  const emit = input.log ?? (() => {})
  if (input.recipients.skipReason) {
    confirmationMetrics.attempted += 1
    confirmationMetrics.skipped += 1
    emit(
      formatConfirmationLog({
        registrationId: input.registrationId,
        channel: 'email',
        outcome: 'skipped',
        reason: input.recipients.skipReason,
      }),
    )
    return { confirmation: 'skipped', reason: input.recipients.skipReason }
  }
  confirmationMetrics.attempted += 1
  const channel: ConfirmationChannel = input.recipients.emailTo ? 'email' : 'sms'
  const transport =
    (channel === 'email' ? input.transports?.email : input.transports?.sms) ??
    confirmationTransportFor(channel)
  try {
    if (channel === 'email') {
      await transport.send({
        to: input.recipients.emailTo!,
        subject: input.email.subject,
        text: input.email.text,
        html: input.email.html,
      })
    } else {
      await transport.send({
        to: input.recipients.smsTo!,
        subject: '',
        text: input.smsText,
      })
    }
    confirmationMetrics.sent += 1
    emit(
      formatConfirmationLog({
        registrationId: input.registrationId,
        channel,
        outcome: 'sent',
        reason: null,
      }),
    )
    return { confirmation: 'sent', reason: null }
  } catch (error) {
    confirmationMetrics.failed += 1
    const reason = error instanceof Error ? error.message.slice(0, 120) : 'send_failed'
    emit(
      formatConfirmationLog({
        registrationId: input.registrationId,
        channel,
        outcome: 'failed',
        // Provider errors can echo addresses; keep the reason shape, not the text.
        reason: 'send_failed',
      }),
    )
    return { confirmation: 'failed', reason }
  }
}

// ---------------------------------------------------------------------------
// WhatsApp ticket leg (AFC-1307a Slice 2). The board direction (AFC-1282,
// 2026-11-30) — every registrant receives their QR + ticket code on
// WhatsApp in addition to the email — rides the EXISTING gates: channel
// decisions come from `resolveTicketChannel` (ticket-delivery.ts), never a
// forked rule set. Best-effort like the email leg: a WhatsApp failure is
// logged and counted, never an error state on the registration.
// ---------------------------------------------------------------------------

/** One send attempt per minute-window; resolveTicketChannel enforces the cap. */
const ticketWhatsappMinuteWindow = { startedAtMs: 0, count: 0 }

/** Countable outcomes, PII-free (same shape as confirmationMetrics). */
export interface TicketWhatsappMetrics {
  attempted: number
  sent: number
  failed: number
  skipped: number
  skippedByReason: Partial<Record<TicketBlockReason, number>>
}

export const ticketWhatsappMetrics: TicketWhatsappMetrics = {
  attempted: 0,
  sent: 0,
  failed: 0,
  skipped: 0,
  skippedByReason: {},
}

export function resetTicketWhatsappMetrics(): void {
  ticketWhatsappMetrics.attempted = 0
  ticketWhatsappMetrics.sent = 0
  ticketWhatsappMetrics.failed = 0
  ticketWhatsappMetrics.skipped = 0
  ticketWhatsappMetrics.skippedByReason = {}
  ticketWhatsappMinuteWindow.startedAtMs = 0
  ticketWhatsappMinuteWindow.count = 0
}

/** Sends recorded in the current 60_000 ms window (cap ceiling lives upstream). */
function ticketWhatsappSendsThisMinute(now = Date.now()): number {
  if (now - ticketWhatsappMinuteWindow.startedAtMs >= 60_000) {
    ticketWhatsappMinuteWindow.startedAtMs = now
    ticketWhatsappMinuteWindow.count = 0
  }
  return ticketWhatsappMinuteWindow.count
}

/** Structured `ticket_whatsapp` line: registration id, outcome, reason only. */
export function formatTicketWhatsappLog(fields: {
  registrationId: string
  outcome: 'sent' | 'failed' | 'skipped'
  reason: string | null
}): string {
  return JSON.stringify({
    event: 'ticket_whatsapp',
    registration_id: fields.registrationId,
    outcome: fields.outcome,
    reason: fields.reason,
  })
}

/**
 * The registrant's WhatsApp recipient facts. Minor rule (F2): a minor is
 * contacted ONLY via the guardian contact — the registrant's own phone is
 * never used for a minor. Consent comes from the person's comms consent
 * records (comms_resolve_consent priority: opt-out first); a person-less
 * public registration has no consent source, so `consentWhatsapp` is false
 * and the leg records an honest `no_consent` skip. Guardian consent is the
 * consent the registration itself recorded (form.guardian_consent).
 */
export function resolveTicketWhatsappRecipient(
  form: {
    phone?: unknown
    guardian_phone?: unknown
    age_group?: unknown
    guardian_consent?: unknown
  },
  personConsent: { consentWhatsapp: boolean; optedOut: boolean } | null,
): TicketRecipient {
  const minor = isMinorConfirmation(form.age_group)
  const phone = minor ? String(form.guardian_phone ?? '') : String(form.phone ?? '')
  return {
    phone,
    consentWhatsapp: personConsent?.consentWhatsapp === true,
    consentSms: false,
    isMinor: minor,
    guardianConsent: form.guardian_consent === true,
    optedOut: personConsent?.optedOut === true,
  }
}

/** Friendly Lagos start–end range for v6 {{3}} (shared formatter, see whatsapp-transport). */
export function confirmationEventDate(input: ConfirmationInput): string {
  return formatWhatsappEventDate(input.eventStartAt, input.eventEndAt ?? null)
}

/** Template components for the v6 ticket message (7 fields + 3 buttons). */
export function buildTicketWhatsappComponentsFor(
  input: ConfirmationInput,
  qrLink: string | null,
  qrMediaId?: string | null,
  teamName?: string | null,
  flyerCode?: string | null,
): WhatsappTemplateComponent[] {
  const ticketCode = String(input.ticketCode ?? '').trim()
  return buildTicketWhatsappComponents({
    registrantName: input.registrantFirstName,
    firstName: input.registrantFirstName,
    eventName: input.eventTitle,
    eventLine: eventLine(input),
    eventDate: confirmationEventDate(input),
    eventVenue: input.eventLocation,
    eventArea: input.eventAddress ?? null,
    teamName: teamName ?? null,
    ticketCode,
    qrLink,
    qrMediaId,
    flyerCode: flyerCode ?? ticketCode,
  })
}

/** The transport seam the hook calls; injectable for tests. */
export interface TicketWhatsappSendRequest {
  /** Stored recipient phone (the hook passes the resolved channel phone). */
  to: string
  components: WhatsappTemplateComponent[]
}

export interface TicketWhatsappSendSeam {
  send(request: TicketWhatsappSendRequest): Promise<WhatsappSendOutcome>
}

/**
 * Recording stub for the seam (stub mode / default). Records instead of
 * sending — exactly like the email/SMS stubs above — so the hook runs end
 * to end before the credentials land and tests assert on recorded facts.
 */
export const stubTicketWhatsappSendSeam: TicketWhatsappSendSeam & {
  recorded: TicketWhatsappSendRequest[]
} = {
  recorded: [],
  send(request: TicketWhatsappSendRequest): Promise<WhatsappSendOutcome> {
    stubTicketWhatsappSendSeam.recorded.push(request)
    return Promise.resolve({
      sendKey: '',
      accepted: true,
      providerReference: `stub:whatsapp:${stubTicketWhatsappSendSeam.recorded.length}`,
      error: null,
      providerCode: null,
    })
  },
}

export function resetStubTicketWhatsappSeam(): void {
  stubTicketWhatsappSendSeam.recorded.length = 0
}

/**
 * The WhatsApp leg of the registration confirmation. Resolves the channel
 * with `resolveTicketChannel`, sends on the seam (live transport when the
 * deploy configured it, recording stub otherwise), and records every skip
 * reason. NEVER throws: the caller wraps nothing, a WhatsApp failure is a
 * logged outcome, and the registration response is already guaranteed by
 * the email leg.
 */
export async function sendTicketWhatsappHook(input: {
  event: H3Event
  registrationId: string
  confirmation: ConfirmationInput
  recipient: TicketRecipient
  template: TicketTemplateRef
  qrLink?: string | null
  qrMediaId?: string | null
  /** v6 {{7}} team display ("Name – Colour"); required when requireTeam is set. */
  teamName?: string | null
  /** v6 holds the WhatsApp leg until the Teams tab assigns a team. */
  requireTeam?: boolean
  seam?: TicketWhatsappSendSeam
  log?: (line: string) => void
  /**
   * Comms-history logging (comms history UI). When present, an accepted or
   * provider-refused send writes one communications header + recipient row;
   * skips are never logged. Best-effort: a log write failure never changes
   * the returned outcome.
   */
  logComms?: { serverToken: string; messageRef: string; eventId?: string }
  /**
   * Server token used to stamp event_registrations.ticket_whatsapp_sent_at on
   * an accepted live send. Callers pass it only when a live WhatsApp seam is
   * configured, so the recording stub can never mark a ticket as sent.
   */
  serverToken?: string
}): Promise<{ outcome: 'sent' | 'failed' | 'skipped'; reason: string | null }> {
  const emit = input.log ?? (() => {})
  ticketWhatsappMetrics.attempted += 1
  if (input.requireTeam === true && String(input.teamName ?? '').trim() === '') {
    ticketWhatsappMetrics.skipped += 1
    ticketWhatsappMetrics.skippedByReason['team_not_assigned'] =
      (ticketWhatsappMetrics.skippedByReason['team_not_assigned'] ?? 0) + 1
    emit(
      formatTicketWhatsappLog({
        registrationId: input.registrationId,
        outcome: 'skipped',
        reason: 'team_not_assigned',
      }),
    )
    return { outcome: 'skipped', reason: 'team_not_assigned' }
  }
  const decision = resolveTicketChannel({
    recipient: input.recipient,
    template: input.template,
    sendsThisMinute: ticketWhatsappSendsThisMinute(),
  })
  if (decision.channel !== 'whatsapp') {
    ticketWhatsappMetrics.skipped += 1
    const reason = decision.reason
    ticketWhatsappMetrics.skippedByReason[reason] =
      (ticketWhatsappMetrics.skippedByReason[reason] ?? 0) + 1
    emit(
      formatTicketWhatsappLog({
        registrationId: input.registrationId,
        outcome: 'skipped',
        reason,
      }),
    )
    return { outcome: 'skipped', reason }
  }
  const seam = input.seam ?? stubTicketWhatsappSendSeam
  const components = buildTicketWhatsappComponentsFor(
    input.confirmation,
    input.qrLink ?? null,
    input.qrMediaId ?? null,
    input.teamName ?? null,
  )
  let result: WhatsappSendOutcome
  try {
    result = await seam.send({ to: input.recipient.phone ?? '', components })
  } catch {
    // A seam that throws is still a best-effort failure, never a 500.
    result = {
      sendKey: '',
      accepted: false,
      providerReference: null,
      error: 'network_error',
      providerCode: null,
    }
  }
  if (input.logComms) {
    // Comms history: an attempted send writes one header + recipient row.
    // A send to a minor only happens with guardian consent (the channel
    // gate above enforces it), hence the guardian basis.
    const phone = String(input.recipient.phone ?? '')
    if (phone !== '') {
      await logCommsSend(input.event, input.logComms.serverToken, {
        channel: 'whatsapp',
        contact: phone,
        consentBasis: input.recipient.isMinor ? 'guardian' : 'explicit_opt_in',
        event: input.logComms.eventId ?? null,
        status: result.accepted ? 'sent' : 'failed',
        providerReference: result.providerReference,
        errorDetail: result.accepted ? null : (result.error ?? 'whatsapp_failed'),
        messageRef: input.logComms.messageRef,
      }).catch(() => null)
    }
  }
  if (result.accepted) {
    if (input.serverToken) {
      // Same marker the manual ticket resend writes: the event roster uses it
      // to show which registrations already received their WhatsApp ticket.
      await directusFetch(
        input.event,
        `/items/event_registrations/${input.registrationId}`,
        {
          method: 'PATCH',
          accessToken: input.serverToken,
          body: { ticket_whatsapp_sent_at: new Date().toISOString() },
        },
      ).catch(() => null)
    }
    ticketWhatsappMinuteWindow.count += 1
    ticketWhatsappMetrics.sent += 1
    emit(
      formatTicketWhatsappLog({
        registrationId: input.registrationId,
        outcome: 'sent',
        reason: null,
      }),
    )
    return { outcome: 'sent', reason: null }
  }
  ticketWhatsappMetrics.failed += 1
  const reason = result.error ?? 'whatsapp_failed'
  emit(
    formatTicketWhatsappLog({
      registrationId: input.registrationId,
      outcome: 'failed',
      reason,
    }),
  )
  return { outcome: 'failed', reason }
}
