import type { ParticipantCategory, RegistrationStatus } from '@afc/shared'
import { escapeHtml, substituteEmailTokens, compileMjml } from './email-template'
import { ticketQrLink, type WhatsappTemplateComponent } from './whatsapp-transport'

/**
 * Registration messaging helpers (AFC-1352).
 *
 * Pure render/resolve functions shared by the individual resend route, the
 * event segment-send route and their list endpoint. Nothing here sends: the
 * routes own the SMTP / WhatsApp transport and the per-row result report.
 *
 * Tokens are resolved from the registration + event rows the staff list
 * already shows. A template whose declared variables cannot be resolved for a
 * recipient is skipped rather than sent with a blank greeting.
 */

export interface MessagingRegistration {
  id: string
  event: string
  person?: string | null
  registrant_first_name: string
  registrant_last_name: string
  email: string | null
  phone: string | null
  ticket_code: string | null
  registration_status: RegistrationStatus
  participant_category: ParticipantCategory | null
  age_group?: string | null
  branch?: string | null
  /** Assigned event team id (event_teams); null until the Teams tab assigns one. */
  team?: string | null
}

export interface MessagingEvent {
  id: string
  title: string
  start_at: string
  end_at: string | null
  location: string | null
  /** v6 {{5}} — event address (area detail under the venue line). */
  address?: string | null
}

export interface MessagingTemplate {
  id: string
  key: string
  channel: 'email' | 'whatsapp' | 'sms'
  category: string | null
  subject: string | null
  body: string | null
  mjml: string | null
  html: string | null
  variables: string[] | null
  approval_status: string | null
  provider_template_id: string | null
  active: boolean | null
}

export type MessageComponent = WhatsappTemplateComponent

const STATUS_LABELS: Record<RegistrationStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  waitlisted: 'Waitlisted',
  cancelled: 'Cancelled',
  attended: 'Attended',
  no_show: 'No show',
}

const CATEGORY_LABELS: Record<ParticipantCategory, string> = {
  participant: 'Participant',
  speaker: 'Speaker',
  senior_friend: 'Senior friend',
  volunteer: 'Volunteer',
}

export function registrationName(row: MessagingRegistration): string {
  return `${row.registrant_first_name ?? ''} ${row.registrant_last_name ?? ''}`.trim()
}

export function formatEventLine(eventRow: MessagingEvent): string {
  const start = eventRow.start_at
    ? new Date(eventRow.start_at).toLocaleString('en-NG', {
        timeZone: 'Africa/Lagos',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : ''
  return [start, eventRow.location ?? ''].filter(Boolean).join(' · ')
}

export function registrationTokenValues(
  row: MessagingRegistration,
  eventRow: MessagingEvent,
  options: {
    branchName?: string | null
    qrBaseUrl?: string | null
    teamName?: string | null
  } = {},
): Record<string, string> {
  const name = registrationName(row)
  const first = (row.registrant_first_name ?? '').trim()
  const start = eventRow.start_at ? new Date(eventRow.start_at) : null
  const eventDate =
    start && !Number.isNaN(start.getTime())
      ? start.toLocaleDateString('en-NG', {
          timeZone: 'Africa/Lagos',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : ''
  const category = row.participant_category ?? 'participant'
  const eventDateTime =
    start && !Number.isNaN(start.getTime())
      ? start.toLocaleString('en-NG', {
          timeZone: 'Africa/Lagos',
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : ''
  return {
    name,
    first_name: first,
    invitee_name: name,
    event_name: eventRow.title ?? '',
    event_title: eventRow.title ?? '',
    event_date: eventDate,
    event_date_time: eventDateTime,
    event_datetime: formatEventLine(eventRow),
    event_line: formatEventLine(eventRow),
    event_overview: formatEventLine(eventRow),
    event_location: eventRow.location ?? '',
    event_venue: eventRow.location ?? 'Venue to be confirmed',
    event_area: eventRow.address ?? 'Address to be confirmed',
    branch_name: options.branchName ?? '',
    team: options.teamName ?? '',
    team_name: options.teamName ?? '',
    ticket_code: row.ticket_code ?? '',
    status: STATUS_LABELS[row.registration_status] ?? row.registration_status,
    participant_category: CATEGORY_LABELS[category] ?? category,
    participant_type: CATEGORY_LABELS[category] ?? category,
    qr_link:
      row.ticket_code && options.qrBaseUrl
        ? (ticketQrLink(options.qrBaseUrl, row.ticket_code) ?? '')
        : '',
  }
}

/** Template variables that this recipient cannot fill. */
export function templateMissingVariables(
  template: Pick<MessagingTemplate, 'variables'>,
  values: Record<string, string>,
): string[] {
  return (template.variables ?? []).filter(
    (name) => String(values[name] ?? '').trim() === '',
  )
}

export function isTicketTemplate(template: Pick<MessagingTemplate, 'key'>): boolean {
  return (
    template.key === 'ticket_confirmation_email' ||
    template.key === 'ticket_confirmation_wa' ||
    template.key === 'ticket_confirmation_wa_v4' ||
    template.key === 'ticket_confirmation_wa_v5' ||
    template.key === 'ticket_confirmation_wa_v6'
  )
}

export function templateHasQrImage(template: Pick<MessagingTemplate, 'key'>): boolean {
  return template.key === 'ticket_confirmation_email'
}

export interface RenderedEmail {
  subject: string
  text: string
  html: string
}

/** Wrap a plain-text body in the house email shell (used for legacy rows). */
function plainTextEmailHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map(
      (block) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.7;">${escapeHtml(block).replace(/\n/g, '<br>')}</p>`,
    )
    .join('')
  return `<div style="margin:0;padding:0;background:#F3F6FC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#090B19;">
  <div style="max-width:600px;margin:0 auto;padding:24px;">
    <div style="background:#1A63B4;border-radius:16px 16px 0 0;padding:28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.85;">Apostolic Faith Church, Oke Aro</div>
    </div>
    <div style="background:#ffffff;padding:28px;border:1px solid #E8F0FA;border-top:0;">${paragraphs}</div>
    <div style="background:#29186B;border-radius:0 0 16px 16px;padding:18px 28px;color:#ffffff;font-size:12px;">YDD Lagos North · events@afcokearo.org</div>
  </div>
</div>`
}

/** Render one email template row with this recipient's token values. */
export function renderEmailRow(
  template: MessagingTemplate,
  values: Record<string, string>,
): RenderedEmail {
  const subject = substituteEmailTokens(template.subject || 'AFC Oke Aro event', values)
  const text = substituteEmailTokens(template.body || '', values)
  let html = ''
  if (template.mjml) {
    try {
      html = compileMjml(substituteEmailTokens(template.mjml, values))
    } catch {
      html = ''
    }
  }
  if (!html && template.html) html = substituteEmailTokens(template.html, values)
  if (!html.trim()) html = plainTextEmailHtml(text)
  return { subject, text, html }
}

/**
 * WhatsApp body components in the order the template's `variables` array
 * declares. The provider template has positional {{1}}..{{n}} slots, so this
 * order is the contract. The ticket template additionally carries the QR
 * image header.
 */
export function whatsappComponentsForTemplate(
  template: MessagingTemplate,
  values: Record<string, string>,
  qrLink: string | null,
): MessageComponent[] {
  const components: WhatsappTemplateComponent[] = []
  if (
    (template.key === 'ticket_confirmation_wa' ||
      template.key === 'ticket_confirmation_wa_v4' ||
      template.key === 'ticket_confirmation_wa_v5' ||
      template.key === 'ticket_confirmation_wa_v6') &&
    qrLink
  ) {
    components.push({
      type: 'header',
      parameters: [{ type: 'image', image: { link: qrLink } }],
    })
  }
  const variables = template.variables ?? []
  if (variables.length > 0) {
    components.push({
      type: 'body',
      parameters: variables.map((name) => ({
        type: 'text' as const,
        text: String(values[name] ?? '').trim(),
      })),
    })
  }
  if (
    template.key === 'ticket_confirmation_wa_v5' ||
    template.key === 'ticket_confirmation_wa_v6'
  ) {
    const ticketCode = String(values.ticket_code ?? '').trim()
    if (ticketCode !== '') {
      components.push({
        type: 'button',
        sub_type: 'url',
        index: '0',
        parameters: [{ type: 'text' as const, text: ticketCode }],
      })
      // v6 only: v5's approved template has no third button, so a button-2
      // component would be rejected against it.
      if (template.key === 'ticket_confirmation_wa_v6') {
        components.push({
          type: 'button',
          sub_type: 'quick_reply',
          index: '2',
          parameters: [{ type: 'payload' as const, payload: `ATTEND:${ticketCode}` }],
        })
      }
    }
  }
  return components
}
