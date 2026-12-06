import { directusFetch } from './directus'

/**
 * Communication history writer (comms history UI).
 *
 * Every staff-visible send lands one `communications` header plus one
 * `communication_recipients` row: date/time (sent_at/created_at), recipient
 * (contact_value), platform/channel, delivery status, and open status
 * (delivered_at/read_at, advanced by the WhatsApp webhook receipts). No
 * message content is stored — `message_rendered` carries only the template
 * or provider reference that identifies the message, never PII.
 *
 * Best-effort by design: logging never throws and never changes a send
 * outcome. A logging failure is reported through the caller's `log`
 * callback as ids and reason codes only.
 *
 * CHECK-constraint contract (mirrors the table guards): a send state
 * (sent) or a provider refusal (failed) always carries a real
 * consent_basis and a null exclusion_reason. Excluded rows are never
 * written here — the gates record those before any send is attempted.
 */

export type CommsLogChannel = 'whatsapp' | 'sms' | 'email'

export type CommsLogStatus = 'sent' | 'failed'

export type CommsLogConsentBasis =
  'explicit_opt_in' | 'guardian' | 'legitimate_interest' | 'inviter_vouched'

export type CommsLogSourceKind =
  'manual' | 'campaign' | 'invite' | 'welcome_form' | 'birthday_webhook'

export interface CommsLogInput {
  channel: CommsLogChannel
  /** Stored recipient contact (phone or email). Never logged elsewhere. */
  contact: string
  contactHash?: string | null
  consentBasis: CommsLogConsentBasis
  status: CommsLogStatus
  /** Meta wamid on accept; null on any failure. */
  providerReference?: string | null
  /** Stable reason code on failure (never a provider payload echo). */
  errorDetail?: string | null
  /** Template key or provider name identifying the message. No PII. */
  messageRef?: string | null
  campaign?: string | null
  eventInvite?: string | null
  /** Event the message was sent for (dashboard + history filters). */
  event?: string | null
  branch?: string | null
  sourceKind?: CommsLogSourceKind
  consentPolicy?: 'marketing_only' | 'operational_essential' | 'mixed'
}

export interface CommsLogHeader {
  source_kind: CommsLogSourceKind
  event: string | null
  campaign: string | null
  campaign_step: null
  campaign_run: null
  event_invite: string | null
  consent_policy: 'marketing_only' | 'operational_essential' | 'mixed'
  branch: string | null
  status: 'sent' | 'failed'
  estimated_cost: null
  created_by: null
}

export interface CommsLogRecipient {
  communication: string
  contact_value: string
  contact_hash: string | null
  channel: CommsLogChannel
  consent_basis: CommsLogConsentBasis
  message_rendered: string | null
  status: CommsLogStatus
  exclusion_reason: null
  provider_message_id: string | null
  error_detail: string | null
  sent_at: string | null
  delivered_at: null
  read_at: null
}

/** Pure row builders: unit-testable, no network. */
function nullIfBlank(value: string | null | undefined): string | null {
  const text = String(value ?? '').trim()
  return text === '' ? null : text
}

export function buildCommsLogRows(
  input: CommsLogInput,
  now: string,
): { header: CommsLogHeader; recipient: Omit<CommsLogRecipient, 'communication'> } {
  const header: CommsLogHeader = {
    source_kind: input.sourceKind ?? 'manual',
    event: nullIfBlank(input.event),
    campaign: input.campaign ?? null,
    campaign_step: null,
    campaign_run: null,
    event_invite: input.eventInvite ?? null,
    consent_policy: input.consentPolicy ?? 'operational_essential',
    branch: input.branch ?? null,
    status: input.status,
    estimated_cost: null,
    created_by: null,
  }
  const recipient = {
    contact_value: input.contact,
    contact_hash: input.contactHash ?? null,
    channel: input.channel,
    consent_basis: input.consentBasis,
    message_rendered: input.messageRef ?? null,
    status: input.status,
    exclusion_reason: null,
    provider_message_id: input.providerReference ?? null,
    error_detail: input.status === 'failed' ? (input.errorDetail ?? 'send_failed') : null,
    sent_at: input.status === 'sent' ? now : null,
    delivered_at: null,
    read_at: null,
  }
  return { header, recipient }
}

export async function logCommsSend(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  input: CommsLogInput,
  log: (line: string) => void = () => {},
): Promise<{ communication: string; recipient: string } | null> {
  try {
    if (!serverToken) return null
    const contact = String(input.contact ?? '').trim()
    if (contact === '') return null
    const now = new Date().toISOString()
    const { header, recipient } = buildCommsLogRows(input, now)
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/communications',
      { method: 'POST', accessToken: serverToken, body: header },
    )
    const communicationId = created.data?.id
    if (!communicationId) return null
    const createdRecipient = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/communication_recipients',
      {
        method: 'POST',
        accessToken: serverToken,
        body: { ...recipient, communication: communicationId },
      },
    )
    const recipientId = createdRecipient.data?.id
    if (!recipientId) return null
    log(
      JSON.stringify({
        event: 'comms_log',
        communication_id: communicationId,
        channel: input.channel,
        status: input.status,
      }),
    )
    return { communication: communicationId, recipient: recipientId }
  } catch {
    log(
      JSON.stringify({
        event: 'comms_log',
        channel: input.channel,
        status: 'failed',
        reason: 'log_write_failed',
      }),
    )
    return null
  }
}
