import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { printJobFields, type PrintJobRow } from './event-print'
import { roomForRegistration } from './accommodation'

export interface BadgePrintRegistration {
  id: string
  ticket_code?: string | null
  registrant_first_name?: string | null
  registrant_last_name?: string | null
  registration_status?: string | null
  participant_category?: string | null
  branch?: string | null
  team?: string | null
}

export interface EnqueueBadgePrintInput {
  eventId: string
  registration: BadgePrintRegistration
  reprint: boolean
  source: 'staff' | 'kiosk' | 'reprint'
  requestedBy: string | null
}

/**
 * Queue one badge print job after the caller has already authorized the
 * action (organiser registration area or Telegram scanner access). The badge
 * snapshots the attendee's current allocated room; queued duplicates refresh
 * that room snapshot so a later allocation/move reaches the print agent.
 */
export async function enqueueBadgePrintJob(
  event: H3Event,
  accessToken: string,
  input: EnqueueBadgePrintInput,
): Promise<{ data: PrintJobRow; meta: { duplicate: boolean } }> {
  const reg = input.registration
  if (String(reg.registration_status ?? '') !== 'attended') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Check the participant in before printing a badge',
      data: { code: 'print_job_not_checked_in' },
    })
  }
  const ticketCode = String(reg.ticket_code ?? '').trim()
  if (!ticketCode) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That registration has no ticket code to put in the badge QR',
      data: { code: 'print_job_ticket_missing' },
    })
  }

  const existingRes = await directusFetch<{ data: PrintJobRow[] }>(
    event,
    '/items/event_print_jobs',
    {
      accessToken,
      query: {
        filter: { event: { _eq: input.eventId }, registration: { _eq: String(reg.id) } },
        fields: printJobFields(),
        sort: '-created_at',
        limit: 5,
      },
    },
  )
  const existing = existingRes.data[0]
  const room = await roomForRegistration(event, String(reg.id))
  const refreshQueuedRoom = async (job: PrintJobRow): Promise<PrintJobRow> => {
    if (!room || !['queued', 'printing'].includes(job.status)) return job
    const nextName = room.name ?? null
    const nextCode = room.room_code ?? null
    if ((job.room_name ?? null) === nextName && (job.room_code ?? null) === nextCode) {
      return job
    }
    const patched = await directusFetch<{ data: PrintJobRow }>(
      event,
      `/items/event_print_jobs/${String(job.id)}`,
      {
        method: 'PATCH',
        accessToken,
        body: {
          room_name: nextName,
          room_code: nextCode,
          updated_at: new Date().toISOString(),
        },
      },
    ).catch(() => ({ data: job }))
    return patched.data ?? job
  }

  if (
    !input.reprint &&
    existing &&
    ['queued', 'printing', 'printed'].includes(existing.status)
  ) {
    return { data: await refreshQueuedRoom(existing), meta: { duplicate: true } }
  }
  if (input.reprint && existing && ['queued', 'printing'].includes(existing.status)) {
    return { data: await refreshQueuedRoom(existing), meta: { duplicate: true } }
  }

  let eventName: string | null
  let branchName: string | null = null
  let teamName: string | null = null
  try {
    const eventRow = await directusFetch<{ data: { title?: string } }>(
      event,
      `/items/events/${input.eventId}`,
      { accessToken, query: { fields: 'title' } },
    )
    eventName = eventRow.data?.title ?? null
  } catch {
    eventName = null
  }
  if (reg.branch) {
    const branchRow = await directusFetch<{ data: Array<{ name?: string }> }>(
      event,
      '/items/branches',
      {
        accessToken,
        query: {
          filter: { id: { _eq: String(reg.branch) } },
          fields: 'name',
          limit: 1,
        },
      },
    ).catch(() => ({ data: [] }))
    branchName = branchRow.data[0]?.name ?? null
  }
  if (reg.team) {
    const teamRow = await directusFetch<{ data: Array<{ name?: string }> }>(
      event,
      '/items/event_teams',
      {
        accessToken,
        query: {
          filter: { id: { _eq: String(reg.team) } },
          fields: 'name',
          limit: 1,
        },
      },
    ).catch(() => ({ data: [] }))
    teamName = teamRow.data[0]?.name ?? null
  }

  const participantName =
    `${String(reg.registrant_first_name ?? '').trim()} ${String(
      reg.registrant_last_name ?? '',
    ).trim()}`.trim() || ticketCode
  const now = new Date().toISOString()
  try {
    const created = await directusFetch<{ data: PrintJobRow }>(
      event,
      '/items/event_print_jobs',
      {
        method: 'POST',
        accessToken,
        body: {
          event: input.eventId,
          registration: String(reg.id),
          ticket_code: ticketCode,
          participant_name: participantName,
          event_name: eventName,
          branch_name: branchName,
          team_name: teamName,
          room_code: room?.room_code ?? null,
          room_name: room?.name ?? null,
          category_name: reg.participant_category ?? null,
          label_size: '60x40',
          template: 'badge_qr_name',
          status: 'queued',
          is_reprint: input.reprint,
          attempts: 0,
          last_error: null,
          source: input.source,
          requested_by: input.requestedBy,
          created_at: now,
          updated_at: now,
        },
      },
    )
    return { data: created.data, meta: { duplicate: false } }
  } catch (error) {
    const message = String((error as { message?: string })?.message ?? '')
    if (/duplicate|unique/i.test(message)) {
      const latest = await directusFetch<{ data: PrintJobRow[] }>(
        event,
        '/items/event_print_jobs',
        {
          accessToken,
          query: {
            filter: {
              event: { _eq: input.eventId },
              registration: { _eq: String(reg.id) },
            },
            fields: printJobFields(),
            sort: '-created_at',
            limit: 1,
          },
        },
      ).catch(() => ({ data: [] as PrintJobRow[] }))
      if (latest.data[0]) return { data: latest.data[0], meta: { duplicate: true } }
    }
    throw error
  }
}
