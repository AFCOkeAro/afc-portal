import { getQuery } from 'h3'
import { telegramBotServerToken } from '../../../../../utils/telegram-bot'
import {
  findAttendeeEventAccess,
  loadAttendeeContactDetails,
} from '../../../../../utils/event-attendee'
import { verifyAttendeeDownload } from '../../../../../utils/telegram-attendee-download'

function vcardEscape(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

/**
 * GET /api/telegram/mini/attendee/contact/vcard?token=<signed>
 * Returns the scanned participant's contact as a downloadable .vcf card.
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const downloadToken = typeof query.token === 'string' ? query.token.trim() : ''
  const claim = verifyAttendeeDownload(event, downloadToken)
  if (!claim || claim.kind !== 'contact' || !claim.registrationId || !claim.personId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That contact download link is invalid or has expired',
      data: { code: 'invalid_download_token' },
    })
  }
  const token = await telegramBotServerToken(event)
  const context = await findAttendeeEventAccess(
    event,
    token,
    claim.personId,
    claim.eventId,
  )
  if (!context) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only attendees registered for this event can scan badges',
      data: { code: 'attendee_forbidden' },
    })
  }
  const details = await loadAttendeeContactDetails(
    event,
    token,
    claim.eventId,
    claim.registrationId,
    claim.personId,
    context.event.title,
  )
  if (!details) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That participant contact is no longer available',
      data: { code: 'participant_not_found' },
    })
  }
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${vcardEscape(details.last_name)};${vcardEscape(details.first_name)};;;`,
    `FN:${vcardEscape(details.name)}`,
    'ORG:Apostolic Faith Church',
  ]
  if (details.phone) lines.push(`TEL;TYPE=CELL:${vcardEscape(details.phone)}`)
  if (details.email) lines.push(`EMAIL;TYPE=INTERNET:${vcardEscape(details.email)}`)
  const meta = [
    details.branch_name,
    details.team_name,
    details.event_title,
    details.ticket_code ? `Ticket ${details.ticket_code}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  if (meta) lines.push(`NOTE:${vcardEscape(meta)}`)
  lines.push('END:VCARD')
  const rawFilename =
    claim.filename ||
    `${details.name.trim().replace(/[^a-z0-9]+/gi, '-') || 'contact'}.vcf`
  const filename = (
    rawFilename.endsWith('.vcf') ? rawFilename : `${rawFilename}.vcf`
  ).replace(/["\r\n\\]/g, '')
  return new Response(lines.join('\r\n'), {
    headers: {
      'content-type': 'text/vcard; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
    },
  })
})
