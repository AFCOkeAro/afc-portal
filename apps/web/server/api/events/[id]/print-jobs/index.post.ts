import { z } from 'zod'
import { COLLECTIONS } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { resolveDeviceForEvent } from '../../../../utils/device-auth'
import { printJobFields, type PrintJobRow } from '../../../../utils/event-print'
import { roomForRegistration } from '../../../../utils/accommodation'
import { requireEventArea } from '../../../../utils/event-access'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../../../utils/portal'

const schema = z.object({
  registration_id: z.string().uuid().optional(),
  ticket_code: z.string().trim().min(1).max(64).optional(),
  reprint: z.boolean().optional().default(false),
})

interface RegistrationLite {
  id: string
  ticket_code: string | null
  registrant_first_name: string | null
  registrant_last_name: string | null
  registration_status: string
  participant_category: string | null
  branch?: string | null
  team?: string | null
}

/**
 * POST /api/events/:id/print-jobs — enqueue one badge (QR + name) for the
 * local print agent. Kiosk devices (x-afc-device-token) and staff who can
 * check in may call it. A normal tap dedupes against an active/printed job;
 * reprint:true queues a fresh copy.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if ((form.registration_id ? 1 : 0) + (form.ticket_code ? 1 : 0) !== 1) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send exactly one of registration_id or ticket_code',
      data: { code: 'print_job_needs_one_query' },
    })
  }

  const deviceToken = String(getHeader(event, 'x-afc-device-token') ?? '').trim()
  const device = deviceToken ? await resolveDeviceForEvent(event, id, deviceToken) : null
  let requestedBy: string | null = null
  let source: 'kiosk' | 'staff' | 'reprint' = 'staff'
  if (device) {
    source = 'kiosk'
  } else {
    const scope = await getPortalScope(event)
    await requireEventArea(event, scope, id, 'registration', {
      collection: COLLECTIONS.eventRegistrations,
      action: 'update',
    })
    try {
      await findScopedItem(event, scope, 'events', id, {
        fields: ['id'],
        scope: eventScopeFilter(scope),
      })
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error
      throwStoreUnavailable(error, 'event_store', '0189')
    }
    requestedBy = scope.session.user.id
  }
  if (form.reprint) source = 'reprint'

  try {
    const accessToken = await directusAdminToken(event)
    const regFilter = form.registration_id
      ? { event: { _eq: id }, id: { _eq: form.registration_id } }
      : { event: { _eq: id }, ticket_code: { _eq: form.ticket_code } }
    const regs = await directusFetch<{ data: RegistrationLite[] }>(
      event,
      '/items/event_registrations',
      {
        accessToken,
        query: {
          filter: regFilter,
          fields:
            'id,ticket_code,registrant_first_name,registrant_last_name,registration_status,participant_category,branch,team',
          limit: 1,
        },
      },
    )
    const reg = regs.data[0]
    if (!reg) {
      throw createError({
        statusCode: 404,
        statusMessage: 'No registration matches that ticket for this event',
        data: { code: 'print_job_registration_not_found' },
      })
    }
    if (reg.registration_status !== 'attended') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Check the participant in before printing a badge',
        data: { code: 'print_job_not_checked_in' },
      })
    }
    const ticketCode = String(reg.ticket_code ?? form.ticket_code ?? '').trim()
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
          filter: { event: { _eq: id }, registration: { _eq: String(reg.id) } },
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
      !form.reprint &&
      existing &&
      ['queued', 'printing', 'printed'].includes(existing.status)
    ) {
      return { data: await refreshQueuedRoom(existing), meta: { duplicate: true } }
    }
    if (form.reprint && existing && ['queued', 'printing'].includes(existing.status)) {
      return { data: await refreshQueuedRoom(existing), meta: { duplicate: true } }
    }
    let eventName: string | null = null
    let branchName: string | null = null
    let teamName: string | null = null
    try {
      const eventRow = await directusFetch<{ data: { title?: string } }>(
        event,
        `/items/events/${id}`,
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
          query: { filter: { id: { _eq: String(reg.team) } }, fields: 'name', limit: 1 },
        },
      ).catch(() => ({ data: [] }))
      teamName = teamRow.data[0]?.name ?? null
    }
    const name =
      `${String(reg.registrant_first_name ?? '').trim()} ${String(reg.registrant_last_name ?? '').trim()}`.trim() ||
      ticketCode
    const now = new Date().toISOString()
    const created = await directusFetch<{ data: PrintJobRow }>(
      event,
      '/items/event_print_jobs',
      {
        method: 'POST',
        accessToken,
        body: {
          event: id,
          registration: String(reg.id),
          ticket_code: ticketCode,
          participant_name: name,
          event_name: eventName,
          branch_name: branchName,
          team_name: teamName,
          room_code: room?.room_code ?? null,
          room_name: room?.name ?? null,
          category_name: reg.participant_category ?? null,
          label_size: '60x40',
          template: 'badge_qr_name',
          status: 'queued',
          is_reprint: form.reprint === true,
          attempts: 0,
          last_error: null,
          source,
          requested_by: requestedBy,
          created_at: now,
          updated_at: now,
        },
      },
    )
    return { data: created.data, meta: { duplicate: false } }
  } catch (error) {
    const message = String((error as { message?: string })?.message ?? '')
    if (/duplicate|unique/i.test(message)) {
      const accessToken = await directusAdminToken(event)
      const regId = form.registration_id ?? ''
      const ticket = form.ticket_code ?? ''
      const filter = regId
        ? { event: { _eq: id }, registration: { _eq: regId } }
        : { event: { _eq: id }, ticket_code: { _eq: ticket } }
      const existing = await directusFetch<{ data: PrintJobRow[] }>(
        event,
        '/items/event_print_jobs',
        {
          accessToken,
          query: {
            filter,
            fields: printJobFields(),
            sort: '-created_at',
            limit: 1,
          },
        },
      ).catch(() => ({ data: [] as PrintJobRow[] }))
      if (existing.data[0]) return { data: existing.data[0], meta: { duplicate: true } }
    }
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_jobs', '0189')
  }
})
