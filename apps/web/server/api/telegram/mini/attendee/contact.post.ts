import { z } from 'zod'
import { directusFetch } from '../../../../utils/directus'
import { telegramBotServerToken } from '../../../../utils/telegram-bot'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import { findAttendeeEventAccess } from '../../../../utils/event-attendee'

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

/**
 * POST /api/telegram/mini/attendee/contact — resolve another participant's
 * badge QR (ticket code) to contact details for an attendee of the same event.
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
        fields:
          'id,event,person,registrant_first_name,registrant_last_name,email,phone,ticket_code,registration_status,participant_category,branch,team',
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
  const personId = target.person ? String(target.person) : null
  const [personRes, branchRes, teamRes] = await Promise.all([
    personId
      ? directusFetch<{
          data: {
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
            email?: string | null
            phone?: string | null
            alternate_phone?: string | null
          } | null
        }>(event, `/items/people/${personId}`, {
          accessToken: token,
          query: {
            fields: 'first_name,last_name,preferred_name,email,phone,alternate_phone',
          },
        }).catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
    target.branch
      ? directusFetch<{ data: { name?: string | null } | null }>(
          event,
          `/items/branches/${String(target.branch)}`,
          { accessToken: token, query: { fields: 'name' } },
        ).catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
    target.team
      ? directusFetch<{ data: { name?: string | null } | null }>(
          event,
          `/items/event_teams/${String(target.team)}`,
          { accessToken: token, query: { fields: 'name' } },
        ).catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
  ])
  const person = personRes.data
  const firstName =
    String(target.registrant_first_name ?? '').trim() ||
    String(person?.preferred_name ?? person?.first_name ?? '').trim()
  const lastName =
    String(target.registrant_last_name ?? '').trim() ||
    String(person?.last_name ?? '').trim()
  const name = `${firstName} ${lastName}`.trim() || 'Participant'
  return {
    data: {
      event: context.event.id,
      event_title: context.event.title,
      registration_id: String(target.id),
      ticket_code: target.ticket_code ? String(target.ticket_code) : code,
      name,
      first_name: firstName,
      last_name: lastName,
      email:
        (target.email ? String(target.email).trim() : '') ||
        String(person?.email ?? '').trim() ||
        null,
      phone:
        (target.phone ? String(target.phone).trim() : '') ||
        String(person?.phone ?? '').trim() ||
        String(person?.alternate_phone ?? '').trim() ||
        null,
      branch_name: branchRes.data?.name ? String(branchRes.data.name) : null,
      team_name: teamRes.data?.name ? String(teamRes.data.name) : null,
      participant_category: target.participant_category
        ? String(target.participant_category)
        : null,
      is_self: String(target.person ?? '') === String(access.personId),
    },
  }
})
