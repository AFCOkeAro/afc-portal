import type { H3Event } from 'h3'
import { z } from 'zod'
import { directusFetch } from './directus'
import {
  eventScopeFilter,
  findScopedItem,
  listItems,
  requireCan,
  type PortalScope,
} from './portal'
import { requireEventArea } from './event-access'

import {
  ROOM_AGE_GROUPS,
  ROOM_CATEGORIES,
  ROOM_GENDERS,
  ROOM_REGISTRATION_TYPES,
  ROOM_STATUSES,
  ageInYearsFromDob,
  effectiveAgeGroup,
  normalizeRoomParticipantCategories,
} from '@afc/shared'

export { ROOM_AGE_GROUPS, ROOM_CATEGORIES, ROOM_GENDERS, ROOM_STATUSES }

/**
 * Normalise the multi-department room list (0230). Accepts the stored jsonb
 * array, an array/JSON string from an older client, or the legacy single
 * department uuid, and returns unique department ids in stable order.
 */
export function normalizeDepartmentIds(value: unknown, legacy?: unknown): string[] {
  const ids: string[] = []
  const push = (entry: unknown): void => {
    if (typeof entry !== 'string') return
    const id = entry.trim()
    if (id && !ids.includes(id)) ids.push(id)
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === 'string') push(entry)
      else if (entry && typeof entry === 'object' && 'id' in entry) {
        push((entry as { id?: unknown }).id)
      }
    }
  } else if (typeof value === 'string' && value.trim()) {
    const raw = value.trim()
    if (raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          for (const entry of parsed) push(entry)
        }
      } catch {
        // Fall through to treating it as a single id.
        push(raw)
      }
    } else {
      push(raw)
    }
  }
  if (ids.length === 0) push(legacy)
  return ids
}

export interface RoomRow {
  id: string
  event: string
  name: string
  room_code: string | null
  building: string | null
  leader: string | null
  gender: (typeof ROOM_GENDERS)[number]
  capacity: number
  age_group: (typeof ROOM_AGE_GROUPS)[number]
  participant_category: (typeof ROOM_CATEGORIES)[number]
  participant_categories: string[]
  /** Legacy single department (first entry of department_ids). */
  department: string | null
  department_name: string | null
  /** One or more departments sharing this room (0230). */
  department_ids: string[]
  department_names: string[]
  notes: string | null
  status: (typeof ROOM_STATUSES)[number]
  sort_order: number
}

export interface AllocationRow {
  id: string
  room: string
  registration: string
  person: string | null
  status: 'allocated' | 'checked_in' | 'checked_out' | 'cancelled'
  allocated_at: string
  notes: string | null
}

export interface AccommodationRegistration {
  id: string
  person: string | null
  name: string
  email: string | null
  phone: string | null
  /** Effective age group derived from DOB when present, else stored value. */
  age_group: string
  stored_age_group?: string
  age: number | null
  date_of_birth: string | null
  gender: string | null
  participant_category: string
  extra_categories: string[]
  registration_status: string
  ticket_code: string | null
}

export interface AccommodationRoom extends RoomRow {
  allocated_count: number
  checked_in_count: number
  occupants: Array<
    AccommodationRegistration & { allocation_id: string; allocation_status: string }
  >
}

export interface AccommodationPayload {
  event: {
    id: string
    title: string
    is_residential: boolean
    start_at: string | null
  }
  rooms: AccommodationRoom[]
  unallocated: AccommodationRegistration[]
  summary: {
    rooms: number
    capacity: number
    allocated: number
    unallocated: number
    checked_in: number
  }
}

export function requireRoomRead(scope: PortalScope): void {
  // The accommodation view is part of registration operations. A role
  // without registration read gets the same 403 the registrations tab gives.
  requireCan(scope, 'event_registrations', 'read')
}

export async function requireAccommodationAccess(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
  action: 'read' | 'create' | 'update' | 'delete',
): Promise<void> {
  await requireEventArea(event, scope, eventId, 'registration', {
    collection: 'event_registrations',
    action,
  })
}

function serverToken(event: H3Event): string {
  return String(useRuntimeConfig(event).directusServerToken ?? '')
}

async function listAll<T>(
  event: H3Event,
  collection: string,
  query: Record<string, unknown>,
): Promise<T[]> {
  const token = serverToken(event)
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })
  }
  const response = await directusFetch<{ data: T[] }>(event, `/items/${collection}`, {
    accessToken: token,
    query: { ...query, limit: -1 },
  })
  return response.data ?? []
}

export async function loadAccommodation(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
): Promise<AccommodationPayload> {
  await requireAccommodationAccess(event, scope, eventId, 'read')
  const token = serverToken(event)
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })
  }

  // Read the event through the server token but keep the caller's scope
  // predicate. A role's event read policy may not list newer columns such as
  // is_residential; using the caller token here made the whole Accommodation
  // tab fail with "Directus request to /items/events failed".
  const eventRow = await findScopedItem<{
    id: string
    title: string
    is_residential: boolean
    start_at?: string | null
  }>(event, { ...scope, token }, 'events', eventId, {
    fields: ['id', 'title', 'is_residential', 'start_at'],
    scope: eventScopeFilter(scope),
  })
  const referenceDate =
    typeof eventRow.start_at === 'string' && !Number.isNaN(Date.parse(eventRow.start_at))
      ? new Date(eventRow.start_at)
      : new Date()

  const [rooms, allocations, registrations, departments] = await Promise.all([
    listAll<RoomRow>(event, 'event_rooms', {
      filter: { event: { _eq: eventId } },
      fields: [
        'id',
        'event',
        'name',
        'room_code',
        'building',
        'leader',
        'gender',
        'capacity',
        'age_group',
        'participant_category',
        'participant_categories',
        'department',
        'department_ids',
        'notes',
        'status',
        'sort_order',
      ],
      sort: 'sort_order,name',
    }),
    listAll<AllocationRow>(event, 'event_room_allocations', {
      filter: { event: { _eq: eventId } },
      fields: ['id', 'room', 'registration', 'person', 'status', 'allocated_at', 'notes'],
      sort: 'allocated_at',
    }),
    listAll<Record<string, unknown>>(event, 'event_registrations', {
      filter: { event: { _eq: eventId } },
      fields: [
        'id',
        'person',
        'registrant_first_name',
        'registrant_last_name',
        'email',
        'phone',
        'date_of_birth',
        'age_group',
        'participant_category',
        'extra_categories',
        'registration_status',
        'ticket_code',
      ],
      sort: 'registrant_last_name,registrant_first_name',
    }),
    listItems<{ id: string; name: string }>(event, scope, 'departments', {
      fields: ['id', 'name'],
      limit: -1,
    }).catch(() => ({ data: [], meta: { total: 0, page: 1, limit: 0 } })),
  ])

  const personIds = [
    ...new Set(
      registrations
        .map((row) => row.person)
        .filter((value): value is string => typeof value === 'string' && value !== ''),
    ),
  ]
  const genders = new Map<string, string | null>()
  if (personIds.length > 0) {
    const people = await listAll<{ id: string; gender: string | null }>(event, 'people', {
      filter: { id: { _in: personIds } },
      fields: ['id', 'gender'],
    })
    for (const person of people) genders.set(String(person.id), person.gender)
  }

  const departmentNames = new Map(
    (departments.data ?? []).map((row) => [String(row.id), row.name]),
  )
  const registrationsById = new Map(
    registrations.map((row) => {
      const storedAge = String(row.age_group ?? 'unknown')
      const dateOfBirth =
        typeof row.date_of_birth === 'string' && row.date_of_birth.trim()
          ? row.date_of_birth.trim()
          : null
      const age = ageInYearsFromDob(dateOfBirth, referenceDate)
      const effectiveAge = effectiveAgeGroup(dateOfBirth, storedAge, referenceDate)
      return [
        String(row.id),
        {
          id: String(row.id),
          person: typeof row.person === 'string' ? row.person : null,
          name:
            `${String(row.registrant_first_name ?? '').trim()} ${String(
              row.registrant_last_name ?? '',
            ).trim()}`.trim() || 'Unnamed',
          email: typeof row.email === 'string' ? row.email : null,
          phone: typeof row.phone === 'string' ? row.phone : null,
          age_group: effectiveAge,
          stored_age_group: storedAge,
          age,
          date_of_birth: dateOfBirth,
          gender:
            typeof row.person === 'string' ? (genders.get(row.person) ?? null) : null,
          participant_category: String(row.participant_category ?? 'participant'),
          extra_categories: Array.isArray(row.extra_categories)
            ? row.extra_categories.map(String)
            : [],
          registration_status: String(row.registration_status ?? 'pending'),
          ticket_code: typeof row.ticket_code === 'string' ? row.ticket_code : null,
        } satisfies AccommodationRegistration,
      ]
    }),
  )

  const allocationsByRoom = new Map<string, AllocationRow[]>()
  const allocatedRegistrationIds = new Set<string>()
  for (const allocation of allocations) {
    allocatedRegistrationIds.add(String(allocation.registration))
    const key = String(allocation.room)
    const bucket = allocationsByRoom.get(key) ?? []
    bucket.push(allocation)
    allocationsByRoom.set(key, bucket)
  }

  const roomRows: AccommodationRoom[] = rooms.map((room) => {
    const roomAllocations = allocationsByRoom.get(String(room.id)) ?? []
    const occupants = roomAllocations
      .map((allocation) => {
        const registration = registrationsById.get(String(allocation.registration))
        if (!registration) return null
        return {
          ...registration,
          allocation_id: String(allocation.id),
          allocation_status: String(allocation.status),
        }
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)
    const departmentIds = normalizeDepartmentIds(room.department_ids, room.department)
    const resolvedDepartmentNames = departmentIds
      .map((departmentId) => departmentNames.get(departmentId))
      .filter((name): name is string => Boolean(name))
    const participantCategories = normalizeRoomParticipantCategories(
      room.participant_categories,
      room.participant_category,
    )
    return {
      ...room,
      id: String(room.id),
      capacity: Number(room.capacity),
      room_code:
        typeof room.room_code === 'string' && room.room_code.trim()
          ? room.room_code.trim()
          : null,
      leader:
        typeof room.leader === 'string' && room.leader.trim() ? room.leader.trim() : null,
      participant_categories: participantCategories,
      participant_category: participantCategories[0] ?? 'any',
      sort_order: Number(room.sort_order ?? 0),
      department: departmentIds[0] ?? null,
      department_ids: departmentIds,
      department_names: resolvedDepartmentNames,
      department_name: resolvedDepartmentNames[0] ?? null,
      allocated_count: occupants.length,
      checked_in_count: occupants.filter((row) => row.registration_status === 'attended')
        .length,
      occupants,
    }
  })

  const unallocated = [...registrationsById.values()]
    .filter((registration) => !allocatedRegistrationIds.has(registration.id))
    .filter((registration) => registration.registration_status !== 'cancelled')
    .sort((a, b) => a.name.localeCompare(b.name))

  return {
    event: {
      id: String(eventRow.id),
      title: String(eventRow.title ?? ''),
      is_residential: Boolean(eventRow.is_residential),
      start_at: typeof eventRow.start_at === 'string' ? eventRow.start_at : null,
    },
    rooms: roomRows,
    unallocated,
    summary: {
      rooms: roomRows.length,
      capacity: roomRows.reduce((sum, room) => sum + room.capacity, 0),
      allocated: allocatedRegistrationIds.size,
      unallocated: unallocated.length,
      checked_in: roomRows.reduce((sum, room) => sum + room.checked_in_count, 0),
    },
  }
}

/** Room details for the one registration just checked in, or null. */
export async function roomForRegistration(
  event: H3Event,
  registrationId: string,
): Promise<{
  name: string
  room_code: string | null
  building: string | null
  notes: string | null
} | null> {
  const token = serverToken(event)
  if (!token) return null
  try {
    const allocation = await directusFetch<{
      data: Array<{ room: string }>
    }>(event, '/items/event_room_allocations', {
      accessToken: token,
      query: {
        filter: { registration: { _eq: registrationId } },
        fields: 'room',
        limit: 1,
      },
    })
    const roomId = allocation.data?.[0]?.room
    if (!roomId) return null
    const room = await directusFetch<{
      data: {
        name: string
        room_code: string | null
        building: string | null
        notes: string | null
      }
    }>(event, `/items/event_rooms/${roomId}`, {
      accessToken: token,
      query: { fields: 'name,room_code,building,notes' },
    })
    if (!room.data) return null
    return {
      name: room.data.name,
      room_code:
        typeof room.data.room_code === 'string' && room.data.room_code.trim()
          ? room.data.room_code.trim()
          : null,
      building: room.data.building,
      notes: room.data.notes,
    }
  } catch {
    // A room lookup must never turn a successful check-in into an error.
    return null
  }
}

export const roomInputSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(120),
  room_code: z.string().trim().max(24).optional().or(z.literal('')),
  building: z.string().trim().max(120).optional().or(z.literal('')),
  leader: z.string().trim().max(120).optional().or(z.literal('')),
  gender: z.enum(ROOM_GENDERS).default('mixed'),
  capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1').max(500),
  age_group: z.enum(ROOM_AGE_GROUPS).default('mixed'),
  participant_categories: z.array(z.enum(ROOM_REGISTRATION_TYPES)).max(10).optional(),
  participant_category: z.enum(ROOM_CATEGORIES).default('any'),
  /** Multiple departments may share one room (0230). */
  department_ids: z.array(z.string().trim().uuid()).max(50).optional(),
  /** Legacy single department field, still accepted for older clients. */
  department: z.string().trim().max(36).optional().or(z.literal('')),
  notes: z.string().trim().max(2000).optional().or(z.literal('')),
  status: z.enum(ROOM_STATUSES).default('active'),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
})

export type RoomInput = z.infer<typeof roomInputSchema>

export function toRoomPayload(
  input: RoomInput,
  eventId: string,
): Record<string, unknown> {
  const departmentIds = normalizeDepartmentIds(input.department_ids, input.department)
  const participantCategories = normalizeRoomParticipantCategories(
    input.participant_categories,
    input.participant_category,
  )
  return {
    event: eventId,
    name: input.name,
    room_code: input.room_code?.trim() || null,
    building: input.building?.trim() || null,
    leader: input.leader?.trim() || null,
    gender: input.gender,
    capacity: input.capacity,
    age_group: input.age_group,
    participant_category: participantCategories[0] ?? 'any',
    participant_categories: participantCategories,
    department_ids: departmentIds,
    department: departmentIds[0] ?? null,
    notes: input.notes?.trim() || null,
    status: input.status,
    sort_order: input.sort_order,
  }
}
