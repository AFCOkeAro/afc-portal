import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  agentTokenFromHeader,
  printJobFields,
  resolvePrintAgent,
  type PrintJobRow,
} from '../../../../utils/event-print'
import { isBadgeRoomPrintReady } from '../../../../utils/badge-print-delay'
import { throwStoreUnavailable } from '../../../../utils/portal'

interface RegistrationPrintHold {
  id: string
  accommodation_needed?: boolean | null
}

interface AllocationLite {
  registration: string | null
  room: string | null
  allocated_at: string | null
  status?: string | null
}

interface RoomLite {
  id: string
  name: string | null
  room_code: string | null
}

/**
 * GET /api/events/:id/print-agent/next — claim the oldest eligible queued
 * badge job. Auth: x-afc-print-agent-token (or Authorization: Bearer).
 *
 * Participants who needed a room at check-in are held until their room has
 * been allocated and a short settle delay has passed; the claimed job picks
 * up the current room name/code. Participants who did not need a room print
 * immediately, and held jobs are skipped so they never block the queue. The
 * agent prints automatically after claiming; one active agent per event is
 * expected.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const agent = await resolvePrintAgent(event, id, agentTokenFromHeader(event))
  const accessToken = await directusAdminToken(event)
  const now = new Date().toISOString()
  try {
    await directusFetch(event, `/items/event_print_agents/${agent.id}`, {
      method: 'PATCH',
      accessToken,
      body: { last_seen_at: now },
    }).catch(() => null)
    const queued = await directusFetch<{ data: PrintJobRow[] }>(
      event,
      '/items/event_print_jobs',
      {
        accessToken,
        query: {
          filter: { event: { _eq: id }, status: { _eq: 'queued' } },
          fields: printJobFields(),
          sort: 'created_at',
          limit: 200,
        },
      },
    )
    const jobs = queued.data ?? []
    if (jobs.length === 0) return { data: null }

    const registrationIds = [
      ...new Set(
        jobs
          .map((job) => (job.registration ? String(job.registration) : ''))
          .filter(Boolean),
      ),
    ]
    const registrations = registrationIds.length
      ? await directusFetch<{ data: RegistrationPrintHold[] }>(
          event,
          '/items/event_registrations',
          {
            accessToken,
            query: {
              filter: { event: { _eq: id }, id: { _in: registrationIds } },
              fields: 'id,accommodation_needed',
              limit: -1,
            },
          },
        ).catch(() => ({ data: [] as RegistrationPrintHold[] }))
      : { data: [] as RegistrationPrintHold[] }
    const needsRoomByRegistration = new Map(
      (registrations.data ?? []).map((row) => [
        String(row.id),
        row.accommodation_needed === true,
      ]),
    )
    const allocationByRegistration = new Map<
      string,
      { room: string; allocated_at: string | null; status: string | null }
    >()
    const roomById = new Map<string, { name: string; room_code: string | null }>()
    if (registrationIds.length > 0) {
      const allocations = await directusFetch<{ data: AllocationLite[] }>(
        event,
        '/items/event_room_allocations',
        {
          accessToken,
          query: {
            filter: {
              event: { _eq: id },
              registration: { _in: registrationIds },
            },
            fields: 'registration,room,allocated_at,status',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] as AllocationLite[] }))
      const activeAllocations = (allocations.data ?? []).filter(
        (row) => String(row.status ?? 'allocated') !== 'cancelled' && row.room,
      )
      for (const row of activeAllocations) {
        const registrationId = row.registration ? String(row.registration) : ''
        if (!registrationId || !row.room) continue
        const next = {
          room: String(row.room),
          allocated_at: typeof row.allocated_at === 'string' ? row.allocated_at : null,
          status: typeof row.status === 'string' ? row.status : null,
        }
        const current = allocationByRegistration.get(registrationId)
        if (
          !current ||
          String(next.allocated_at ?? '') >= String(current.allocated_at ?? '')
        ) {
          allocationByRegistration.set(registrationId, next)
        }
      }
      const roomIds = [
        ...new Set(
          activeAllocations
            .map((row) => (row.room ? String(row.room) : ''))
            .filter(Boolean),
        ),
      ]
      if (roomIds.length > 0) {
        const rooms = await directusFetch<{ data: RoomLite[] }>(
          event,
          '/items/event_rooms',
          {
            accessToken,
            query: {
              filter: { event: { _eq: id }, id: { _in: roomIds } },
              fields: 'id,name,room_code',
              limit: -1,
            },
          },
        ).catch(() => ({ data: [] as RoomLite[] }))
        for (const row of rooms.data ?? []) {
          roomById.set(String(row.id), {
            name: typeof row.name === 'string' ? row.name : '',
            room_code: typeof row.room_code === 'string' ? row.room_code : null,
          })
        }
      }
    }

    const nowMs = Date.now()
    let chosen: {
      job: PrintJobRow
      room: { room_code: string | null; room_name: string | null } | null
    } | null = null
    for (const job of jobs) {
      const registrationId = job.registration ? String(job.registration) : ''
      const needsRoom =
        registrationId !== '' && needsRoomByRegistration.get(registrationId) === true
      const allocation = allocationByRegistration.get(registrationId)
      if (allocation?.room) {
        if (!isBadgeRoomPrintReady(allocation.allocated_at, nowMs)) continue
        const room = roomById.get(allocation.room)
        if (!room) {
          if (needsRoom) continue
          chosen = { job, room: null }
          break
        }
        chosen = {
          job,
          room: {
            room_code: room.room_code?.trim() || null,
            room_name: room.name.trim() || null,
          },
        }
        break
      }
      if (needsRoom) continue
      chosen = { job, room: null }
      break
    }
    if (!chosen) return { data: null }

    const job = chosen.job
    const updated = await directusFetch<{ data: PrintJobRow }>(
      event,
      `/items/event_print_jobs/${String(job.id)}`,
      {
        method: 'PATCH',
        accessToken,
        body: {
          status: 'printing',
          agent: agent.id,
          claimed_at: now,
          attempts: Number(job.attempts ?? 0) + 1,
          updated_at: now,
          ...(chosen.room
            ? {
                room_code: chosen.room.room_code,
                room_name: chosen.room.room_name,
              }
            : {}),
        },
      },
    )
    const templateRows = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_print_templates',
      {
        accessToken,
        query: { filter: { event: { _eq: id } }, fields: '*', limit: 1 },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    return { data: updated.data, meta: { template: templateRows.data[0] ?? null } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_jobs', '0189')
  }
})
