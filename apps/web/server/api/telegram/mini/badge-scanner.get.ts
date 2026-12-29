import { getQuery } from 'h3'
import { shouldListSession } from '@afc/shared'
import { loadEventCheckinWindow } from '../../../utils/event-checkin-settings'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { canAccessPrivateEvent } from '../../../utils/event-access'
import { eventScopeFilter } from '../../../utils/portal'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const EVENT_FIELDS =
  'id,title,start_at,location,branch,status,is_private,private_roles,is_residential'
const SCAN_FIELDS =
  'id,event,registration,person,ticket_code,attendee_name,result,scanned_by,scanned_by_name,scanned_by_role,source,scanned_at'
const SESSION_FIELDS =
  'id,session_name,session_date,start_time,end_time,venue,requires_checkout'

interface EventRow {
  id: string
  title?: string | null
  start_at?: string | null
  location?: string | null
  branch?: string | null
  status?: string | null
  is_private?: unknown
  private_roles?: unknown
  is_residential?: boolean | null
}

interface SessionRow {
  id: string
  session_name?: string | null
  session_date?: string | null
  start_time?: string | null
  end_time?: string | null
  venue?: string | null
  requires_checkout?: boolean | null
}

interface ScanRow {
  id: string
  event: string
  registration?: string | null
  person?: string | null
  ticket_code?: string | null
  attendee_name?: string | null
  result: string
  scanned_by?: string | null
  scanned_by_name?: string | null
  scanned_by_role?: string | null
  source?: string | null
  scanned_at?: string | null
}

interface RoomRow {
  id: string
  name?: string | null
  room_code?: string | null
  building?: string | null
  capacity?: number | null
  status?: string | null
  gender?: string | null
  age_group?: string | null
  participant_category?: string | null
  participant_categories?: unknown
}

interface RoomAllocationRow {
  room: string
  status?: string | null
}

/**
 * GET /api/telegram/mini/badge-scanner — events in the linked user's scope
 * plus the recent scan table for the selected event. Gated on the same
 * registration-update + events-read permissions the check-in route uses;
 * no kiosk device is needed.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canScanBadges) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot scan badges for check-in',
      data: { code: 'forbidden' },
    })
  }
  const token = await directusAdminToken(event)
  const query = getQuery(event)
  const selectedEvent =
    typeof query.event === 'string' && query.event.trim() !== '' ? query.event.trim() : ''

  const organiserEventIds = access.organiserRegistrationEventIds
  const organiserEventSet = new Set(organiserEventIds)
  const scopeFilter = access.staffScanBadges ? eventScopeFilter(access.scope) : null
  const scannerScopeFilter =
    scopeFilter && organiserEventIds.length > 0
      ? { _or: [scopeFilter, { id: { _in: organiserEventIds } }] }
      : (scopeFilter ?? { id: { _in: organiserEventIds } })
  const eventRows = await directusFetch<{ data: EventRow[] }>(event, '/items/events', {
    accessToken: token,
    query: {
      filter: {
        _and: [scannerScopeFilter, { status: { _in: ['published', 'closed'] } }],
      },
      fields: EVENT_FIELDS,
      sort: ['-start_at'],
      limit: 80,
    },
  })
    .then((res) => res.data ?? [])
    .catch(() => [] as EventRow[])
  const visibleEvents = eventRows.filter(
    (row) =>
      organiserEventSet.has(String(row.id)) ||
      access.roles.some((role) => canAccessPrivateEvent(role, row)),
  )
  const branchIds = [
    ...new Set(
      visibleEvents.map((row) => (row.branch ? String(row.branch) : '')).filter(Boolean),
    ),
  ]
  const branchNames = new Map<string, string>()
  if (branchIds.length > 0) {
    const branches = await directusFetch<{
      data: Array<{ id: string; name?: string | null }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: { filter: { id: { _in: branchIds } }, fields: 'id,name', limit: 200 },
    }).catch(() => ({ data: [] as Array<{ id: string; name?: string | null }> }))
    for (const row of branches.data ?? []) {
      branchNames.set(String(row.id), String(row.name ?? 'Branch'))
    }
  }
  const events = visibleEvents.map((row) => ({
    id: String(row.id),
    title: String(row.title ?? 'Event'),
    start_at: row.start_at ? String(row.start_at) : null,
    location: row.location ? String(row.location) : null,
    branch: row.branch ? String(row.branch) : null,
    branch_name: row.branch ? (branchNames.get(String(row.branch)) ?? null) : null,
    status: String(row.status ?? ''),
    is_residential: row.is_residential === true,
  }))

  let scans: Array<Record<string, unknown>> = []
  let sessions: Array<Record<string, unknown>> = []
  let rooms: Array<Record<string, unknown>> = []
  if (selectedEvent && events.some((row) => row.id === selectedEvent)) {
    const [scanRows, sessionRows, checkinWindow, roomRows, allocationRows] =
      await Promise.all([
        directusFetch<{ data: ScanRow[] }>(event, '/items/event_scan_events', {
          accessToken: token,
          query: {
            filter: { event: { _eq: selectedEvent } },
            fields: SCAN_FIELDS,
            sort: ['-scanned_at'],
            limit: 100,
          },
        })
          .then((res) => res.data ?? [])
          .catch(() => [] as ScanRow[]),
        directusFetch<{ data: SessionRow[] }>(event, '/items/attendance_sessions', {
          accessToken: token,
          query: {
            filter: { event: { _eq: selectedEvent } },
            fields: SESSION_FIELDS,
            sort: ['session_date', 'start_time', 'session_name'],
            limit: -1,
          },
        })
          .then((res) => res.data ?? [])
          .catch(() => [] as SessionRow[]),
        loadEventCheckinWindow(event, selectedEvent),
        directusFetch<{ data: RoomRow[] }>(event, '/items/event_rooms', {
          accessToken: token,
          query: {
            filter: { event: { _eq: selectedEvent }, status: { _eq: 'active' } },
            fields:
              'id,name,room_code,building,capacity,status,gender,age_group,participant_category,participant_categories',
            sort: ['sort_order', 'name'],
            limit: -1,
          },
        })
          .then((res) => res.data ?? [])
          .catch(() => [] as RoomRow[]),
        directusFetch<{ data: RoomAllocationRow[] }>(
          event,
          '/items/event_room_allocations',
          {
            accessToken: token,
            query: {
              filter: { event: { _eq: selectedEvent } },
              fields: 'room,status',
              limit: -1,
            },
          },
        )
          .then((res) => res.data ?? [])
          .catch(() => [] as RoomAllocationRow[]),
      ])
    // Keep room counts on the same live-allocation rule the server enforces
    // (cancelled rows do not hold a bed).
    const occupiedByRoom = new Map<string, number>()
    for (const row of allocationRows) {
      if (String(row.status ?? 'allocated') === 'cancelled') continue
      const key = String(row.room)
      occupiedByRoom.set(key, (occupiedByRoom.get(key) ?? 0) + 1)
    }
    rooms = roomRows.map((row) => {
      const capacity = Number(row.capacity ?? 0)
      const allocated = occupiedByRoom.get(String(row.id)) ?? 0
      return {
        id: String(row.id),
        name: String(row.name ?? 'Room'),
        room_code: row.room_code ?? null,
        building: row.building ?? null,
        capacity,
        allocated_count: allocated,
        free_beds: capacity > 0 ? Math.max(0, capacity - allocated) : null,
        gender: row.gender ?? null,
        age_group: row.age_group ?? null,
        participant_category: row.participant_category ?? null,
        participant_categories: Array.isArray(row.participant_categories)
          ? row.participant_categories.map(String)
          : [],
      }
    })
    scans = scanRows.map((row) => ({
      id: String(row.id),
      event: String(row.event),
      registration: row.registration ? String(row.registration) : null,
      person: row.person ? String(row.person) : null,
      ticket_code: row.ticket_code ?? null,
      attendee_name: row.attendee_name ?? null,
      result: String(row.result ?? ''),
      scanned_by: row.scanned_by ?? null,
      scanned_by_name: row.scanned_by_name ?? null,
      scanned_by_role: row.scanned_by_role ?? null,
      source: row.source ?? null,
      scanned_at: row.scanned_at ?? null,
    }))
    const now = new Date()
    sessions = sessionRows
      .filter((row) =>
        shouldListSession(
          checkinWindow ?? {},
          {
            session_date: row.session_date,
            start_time: row.start_time,
            end_time: row.end_time,
            requires_checkout: row.requires_checkout === true,
          },
          now,
        ),
      )
      .map((row) => ({
        id: String(row.id),
        name: String(row.session_name ?? 'Session'),
        date: row.session_date ? String(row.session_date) : null,
        time:
          [row.start_time, row.end_time]
            .map((part) => String(part ?? '').slice(0, 5))
            .filter(Boolean)
            .join('–') || null,
        venue: row.venue ? String(row.venue) : null,
        requires_checkout: row.requires_checkout === true,
      }))
  }

  return {
    data: {
      events,
      scans,
      sessions,
      rooms,
      scanner_name: access.recipient.name,
      role_label: access.roleLabel,
    },
  }
})
