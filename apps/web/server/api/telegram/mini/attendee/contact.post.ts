import { z } from 'zod'
import { directusFetch } from '../../../../utils/directus'
import { telegramBotServerToken } from '../../../../utils/telegram-bot'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import {
  findAttendeeEventAccess,
  loadAttendeeContactDetails,
} from '../../../../utils/event-attendee'
import {
  attendeeDownloadUrl,
  signAttendeeDownload,
} from '../../../../utils/telegram-attendee-download'

const schema = z.object({
  event: z.string().uuid('Choose an event'),
  ticket_code: z.string().trim().min(1, 'Scan a participant badge').max(300),
})

/** Pull the badge code out of a raw QR value (plain ticket or ticket URL). */
function normalizeScannedTicket(raw: string): string {
  const text = raw.trim()
  try {
    const url = new URL(text)
    const match = /\/(?:api\/)?tickets\/qr\/([^/?#]+)/i.exec(url.pathname)
    if (match?.[1]) return decodeURIComponent(match[1]).trim()
  } catch {
    // Plain ticket code below.
  }
  return text.replace(/\s+/g, '')
}

function vcardFilename(name: string): string {
  const base = name
    .trim()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
  return `${base || 'contact'}.vcf`
}

/**
 * POST /api/telegram/mini/attendee/contact — resolve another participant's
 * badge QR (ticket code) to contact details + a signed vCard download URL for
 * an attendee of the same event.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store, max-age=0')
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.personId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This chat is not linked to a church person record',
      data: { code: 'attendee_forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event).catch(() => ({})))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: parsed.error.issues[0]?.message ?? 'Scan a badge first',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  const code = normalizeScannedTicket(form.ticket_code)
  if (!code) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Scan a participant badge first',
      data: { code: 'validation_error' },
    })
  }
  const token = await telegramBotServerToken(event)
  const context = await findAttendeeEventAccess(event, token, access.personId, form.event)
  if (!context) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only attendees registered for this event can scan badges',
      data: { code: 'attendee_forbidden' },
    })
  }
  const candidates = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_registrations',
    {
      accessToken: token,
      query: {
        filter: {
          event: { _eq: form.event },
          ticket_code: { _icontains: code },
          registration_status: { _in: ['confirmed', 'attended', 'no_show'] },
        },
        fields: 'id,event,person,ticket_code,registration_status',
        limit: 10,
      },
    },
  )
    .then((res) => res.data ?? [])
    .catch(() => null)
  if (candidates === null) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The registration store is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
  const target = candidates.find((row) => {
    if (String(row.registration_status ?? '') === 'cancelled') return false
    return (
      String(row.ticket_code ?? '')
        .trim()
        .toUpperCase() === code.toUpperCase()
    )
  })
  if (!target) {
    throw createError({
      statusCode: 404,
      statusMessage: 'No participant badge matches that code for this event',
      data: { code: 'participant_not_found' },
    })
  }
  const details = await loadAttendeeContactDetails(
    event,
    token,
    form.event,
    String(target.id),
    access.personId,
    context.event.title,
  )
  if (!details) {
    throw createError({
      statusCode: 404,
      statusMessage: 'No participant badge matches that code for this event',
      data: { code: 'participant_not_found' },
    })
  }
  const downloadToken = signAttendeeDownload(event, {
    kind: 'contact',
    personId: access.personId,
    eventId: form.event,
    registrationId: details.registration_id,
    filename: vcardFilename(details.name),
  })
  const vcardUrl = attendeeDownloadUrl(
    event,
    '/api/telegram/mini/attendee/contact/vcard',
    downloadToken,
  )
  return {
    data: {
      ...details,
      vcard_url: vcardUrl,
    },
  }
})
