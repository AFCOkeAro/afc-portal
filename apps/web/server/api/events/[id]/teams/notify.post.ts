import { createError } from 'h3'
import nodemailer from 'nodemailer'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../../utils/portal'
import { ticketQrPng } from '../../../../utils/ticket-delivery'
import { logCommsSend } from '../../../../utils/communication-log'
import { isEmailBlockedForSend } from '../../../../utils/email-bounces'
import { isMinorConfirmation } from '../../../../utils/registration-confirmation'
import { sendTicketWhatsappDelivery } from '../../../../utils/ticket-send'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { directusFetch } from '../../../../utils/directus'

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function bulletLines(value: string | null | undefined): string[] {
  return String(value ?? '')
    .split('\n')
    .map((line) => line.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean)
}

/**
 * POST /api/events/:id/teams/notify — send each assigned participant their
 * team, colour, QR, room and the event guidelines/packing list. This is the
 * email that makes the team colour useful for the bonding activity.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  requireCan(scope, 'event_registrations', 'read')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const adminToken = await directusAdminToken(event)
  const commsServerToken = String(useRuntimeConfig(event).directusServerToken ?? '')

  async function adminList<T>(
    collection: string,
    query: Record<string, unknown>,
  ): Promise<T[]> {
    const response = await directusFetch<{ data: T[] }>(event, `/items/${collection}`, {
      accessToken: adminToken,
      query,
    })
    return response.data ?? []
  }

  const eventRow = await findScopedItem<{
    id: string
    title: string
    start_at: string
    end_at: string | null
    location: string | null
    address: string | null
    guidelines_url: string | null
    guidelines_summary: string | null
  }>(event, scope, 'events', id, {
    fields: [
      'id',
      'title',
      'start_at',
      'end_at',
      'location',
      'address',
      'guidelines_url',
      'guidelines_summary',
    ],
    scope: eventScopeFilter(scope),
  })

  const teams = await adminList<{
    id: string
    name: string
    color_name: string | null
    color_hex: string | null
  }>('event_teams', {
    filter: { event: { _eq: id } },
    fields: 'id,name,color_name,color_hex',
    limit: -1,
  })
  const teamMap = new Map(teams.map((team) => [String(team.id), team]))

  const registrations = await adminList<Record<string, unknown>>('event_registrations', {
    filter: { event: { _eq: id }, team: { _nnull: true } },
    fields:
      'id,event,person,registrant_first_name,registrant_last_name,email,phone,age_group,guardian_phone,ticket_code,team,team_role,registration_status,ticket_whatsapp_sent_at',
    limit: -1,
  })

  const allocations = await adminList<{ registration: string; room: string }>(
    'event_room_allocations',
    {
      filter: {
        registration: { _in: registrations.map((row) => String(row.id)) },
      },
      fields: 'registration,room',
      limit: -1,
    },
  ).catch(() => [] as Array<{ registration: string; room: string }>)
  const rooms = await adminList<{ id: string; name: string }>('event_rooms', {
    filter: { event: { _eq: id } },
    fields: 'id,name',
    limit: -1,
  }).catch(() => [] as Array<{ id: string; name: string }>)
  const roomNames = new Map(rooms.map((room) => [String(room.id), room.name]))
  const roomByRegistration = new Map(
    allocations.map((row) => [
      String(row.registration),
      roomNames.get(String(row.room)) ?? null,
    ]),
  )

  const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
  const smtpPort = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
  const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!smtpHost || !smtpUser || !smtpPassword) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Mail transport is not configured',
      data: { code: 'team_mail_unavailable' },
    })
  }
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
    auth: { user: smtpUser, pass: smtpPassword },
  })
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const guidelines = bulletLines(eventRow.guidelines_summary)
  const when = new Date(eventRow.start_at).toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'medium',
    timeStyle: 'short',
  })

  let sent = 0
  let skipped = 0
  let whatsappSent = 0
  let whatsappSkipped = 0
  const failures: string[] = []
  for (const row of registrations) {
    const team = teamMap.get(String(row.team ?? ''))
    const email = String(row.email ?? '').trim()
    if (!team) {
      skipped += 1
      continue
    }
    const name =
      `${row.registrant_first_name ?? ''} ${row.registrant_last_name ?? ''}`.trim() ||
      'Participant'
    const colour = team.color_name ? ` — ${team.color_name}` : ''
    const role = String(row.team_role ?? 'member')
    const roleLine =
      role === 'leader'
        ? ' You are the team leader.'
        : role === 'assistant'
          ? ' You are the team assistant.'
          : ''
    const room = roomByRegistration.get(String(row.id))
    const code = String(row.ticket_code ?? '')
    const html = `<div style="font-family:Arial,sans-serif;color:#111;line-height:1.6;max-width:600px;margin:auto">
      <h1 style="font-size:22px">${esc(eventRow.title)}</h1>
      <p>Hello ${esc(name)},</p>
      <p>Your team for the bonding activities is
        <strong>${esc(team.name)}${esc(colour)}</strong>.
        Please bring an outfit or accessory in that colour.${esc(roleLine)}</p>
      ${
        code
          ? `<p><strong>Ticket code: ${esc(code)}</strong></p><img src="cid:ticket-qr" alt="QR code" width="180" height="180"/>`
          : ''
      }
      <p><strong>When:</strong> ${esc(when)}<br/><strong>Venue:</strong> ${esc(eventRow.location ?? 'To be confirmed')}</p>
      ${room ? `<p><strong>Room:</strong> ${esc(room)} <span style="color:#666">(temporary allocation)</span></p>` : ''}
      <p><strong>What to bring</strong></p>
      <ul>
        <li>Bible</li><li>Pen and notepad</li>
        <li>Clothes for the weather and modest dressing</li>
        <li>An outfit or accessory in your team colour${esc(colour)}</li>
        <li>Personal toiletries and any medication you need</li>
      </ul>
      <p><strong>Guidelines</strong></p>
      ${guidelines.length > 0 ? `<ul>${guidelines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>` : '<p>Follow the event team’s instructions on site.</p>'}
      ${eventRow.guidelines_url ? `<p><a href="${esc(eventRow.guidelines_url)}">Read the full guidelines</a></p>` : ''}
      <p>See you there.</p>
      <p style="color:#555;font-size:13px">Apostolic Faith Church, Oke Aro</p>
    </div>`
    const text =
      `Hello ${name},\n\nYour team is ${team.name}${colour}.${roleLine} Please bring something in that colour.\n` +
      (code ? `Ticket code: ${code}\n` : '') +
      `When: ${when}\nVenue: ${eventRow.location ?? 'To be confirmed'}\n` +
      (room ? `Room: ${room} (temporary)\n` : '') +
      `Bring: Bible, pen, notepad, weather-appropriate clothes, team-colour outfit, toiletries.\n` +
      (guidelines.length ? `Guidelines:\n- ${guidelines.join('\n- ')}\n` : '') +
      (eventRow.guidelines_url ? `Full guidelines: ${eventRow.guidelines_url}\n` : '')
    if (email) {
      if ((await isEmailBlockedForSend(event, email)).blocked) {
        skipped += 1
        continue
      }
      // Comms history: the team email is an operational send.
      const commsContact = String(email)
      try {
        await transporter.sendMail({
          from,
          to: email,
          subject: `${eventRow.title} — your team: ${team.name}${colour}`,
          text,
          html,
          attachments: code
            ? [
                {
                  filename: 'ticket-qr.png',
                  content: Buffer.from(ticketQrPng(code)),
                  contentType: 'image/png',
                  cid: 'ticket-qr',
                },
              ]
            : [],
        })
        sent += 1
        if (commsServerToken) {
          await logCommsSend(event, commsServerToken, {
            channel: 'email',
            contact: commsContact,
            consentBasis: 'legitimate_interest',
            status: 'sent',
            messageRef: 'team_notify_email',
          }).catch(() => null)
        }
      } catch {
        failures.push(name)
        skipped += 1
        if (commsServerToken) {
          await logCommsSend(event, commsServerToken, {
            channel: 'email',
            contact: commsContact,
            consentBasis: 'legitimate_interest',
            status: 'failed',
            errorDetail: 'team_email_failed',
            messageRef: 'team_notify_email',
          }).catch(() => null)
        }
      }
    } else {
      skipped += 1
    }

    // Approved WhatsApp v4: QR header + team name. The marker prevents a
    // second send when staff notify the same team again.
    if (code) {
      const isMinor = isMinorConfirmation(row.age_group)
      const phone = isMinor
        ? String(row.guardian_phone ?? row.phone ?? '')
        : String(row.phone ?? '')
      try {
        const wa = await sendTicketWhatsappDelivery(
          event,
          {
            id: String(row.id),
            ticket_code: code,
            registrant_first_name: String(row.registrant_first_name ?? ''),
            registrant_last_name: String(row.registrant_last_name ?? ''),
            email: email || null,
            phone,
            registration_status: String(row.registration_status ?? 'pending'),
            event: id,
            ticket_whatsapp_sent_at: row.ticket_whatsapp_sent_at
              ? String(row.ticket_whatsapp_sent_at)
              : null,
            team_name: team.name,
          },
          {
            id: eventRow.id,
            title: eventRow.title,
            start_at: eventRow.start_at,
            end_at: eventRow.end_at,
            address: eventRow.address ?? null,
            location: eventRow.location,
          },
          { serverToken: commsServerToken },
        )
        if (wa.accepted) whatsappSent += 1
        else whatsappSkipped += 1
      } catch {
        whatsappSkipped += 1
      }
    }
  }

  return {
    data: {
      sent,
      skipped,
      failed_names: failures.slice(0, 20),
      whatsapp_sent: whatsappSent,
      whatsapp_skipped: whatsappSkipped,
    },
  }
})
