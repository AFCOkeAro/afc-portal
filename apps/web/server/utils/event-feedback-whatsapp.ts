import type { H3Event } from 'h3'
import { directusFetch } from './directus'

/**
 * Event feedback collected from WhatsApp replies (Dec 2026).
 *
 * When an event has `feedback_enabled` and `feedback_whatsapp_mode` on, an
 * inbound WhatsApp text reply from a registered phone is captured as an
 * event_feedback row with source `whatsapp`. The public link form remains
 * unchanged for email, SMS and other channels.
 *
 * Matching is fail-closed and never logs message content or phone numbers:
 * the sender phone is matched to their latest registration whose event is
 * open for WhatsApp feedback (feedback enabled + mode on + event has begun).
 * Message body is stored on the row (staff-only read), never in logs.
 */

export interface InboundWhatsappLike {
  from?: string
  text?: { body?: string }
  button?: { payload?: string; text?: string }
  interactive?: {
    button_reply?: { id?: string; title?: string }
    list_reply?: { id?: string; title?: string }
  }
}

export function inboundWhatsappText(inbound: InboundWhatsappLike): string {
  const value =
    inbound.text?.body ??
    inbound.interactive?.button_reply?.title ??
    inbound.interactive?.button_reply?.id ??
    inbound.interactive?.list_reply?.title ??
    inbound.interactive?.list_reply?.id ??
    inbound.button?.text ??
    inbound.button?.payload ??
    ''
  return String(value).trim()
}

export function whatsappPhoneCandidates(from: string | null | undefined): string[] {
  const digits = String(from ?? '').replace(/\D/g, '')
  if (digits.length < 7) return []
  const national = digits.startsWith('234') ? `0${digits.slice(3)}` : digits
  return [...new Set([digits, national, `+${digits}`, `+${national}`])]
}

export function parseFeedbackReply(text: string): {
  rating: number | null
  message: string | null
} {
  const clean = text.trim().slice(0, 4000)
  if (clean === '') return { rating: null, message: null }
  const onlyRating = clean.match(/^([1-5])(?:\s*\/\s*5)?$/)
  if (onlyRating) return { rating: Number(onlyRating[1]), message: null }
  const leadingRating = clean.match(/^([1-5])\s*[-–—:.)]\s*(.+)$/s)
  if (leadingRating) {
    return {
      rating: Number(leadingRating[1]),
      message: (leadingRating[2] ?? '').trim().slice(0, 4000) || null,
    }
  }
  return { rating: null, message: clean }
}

function isAttendOrStop(text: string): boolean {
  if (/^ATTEND:/i.test(text) || /^i\s+will\s+attend/i.test(text)) return true
  const upper = text.toUpperCase().trim()
  return (
    upper === 'STOP' ||
    upper === 'STOP ALL' ||
    upper === 'UNSUBSCRIBE' ||
    upper === 'CANCEL'
  )
}

interface RegistrationCandidate {
  id: string
  event: string
  branch: string | null
  person: string | null
  registrant_first_name: string | null
  registrant_last_name: string | null
  ticket_code: string | null
}

interface EventFeedbackEvent {
  id: string
  title: string
  start_at: string | null
  branch: string | null
  feedback_enabled: boolean | null
  feedback_whatsapp_mode: boolean | null
}

export type WhatsappFeedbackOutcome =
  | 'recorded'
  | 'skipped_no_text'
  | 'skipped_attend_or_stop'
  | 'skipped_no_registration'
  | 'skipped_no_event'

export async function recordWhatsappFeedbackReply(
  event: H3Event,
  serverToken: string,
  inbound: InboundWhatsappLike,
): Promise<{
  outcome: WhatsappFeedbackOutcome
  eventId?: string
  registrationId?: string
}> {
  const text = inboundWhatsappText(inbound)
  if (text === '') return { outcome: 'skipped_no_text' }
  if (isAttendOrStop(text)) return { outcome: 'skipped_attend_or_stop' }

  const candidates = whatsappPhoneCandidates(inbound.from)
  if (candidates.length === 0) return { outcome: 'skipped_no_registration' }

  const regFields =
    'id,event,branch,person,registrant_first_name,registrant_last_name,ticket_code'
  const byPhone = await directusFetch<{ data: RegistrationCandidate[] }>(
    event,
    '/items/event_registrations',
    {
      accessToken: serverToken,
      query: {
        filter: { phone: { _in: candidates } },
        fields: regFields,
        sort: '-created_at',
        limit: 10,
      },
    },
  ).catch(() => ({ data: [] }))
  let registrations: RegistrationCandidate[] = byPhone.data ?? []

  if (registrations.length === 0) {
    // Some registrations carry the person link with no phone snapshot; match
    // the sender phone against the people record, then that person's latest
    // registrations.
    const people = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/people',
      {
        accessToken: serverToken,
        query: {
          filter: { phone: { _in: candidates } },
          fields: 'id',
          limit: 10,
        },
      },
    ).catch(() => ({ data: [] }))
    const personIds = (people.data ?? []).map((row) => String(row.id))
    if (personIds.length > 0) {
      const byPerson = await directusFetch<{ data: RegistrationCandidate[] }>(
        event,
        '/items/event_registrations',
        {
          accessToken: serverToken,
          query: {
            filter: { person: { _in: personIds } },
            fields: regFields,
            sort: '-created_at',
            limit: 10,
          },
        },
      ).catch(() => ({ data: [] }))
      registrations = byPerson.data ?? []
    }
  }
  if (registrations.length === 0) return { outcome: 'skipped_no_registration' }

  const eventIds = [...new Set(registrations.map((row) => row.event).filter(Boolean))]
  const eventsRes = await directusFetch<{ data: EventFeedbackEvent[] }>(
    event,
    '/items/events',
    {
      accessToken: serverToken,
      query: {
        filter: { id: { _in: eventIds } },
        fields: 'id,title,start_at,branch,feedback_enabled,feedback_whatsapp_mode',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] }))
  const eventsById = new Map((eventsRes.data ?? []).map((row) => [String(row.id), row]))
  const now = Date.now()
  const eligible = registrations
    .map((registration) => ({
      registration,
      eventRow: eventsById.get(String(registration.event)),
    }))
    .filter(({ eventRow }) => {
      if (!eventRow) return false
      if (
        eventRow.feedback_enabled !== true ||
        eventRow.feedback_whatsapp_mode !== true
      ) {
        return false
      }
      const start = eventRow.start_at ? Date.parse(eventRow.start_at) : Number.NaN
      return Number.isFinite(start) && start <= now
    })
    .sort((a, b) => {
      const at = Date.parse(a.eventRow?.start_at ?? '')
      const bt = Date.parse(b.eventRow?.start_at ?? '')
      return (Number.isFinite(bt) ? bt : 0) - (Number.isFinite(at) ? at : 0)
    })
  const chosen = eligible[0]
  if (!chosen || !chosen.eventRow) return { outcome: 'skipped_no_event' }

  const { registration, eventRow } = chosen
  const branchId = registration.branch || eventRow.branch || null
  let zoneId: string | null = null
  if (branchId) {
    const branch = await directusFetch<{
      data: { zone: string | null } | null
    }>(event, `/items/branches/${branchId}`, {
      accessToken: serverToken,
      query: { fields: 'zone' },
    }).catch(() => ({ data: null }))
    zoneId = branch.data?.zone ? String(branch.data.zone) : null
  }
  const parsed = parseFeedbackReply(text)
  if (parsed.rating === null && parsed.message === null) {
    return { outcome: 'skipped_no_text' }
  }
  const name =
    `${registration.registrant_first_name ?? ''} ${registration.registrant_last_name ?? ''}`.trim() ||
    null
  const digits = String(inbound.from ?? '').replace(/\D/g, '')
  const body: Record<string, unknown> = {
    event: String(eventRow.id),
    branch: branchId,
    zone: zoneId,
    name,
    message: parsed.message,
    rating: parsed.rating,
    contact: digits ? `+${digits}` : null,
    ticket_code: registration.ticket_code || null,
    registration: String(registration.id),
    source: 'whatsapp',
  }
  await directusFetch(event, '/items/event_feedback', {
    method: 'POST',
    accessToken: serverToken,
    body,
  })
  return {
    outcome: 'recorded',
    eventId: String(eventRow.id),
    registrationId: String(registration.id),
  }
}
