<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { roomEligibilityIssues } from '@afc/shared'

/**
 * Residential accommodation panel (AFC-1369).
 *
 * Rooms carry the owner's allocation axes — gender, age group, registration
 * type and capacity — and the panel only offers registrations that match the
 * selected room. The server re-checks capacity and one-room-per-registration;
 * this UI is the fast path, not the authority.
 */
interface RoomOccupant {
  id: string
  allocation_id: string
  allocation_status: string
  person: string | null
  name: string
  email: string | null
  phone: string | null
  age_group: string
  stored_age_group?: string
  age?: number | null
  date_of_birth?: string | null
  gender: string | null
  participant_category: string
  extra_categories?: string[]
  registration_status: string
  ticket_code: string | null
}

interface Room {
  id: string
  name: string
  room_code: string | null
  building: string | null
  leader: string | null
  gender: string
  capacity: number
  age_group: string
  participant_category: string
  participant_categories: string[]
  department: string | null
  department_name: string | null
  department_ids?: string[]
  department_names?: string[]
  notes: string | null
  status: string
  sort_order: number
  allocated_count: number
  checked_in_count: number
  occupants: RoomOccupant[]
}

interface Unallocated {
  id: string
  person: string | null
  name: string
  email: string | null
  phone: string | null
  age_group: string
  stored_age_group?: string
  age?: number | null
  date_of_birth?: string | null
  gender: string | null
  participant_category: string
  extra_categories?: string[]
  registration_status: string
  ticket_code: string | null
}

interface AccommodationResponse {
  event: {
    id: string
    title: string
    is_residential: boolean
    start_at: string | null
  }
  rooms: Room[]
  unallocated: Unallocated[]
  summary: {
    rooms: number
    capacity: number
    allocated: number
    unallocated: number
    checked_in: number
  }
}

const props = defineProps<{ eventId: string }>()
const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()

const data = ref<AccommodationResponse | null>(null)
const pending = ref(true)
const errorMessage = ref('')
const notice = ref('')
const busy = ref(false)
const participantSearch = ref('')
const unallocatedSearch = ref('')

async function load(): Promise<void> {
  pending.value = true
  errorMessage.value = ''
  try {
    const result = await api.get<{ data: AccommodationResponse }>(
      `/api/events/${props.eventId}/accommodation`,
    )
    data.value = result.data
  } catch (cause) {
    errorMessage.value =
      (cause as { message?: string }).message ?? 'Could not load accommodation.'
  } finally {
    pending.value = false
  }
}

await load()

function searchHaystack(parts: Array<string | null | undefined>): string {
  return parts
    .map((part) =>
      String(part ?? '')
        .trim()
        .toLowerCase(),
    )
    .filter(Boolean)
    .join(' ')
}

const participantSearchTerm = computed(() => participantSearch.value.trim().toLowerCase())

const participantSearchResults = computed(() => {
  const term = participantSearchTerm.value
  if (!term || !data.value)
    return [] as Array<{
      id: string
      name: string
      meta: string
      roomLabel: string
      roomDetail: string
      statusLabel: string
      allocated: boolean
    }>
  const results: Array<{
    id: string
    name: string
    meta: string
    roomLabel: string
    roomDetail: string
    statusLabel: string
    allocated: boolean
  }> = []
  for (const room of data.value.rooms) {
    const roomLabel = room.room_code ? `${room.name} (${room.room_code})` : room.name
    const roomDetail = room.building || '—'
    for (const occupant of room.occupants) {
      const haystack = searchHaystack([
        occupant.name,
        occupant.email,
        occupant.phone,
        occupant.ticket_code,
        room.name,
        room.room_code,
        room.building,
      ])
      if (!haystack.includes(term)) continue
      results.push({
        id: `room-${occupant.allocation_id}`,
        name: occupant.name,
        meta: [personCategoryLabel(occupant), ageWithYears(occupant)]
          .filter(Boolean)
          .join(' · '),
        roomLabel,
        roomDetail,
        statusLabel: occupant.registration_status,
        allocated: true,
      })
    }
  }
  for (const person of data.value.unallocated) {
    const haystack = searchHaystack([
      person.name,
      person.email,
      person.phone,
      person.ticket_code,
    ])
    if (!haystack.includes(term)) continue
    results.push({
      id: `unallocated-${person.id}`,
      name: person.name,
      meta: [personCategoryLabel(person), ageWithYears(person)]
        .filter(Boolean)
        .join(' · '),
      roomLabel: 'Unallocated',
      roomDetail: person.email || person.phone || '—',
      statusLabel: person.registration_status,
      allocated: false,
    })
  }
  return results
    .sort(
      (a, b) => Number(b.allocated) - Number(a.allocated) || a.name.localeCompare(b.name),
    )
    .slice(0, 80)
})

const filteredUnallocated = computed(() => {
  if (!data.value) return [] as Unallocated[]
  const term = unallocatedSearch.value.trim().toLowerCase()
  if (!term) return data.value.unallocated
  return data.value.unallocated.filter((person) =>
    searchHaystack([
      person.name,
      person.email,
      person.phone,
      person.ticket_code,
    ]).includes(term),
  )
})

const genderOptions = [
  { label: 'Mixed', value: 'mixed' },
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
]
const ageOptions = [
  { label: 'Mixed', value: 'mixed' },
  { label: 'Child', value: 'child' },
  { label: 'Teen', value: 'teen' },
  { label: 'Youth', value: 'youth' },
  { label: 'Adult', value: 'adult' },
]
const categoryOptions = [
  { label: 'Any registration type', value: 'any' },
  { label: 'Participant', value: 'participant' },
  { label: 'Speaker', value: 'speaker' },
  { label: 'Guest / Assistant', value: 'guest' },
  { label: 'Senior friend', value: 'senior_friend' },
  { label: 'Volunteer', value: 'volunteer' },
]
const registrationTypeOptions = categoryOptions.filter((entry) => entry.value !== 'any')
const departmentOptions = ref<Array<{ label: string; value: string }>>([])
api
  .get<{ data: Array<{ id: string; name: string }> }>('/api/departments')
  .then((result) => {
    departmentOptions.value = (result.data ?? []).map((row) => ({
      label: row.name,
      value: row.id,
    }))
  })
  .catch(() => {
    departmentOptions.value = []
  })

function categoryLabel(value: string): string {
  return categoryOptions.find((entry) => entry.value === value)?.label ?? value
}

function genderLabel(value: string): string {
  return genderOptions.find((entry) => entry.value === value)?.label ?? value
}

function ageLabel(value: string): string {
  return ageOptions.find((entry) => entry.value === value)?.label ?? value
}

function ageWithYears(row: { age_group: string; age?: number | null }): string {
  const label = ageLabel(row.age_group)
  return row.age !== null && row.age !== undefined ? `${label} (${row.age})` : label
}

function personCategoryLabel(row: {
  participant_category: string
  extra_categories?: string[]
}): string {
  const tags = [row.participant_category, ...(row.extra_categories ?? [])].filter(Boolean)
  return [...new Set(tags)].map(categoryLabel).join(' • ')
}

function roomParticipantCategories(room: Room): string[] {
  const list = Array.isArray(room.participant_categories)
    ? room.participant_categories.filter(Boolean)
    : []
  if (list.length > 0) return list
  if (room.participant_category && room.participant_category !== 'any') {
    return [room.participant_category]
  }
  return []
}

function roomCategoryLabel(room: Room): string {
  const list = roomParticipantCategories(room)
  return list.length > 0 ? list.map(categoryLabel).join(' • ') : 'Any registration type'
}

function roomDepartmentText(room: Room): string {
  const names = roomDepartmentNames(room)
  return names.length > 0 ? names.join(', ') : '—'
}

function matchesRoom(
  person: Pick<
    RoomOccupant,
    'gender' | 'date_of_birth' | 'age_group' | 'participant_category' | 'extra_categories'
  >,
  room: Room,
): boolean {
  return (
    roomEligibilityIssues({
      room: {
        gender: room.gender,
        age_group: room.age_group,
        participant_category: room.participant_category,
        participant_categories: room.participant_categories,
      },
      person: {
        gender: person.gender,
        date_of_birth: person.date_of_birth,
        age_group: person.age_group,
        participant_category: person.participant_category,
        extra_categories: person.extra_categories,
      },
      at: data.value?.event.start_at ?? new Date(),
    }).length === 0
  )
}

function roomDepartmentNames(room: Room): string[] {
  if (room.department_names && room.department_names.length > 0) {
    return room.department_names
  }
  if (room.department_name) return [room.department_name]
  if (room.department) {
    const match = departmentOptions.value.find((entry) => entry.value === room.department)
    return match ? [match.label] : []
  }
  return []
}

function roomDepartmentIds(room: Room): string[] {
  if (room.department_ids && room.department_ids.length > 0) {
    return [...room.department_ids]
  }
  return room.department ? [room.department] : []
}

function occupancyPct(room: Room): number {
  return room.capacity <= 0
    ? 0
    : Math.min(100, Math.round((room.allocated_count / room.capacity) * 100))
}

/* ---------- Room form ---------- */

const roomOpen = ref(false)
const roomView = ref<'cards' | 'table'>('cards')
const editingRoomId = ref<string | null>(null)
const roomError = ref('')
const roomForm = reactive({
  name: '',
  room_code: '',
  building: '',
  leader: '',
  gender: 'mixed',
  capacity: '1',
  age_group: 'mixed',
  participant_categories: [] as string[],
  department_ids: [] as string[],
  notes: '',
  status: 'active',
  sort_order: '0',
})

function openCreateRoom(): void {
  editingRoomId.value = null
  roomError.value = ''
  Object.assign(roomForm, {
    name: '',
    room_code: '',
    building: '',
    leader: '',
    gender: 'mixed',
    capacity: '1',
    age_group: 'mixed',
    participant_categories: [],
    department_ids: [],
    notes: '',
    status: 'active',
    sort_order: '0',
  })
  roomOpen.value = true
}

function openEditRoom(room: Room): void {
  editingRoomId.value = room.id
  roomError.value = ''
  Object.assign(roomForm, {
    name: room.name,
    room_code: room.room_code ?? '',
    building: room.building ?? '',
    leader: room.leader ?? '',
    gender: room.gender,
    capacity: String(room.capacity),
    age_group: room.age_group,
    participant_categories: roomParticipantCategories(room),
    department_ids: roomDepartmentIds(room),
    notes: room.notes ?? '',
    status: room.status,
    sort_order: String(room.sort_order ?? 0),
  })
  roomOpen.value = true
}

async function saveRoom(): Promise<void> {
  busy.value = true
  roomError.value = ''
  try {
    const payload = {
      name: roomForm.name,
      room_code: roomForm.room_code,
      building: roomForm.building,
      leader: roomForm.leader,
      gender: roomForm.gender,
      capacity: Number(roomForm.capacity),
      age_group: roomForm.age_group,
      participant_categories: roomForm.participant_categories,
      participant_category: roomForm.participant_categories[0] ?? 'any',
      department_ids: roomForm.department_ids,
      notes: roomForm.notes,
      status: roomForm.status,
      sort_order: Number(roomForm.sort_order || 0),
    }
    if (editingRoomId.value) {
      await api.patch(
        `/api/events/${props.eventId}/rooms/${editingRoomId.value}`,
        payload,
      )
    } else {
      await api.post(`/api/events/${props.eventId}/rooms`, payload)
    }
    roomOpen.value = false
    notice.value = editingRoomId.value ? 'Room updated.' : 'Room added.'
    await load()
  } catch (cause) {
    roomError.value =
      (cause as { message?: string }).message ?? 'Could not save that room.'
  } finally {
    busy.value = false
  }
}

async function removeRoom(room: Room): Promise<void> {
  if (room.allocated_count > 0) {
    notice.value = 'Remove the allocations before deleting this room.'
    return
  }
  const ok = await confirmAction({
    title: 'Delete room?',
    message: `Delete "${room.name}"? This cannot be undone.`,
    confirmLabel: 'Delete room',
  })
  if (!ok) return
  busy.value = true
  try {
    await api.remove(`/api/events/${props.eventId}/rooms/${room.id}`)
    notice.value = 'Room deleted.'
    await load()
  } catch (cause) {
    notice.value = (cause as { message?: string }).message ?? 'Could not delete the room.'
  } finally {
    busy.value = false
  }
}

/* ---------- Allocation ---------- */

const allocateOpen = ref(false)
const allocateRoom = ref<Room | null>(null)
const allocateSearch = ref('')
const allocateSelected = ref<string[]>([])
const allocateError = ref('')

const allocateCandidates = computed(() => {
  const room = allocateRoom.value
  if (!room) return []
  const term = allocateSearch.value.trim().toLowerCase()
  return (data.value?.unallocated ?? [])
    .filter((person) => matchesRoom(person, room))
    .filter(
      (person) =>
        !term ||
        person.name.toLowerCase().includes(term) ||
        (person.email ?? '').toLowerCase().includes(term) ||
        (person.phone ?? '').includes(term),
    )
})

const allocateRemaining = computed(() => {
  const room = allocateRoom.value
  return room ? Math.max(0, room.capacity - room.allocated_count) : 0
})

function openAllocate(room: Room): void {
  allocateRoom.value = room
  allocateSelected.value = []
  allocateSearch.value = ''
  allocateError.value = ''
  allocateOpen.value = true
}

function toggleAllocate(id: string, on: boolean): void {
  if (on) {
    if (allocateSelected.value.length >= allocateRemaining.value) {
      allocateError.value = `This room has ${allocateRemaining.value} bed${allocateRemaining.value === 1 ? '' : 's'} left.`
      return
    }
    allocateSelected.value = [...allocateSelected.value, id]
  } else {
    allocateSelected.value = allocateSelected.value.filter((entry) => entry !== id)
  }
}

async function saveAllocations(): Promise<void> {
  const room = allocateRoom.value
  if (!room) return
  busy.value = true
  allocateError.value = ''
  try {
    await api.post(`/api/events/${props.eventId}/rooms/${room.id}/allocations`, {
      registration_ids: allocateSelected.value,
    })
    allocateOpen.value = false
    notice.value = `${allocateSelected.value.length} allocated to ${room.name}.`
    await load()
  } catch (cause) {
    allocateError.value =
      (cause as { message?: string }).message ?? 'Could not allocate that room.'
  } finally {
    busy.value = false
  }
}

function roomMoveOptions(
  currentRoom: Room,
  occupant: RoomOccupant,
): Array<{ label: string; value: string }> {
  return (data.value?.rooms ?? [])
    .filter(
      (r: Room) =>
        r.id !== currentRoom.id &&
        r.status === 'active' &&
        r.allocated_count < r.capacity &&
        matchesRoom(occupant, r),
    )
    .map((r: Room) => ({
      label: `${r.name}${r.room_code ? ` (${r.room_code})` : ''} — ${Math.max(0, r.capacity - r.allocated_count)} free`,
      value: String(r.id),
    }))
}

async function moveOccupant(allocationId: string, roomId: string): Promise<void> {
  if (!roomId) return
  busy.value = true
  try {
    await api.patch(`/api/events/${props.eventId}/allocations/${allocationId}`, {
      room_id: roomId,
    })
    notice.value = 'Participant moved.'
    await load()
  } catch (cause) {
    notice.value =
      (cause as { message?: string }).message ?? 'Could not move that participant.'
    await load()
  } finally {
    busy.value = false
  }
}

/* ---------- Mass move all occupants to another room ---------- */

const moveAllOpen = ref(false)
const moveAllSource = ref<Room | null>(null)
const moveAllTarget = ref('')
const moveAllError = ref('')

function moveAllTargetOptions(room: Room): Array<{ label: string; value: string }> {
  const required = room.occupants.length
  return (data.value?.rooms ?? [])
    .filter(
      (candidate) =>
        candidate.id !== room.id &&
        candidate.status === 'active' &&
        room.occupants.every((occupant) => matchesRoom(occupant, candidate)),
    )
    .map((candidate) => {
      const free = Math.max(0, candidate.capacity - candidate.allocated_count)
      return {
        label: `${candidate.name}${candidate.room_code ? ` (${candidate.room_code})` : ''} — ${free} free`,
        value: String(candidate.id),
        free,
      }
    })
    .filter((entry) => entry.free >= required)
    .map(({ label, value }) => ({ label, value }))
}

function openMoveAll(room: Room): void {
  moveAllSource.value = room
  moveAllTarget.value = ''
  moveAllError.value = ''
  moveAllOpen.value = true
}

async function saveMoveAll(): Promise<void> {
  const room = moveAllSource.value
  if (!room || !moveAllTarget.value) return
  busy.value = true
  moveAllError.value = ''
  try {
    const result = await api.post<{
      data: { moved: number; to_room: { name: string } }
    }>(`/api/events/${props.eventId}/rooms/${room.id}/move-all`, {
      target_room_id: moveAllTarget.value,
    })
    moveAllOpen.value = false
    notice.value = `${result.data.moved} moved from ${room.name} to ${result.data.to_room.name}.`
    await load()
  } catch (cause) {
    moveAllError.value =
      (cause as { message?: string }).message ?? 'Could not move the room occupants.'
  } finally {
    busy.value = false
  }
}

/* ---------- Move selected occupants to another room ---------- */

const moveSelectedOpen = ref(false)
const moveSelectedSource = ref<Room | null>(null)
const moveSelectedIds = ref<string[]>([])
const moveSelectedTarget = ref('')
const moveSelectedError = ref('')

const moveSelectedOccupants = computed(() => {
  const source = moveSelectedSource.value
  if (!source) return []
  const ids = new Set(moveSelectedIds.value)
  return source.occupants.filter((occupant) => ids.has(occupant.allocation_id))
})

function moveSelectedTargetOptions(
  room?: Room | null,
): Array<{ label: string; value: string }> {
  const source = room ?? moveSelectedSource.value
  if (!source) return []
  const selected = moveSelectedOccupants.value
  if (selected.length === 0) return []
  const required = selected.length
  return (data.value?.rooms ?? [])
    .filter(
      (candidate) =>
        candidate.id !== source.id &&
        candidate.status === 'active' &&
        selected.every((occupant) => matchesRoom(occupant, candidate)),
    )
    .map((candidate) => {
      const free = Math.max(0, candidate.capacity - candidate.allocated_count)
      return {
        label: `${candidate.name}${candidate.room_code ? ` (${candidate.room_code})` : ''} — ${free} free`,
        value: String(candidate.id),
        free,
      }
    })
    .filter((entry) => entry.free >= required)
    .map(({ label, value }) => ({ label, value }))
}

function openMoveSelected(room: Room): void {
  moveSelectedSource.value = room
  moveSelectedIds.value = []
  moveSelectedTarget.value = ''
  moveSelectedError.value = ''
  moveSelectedOpen.value = true
}

function toggleMoveSelected(allocationId: string, on: boolean): void {
  if (on) {
    if (!moveSelectedIds.value.includes(allocationId)) {
      moveSelectedIds.value = [...moveSelectedIds.value, allocationId]
    }
  } else {
    moveSelectedIds.value = moveSelectedIds.value.filter(
      (entry) => entry !== allocationId,
    )
  }
  if (
    !moveSelectedTargetOptions(moveSelectedSource.value).some(
      (entry) => entry.value === moveSelectedTarget.value,
    )
  ) {
    moveSelectedTarget.value = ''
  }
}

async function saveMoveSelected(): Promise<void> {
  const room = moveSelectedSource.value
  if (!room || !moveSelectedTarget.value || moveSelectedIds.value.length === 0) return
  busy.value = true
  moveSelectedError.value = ''
  try {
    const result = await api.post<{
      data: { moved: number; to_room: { name: string } }
    }>(`/api/events/${props.eventId}/rooms/${room.id}/move-selected`, {
      target_room_id: moveSelectedTarget.value,
      allocation_ids: moveSelectedIds.value,
    })
    moveSelectedOpen.value = false
    notice.value = `${result.data.moved} moved from ${room.name} to ${result.data.to_room.name}.`
    await load()
  } catch (cause) {
    moveSelectedError.value =
      (cause as { message?: string }).message ??
      'Could not move the selected participants.'
  } finally {
    busy.value = false
  }
}

async function removeAllocation(allocationId: string): Promise<void> {
  const ok = await confirmAction({
    title: 'Remove allocation?',
    message: 'This participant will be removed from the room allocation.',
    confirmLabel: 'Remove allocation',
  })
  if (!ok) return
  busy.value = true
  try {
    await api.remove(`/api/events/${props.eventId}/allocations/${allocationId}`)
    notice.value = 'Allocation removed.'
    await load()
  } catch (cause) {
    notice.value =
      (cause as { message?: string }).message ?? 'Could not remove the allocation.'
  } finally {
    busy.value = false
  }
}

/** Manual pre-event assignment: pick an eligible room straight from the
 * unallocated list. The server still enforces one room per registration,
 * room capacity and that the room belongs to this event. */
function roomAssignOptions(person: Unallocated): Array<{ label: string; value: string }> {
  return (data.value?.rooms ?? [])
    .filter(
      (room) =>
        room.status === 'active' &&
        room.allocated_count < room.capacity &&
        matchesRoom(person, room),
    )
    .map((room) => ({
      label: `${room.name}${room.room_code ? ` (${room.room_code})` : ''} — ${Math.max(0, room.capacity - room.allocated_count)} free`,
      value: String(room.id),
    }))
}

function roomAssignReason(person: Unallocated): string {
  const activeRooms = (data.value?.rooms ?? []).filter((room) => room.status === 'active')
  if (activeRooms.length === 0) return 'No active rooms are configured for this event.'
  const eligibleRooms = activeRooms.filter((room) => matchesRoom(person, room))
  if (eligibleRooms.length === 0) {
    const missingGender =
      !person.gender || String(person.gender).trim().toLowerCase() === 'unspecified'
    if (missingGender) {
      return 'Gender not recorded — set gender to Male or Female before allocating a room.'
    }
    const reasons = new Set<string>()
    for (const room of activeRooms) {
      for (const issue of roomEligibilityIssues({
        room: {
          gender: room.gender,
          age_group: room.age_group,
          participant_category: room.participant_category,
          participant_categories: room.participant_categories,
        },
        person: {
          gender: person.gender,
          date_of_birth: person.date_of_birth,
          age_group: person.age_group,
          participant_category: person.participant_category,
          extra_categories: person.extra_categories,
        },
        at: data.value?.event.start_at ?? new Date(),
      })) {
        reasons.add(issue)
      }
    }
    const genderIssue = [...reasons].find((issue) => issue.startsWith('Gender '))
    if (genderIssue) {
      return `No matching room — participant gender is ${person.gender}; active rooms require the other gender.`
    }
    const ageIssue = [...reasons].find((issue) => issue.startsWith('Age group '))
    if (ageIssue) {
      return `No matching room — participant age group (${ageLabel(person.age_group)}) does not match any active room.`
    }
    const categoryIssue = [...reasons].find((issue) =>
      issue.startsWith('Registration type '),
    )
    if (categoryIssue) {
      return `No matching room — registration type ${personCategoryLabel(person)} is not allowed in any active room.`
    }
    return `No matching room${reasons.size > 0 ? ` — ${[...reasons][0]}` : ''}.`
  }
  return 'All matching rooms are full — free a bed or add another room.'
}

async function assignRoomToPerson(registrationId: string, roomId: string): Promise<void> {
  if (!roomId) return
  busy.value = true
  notice.value = ''
  try {
    await api.post(`/api/events/${props.eventId}/rooms/${roomId}/allocations`, {
      registration_ids: [registrationId],
    })
    const room = data.value?.rooms.find((entry) => entry.id === roomId)
    notice.value = room ? `Room assigned: ${room.name}.` : 'Room assigned.'
    await load()
  } catch (cause) {
    notice.value =
      (cause as { message?: string }).message ?? 'Could not assign that room.'
    await load()
  } finally {
    busy.value = false
  }
}

async function notifyRooms(roomId?: string): Promise<void> {
  busy.value = true
  notice.value = ''
  try {
    const result = await api.post<{
      data: {
        total: number
        sent_email: number
        sent_whatsapp: number
        failed_email: number
        failed_whatsapp: number
      }
    }>(`/api/events/${props.eventId}/accommodation/notify`, {
      ...(roomId ? { room_id: roomId } : {}),
    })
    notice.value = `Room details sent: ${result.data.sent_email} email, ${result.data.sent_whatsapp} WhatsApp; ${result.data.failed_email + result.data.failed_whatsapp} could not be sent.`
  } catch (cause) {
    notice.value =
      (cause as { message?: string }).message ?? 'Could not send room details.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <UAlert
      v-if="errorMessage"
      color="error"
      variant="subtle"
      :description="errorMessage"
    />
    <UAlert v-if="notice" color="primary" variant="subtle" :description="notice" />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="data">
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div class="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
          <p class="text-xs uppercase tracking-wide text-gray-500">Rooms</p>
          <p class="mt-1 text-2xl font-bold tabular-nums">{{ data.summary.rooms }}</p>
        </div>
        <div class="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
          <p class="text-xs uppercase tracking-wide text-gray-500">Beds</p>
          <p class="mt-1 text-2xl font-bold tabular-nums">{{ data.summary.capacity }}</p>
        </div>
        <div class="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
          <p class="text-xs uppercase tracking-wide text-gray-500">Allocated</p>
          <p class="mt-1 text-2xl font-bold tabular-nums">{{ data.summary.allocated }}</p>
        </div>
        <div class="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
          <p class="text-xs uppercase tracking-wide text-gray-500">Unallocated</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-amber-600">
            {{ data.summary.unallocated }}
          </p>
        </div>
        <div class="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
          <p class="text-xs uppercase tracking-wide text-gray-500">Checked in</p>
          <p class="mt-1 text-2xl font-bold tabular-nums">
            {{ data.summary.checked_in }}
          </p>
        </div>
      </div>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">Find participant / room</h2>
              <p class="text-xs text-gray-500">
                Search any registered participant by name, phone, email, ticket or room to
                see where they are allocated.
              </p>
            </div>
          </div>
        </template>
        <UFormField label="Search people or rooms">
          <UInput
            v-model="participantSearch"
            icon="i-lucide-search"
            placeholder="Type a name, phone, ticket or room…"
            class="w-full"
            aria-label="Search participant room allocation"
          />
        </UFormField>
        <div v-if="participantSearchTerm" class="mt-3">
          <p class="mb-2 text-xs text-gray-500">
            {{ participantSearchResults.length }} match{{
              participantSearchResults.length === 1 ? '' : 'es'
            }}
          </p>
          <p v-if="participantSearchResults.length === 0" class="text-sm text-gray-500">
            No participant or room matches “{{ participantSearch }}”.
          </p>
          <div v-else class="max-h-72 space-y-2 overflow-y-auto">
            <div
              v-for="result in participantSearchResults"
              :key="result.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
            >
              <div>
                <p class="font-semibold">{{ result.name }}</p>
                <p class="text-xs text-gray-500">
                  {{ result.meta }} · {{ result.statusLabel }}
                </p>
              </div>
              <div class="text-right">
                <p
                  class="font-semibold"
                  :class="
                    result.allocated
                      ? 'text-green-700 dark:text-green-300'
                      : 'text-amber-700 dark:text-amber-300'
                  "
                >
                  {{ result.roomLabel }}
                </p>
                <p class="text-xs text-gray-500">{{ result.roomDetail }}</p>
              </div>
            </div>
          </div>
        </div>
      </UCard>

      <div class="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div class="min-w-0 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold">Rooms and allocation</h2>
              <p class="text-xs text-gray-500">
                Match by gender, age group and registration type. Capacity is enforced
                again on the server.
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <UButton
                color="neutral"
                variant="outline"
                label="Send room details"
                icon="i-lucide-send"
                :loading="busy"
                :disabled="data.summary.allocated === 0"
                @click="notifyRooms()"
              />
              <UButton label="Add room" icon="i-lucide-plus" @click="openCreateRoom()" />
            </div>
          </div>

          <EmptyState
            v-if="data.rooms.length === 0"
            title="No rooms yet"
            description="Add the first room with its gender, age group, registration type and capacity."
          >
            <UButton class="mt-4" label="Add room" @click="openCreateRoom()" />
          </EmptyState>

          <template v-else>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div
                class="inline-flex rounded-lg border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
                role="group"
                aria-label="Room view"
              >
                <UButton
                  size="xs"
                  :color="roomView === 'cards' ? 'primary' : 'neutral'"
                  :variant="roomView === 'cards' ? 'solid' : 'ghost'"
                  icon="i-lucide-layout-grid"
                  label="Cards"
                  @click="roomView = 'cards'"
                />
                <UButton
                  size="xs"
                  :color="roomView === 'table' ? 'primary' : 'neutral'"
                  :variant="roomView === 'table' ? 'solid' : 'ghost'"
                  icon="i-lucide-table"
                  label="Table"
                  @click="roomView = 'table'"
                />
              </div>
              <UButton label="Add room" icon="i-lucide-plus" @click="openCreateRoom()" />
            </div>

            <div v-if="roomView === 'cards'" class="space-y-3">
              <UCard v-for="room in data.rooms" :key="room.id">
                <div
                  class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div>
                    <div class="flex flex-wrap items-center gap-2">
                      <h3 class="text-base font-semibold">{{ room.name }}</h3>
                      <UBadge v-if="room.room_code" color="neutral" variant="subtle">
                        Code {{ room.room_code }}
                      </UBadge>
                      <UBadge color="neutral" variant="subtle">
                        {{ genderLabel(room.gender) }} · {{ ageLabel(room.age_group) }}
                      </UBadge>
                      <UBadge color="neutral" variant="subtle">
                        {{ roomCategoryLabel(room) }}
                      </UBadge>
                      <UBadge v-if="room.building" color="neutral" variant="subtle">
                        {{ room.building }}
                      </UBadge>
                      <UBadge
                        v-for="departmentName in roomDepartmentNames(room)"
                        :key="departmentName"
                        color="primary"
                        variant="subtle"
                      >
                        {{ departmentName }}
                      </UBadge>
                    </div>
                    <p class="mt-1 text-sm text-gray-500">
                      {{ room.allocated_count }} of {{ room.capacity }} beds allocated ·
                      {{ room.checked_in_count }} checked in
                      <span v-if="room.leader"> · Leader: {{ room.leader }}</span>
                    </p>
                    <div
                      class="mt-2 h-2 w-full max-w-sm rounded bg-gray-100 dark:bg-gray-800"
                    >
                      <div
                        class="h-2 rounded bg-primary-700"
                        :style="{ width: `${occupancyPct(room)}%` }"
                      />
                    </div>
                    <p v-if="room.notes" class="mt-2 text-xs text-gray-500">
                      Guide: {{ room.notes }}
                    </p>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    <UButton
                      size="sm"
                      label="Allocate"
                      icon="i-lucide-user-plus"
                      :disabled="
                        room.allocated_count >= room.capacity || room.status !== 'active'
                      "
                      @click="openAllocate(room)"
                    />
                    <UButton
                      size="sm"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-users"
                      label="Move selected"
                      :disabled="room.occupants.length === 0"
                      @click="openMoveSelected(room)"
                    />
                    <UButton
                      size="sm"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-move"
                      label="Move all"
                      :disabled="
                        room.occupants.length === 0 ||
                        moveAllTargetOptions(room).length === 0
                      "
                      @click="openMoveAll(room)"
                    />
                    <UButton
                      size="sm"
                      color="neutral"
                      variant="outline"
                      label="Edit"
                      @click="openEditRoom(room)"
                    />
                    <UButton
                      size="sm"
                      color="neutral"
                      variant="ghost"
                      label="Delete"
                      :disabled="room.allocated_count > 0"
                      @click="removeRoom(room)"
                    />
                  </div>
                </div>

                <details v-if="room.occupants.length > 0" class="mt-3">
                  <summary
                    class="cursor-pointer text-sm font-medium text-gray-600 dark:text-gray-300"
                  >
                    Occupants ({{ room.occupants.length }})
                  </summary>
                  <div class="mt-2 overflow-x-auto">
                    <table
                      v-table-standard
                      class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
                    >
                      <thead>
                        <tr
                          class="text-left text-xs uppercase tracking-wide text-gray-500"
                        >
                          <th class="px-3 py-2 font-medium">Name</th>
                          <th class="px-3 py-2 font-medium">Type</th>
                          <th class="px-3 py-2 font-medium">Age</th>
                          <th class="px-3 py-2 font-medium">Gender</th>
                          <th class="px-3 py-2 font-medium">Status</th>
                          <th class="px-3 py-2"><span class="sr-only">Remove</span></th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                        <tr
                          v-for="occupant in room.occupants"
                          :key="occupant.allocation_id"
                        >
                          <td class="px-3 py-2">{{ occupant.name }}</td>
                          <td class="px-3 py-2">
                            {{ personCategoryLabel(occupant) }}
                          </td>
                          <td class="px-3 py-2">{{ ageWithYears(occupant) }}</td>
                          <td class="px-3 py-2">
                            {{ occupant.gender ? genderLabel(occupant.gender) : '—' }}
                          </td>
                          <td class="px-3 py-2">{{ occupant.registration_status }}</td>
                          <td class="px-3 py-2 text-right">
                            <div class="flex items-center justify-end gap-1">
                              <USelect
                                :model-value="''"
                                :items="roomMoveOptions(room, occupant)"
                                placeholder="Move to…"
                                size="xs"
                                class="w-36"
                                :aria-label="`Move ${occupant.name} to another room`"
                                @update:model-value="
                                  moveOccupant(occupant.allocation_id, String($event))
                                "
                              />
                              <UButton
                                size="xs"
                                color="neutral"
                                variant="ghost"
                                label="Remove"
                                @click="removeAllocation(occupant.allocation_id)"
                              />
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </details>
              </UCard>
            </div>

            <div
              v-else
              class="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800"
            >
              <table v-table-standard class="min-w-full text-left text-sm">
                <thead
                  class="bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900"
                >
                  <tr>
                    <th class="px-3 py-2.5 font-medium">Room (name + building)</th>
                    <th class="px-3 py-2.5 font-medium">Code</th>
                    <th class="px-3 py-2.5 font-medium">Leader</th>
                    <th class="px-3 py-2.5 font-medium">Capacity / fill</th>
                    <th class="px-3 py-2.5 font-medium">Gender</th>
                    <th class="px-3 py-2.5 font-medium">Age</th>
                    <th class="px-3 py-2.5 font-medium">Dept.</th>
                    <th class="px-3 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr
                    v-for="room in data.rooms"
                    :key="`table-${room.id}`"
                    class="align-top"
                  >
                    <td class="px-3 py-3">
                      <p class="font-medium">{{ room.name }}</p>
                      <p class="mt-0.5 text-xs text-gray-500">
                        {{ room.building || '—' }}
                      </p>
                    </td>
                    <td class="px-3 py-3 font-mono text-xs">
                      {{ room.room_code || '—' }}
                    </td>
                    <td class="px-3 py-3">{{ room.leader || '—' }}</td>
                    <td class="min-w-36 px-3 py-3">
                      <div class="flex items-center justify-between gap-2 text-xs">
                        <span class="font-medium tabular-nums">
                          {{ room.allocated_count }} / {{ room.capacity }}
                        </span>
                        <span class="text-gray-500">
                          {{ Math.max(0, room.capacity - room.allocated_count) }} free
                        </span>
                      </div>
                      <div
                        class="mt-1.5 h-1.5 w-full rounded bg-gray-100 dark:bg-gray-800"
                      >
                        <div
                          class="h-1.5 rounded bg-primary-700"
                          :style="{ width: `${occupancyPct(room)}%` }"
                        />
                      </div>
                    </td>
                    <td class="px-3 py-3">{{ genderLabel(room.gender) }}</td>
                    <td class="px-3 py-3">{{ ageLabel(room.age_group) }}</td>
                    <td class="px-3 py-3">{{ roomDepartmentText(room) }}</td>
                    <td class="px-3 py-3 text-right">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-pencil"
                        label="Edit room"
                        @click="openEditRoom(room)"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>

        <UCard class="min-w-0">
          <template #header>
            <div class="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 class="text-sm font-semibold">Unallocated registrations</h2>
                <p class="text-xs text-gray-500">
                  {{ data.unallocated.length }} people still need a room. Assign a room
                  manually now — rooms can be allocated before the event, no check-in
                  needed.
                </p>
              </div>
              <UFormField label="Search unallocated by name">
                <UInput
                  v-model="unallocatedSearch"
                  icon="i-lucide-search"
                  placeholder="Search unallocated…"
                  class="w-64"
                  aria-label="Search unallocated participants"
                />
              </UFormField>
            </div>
          </template>
          <p v-if="data.unallocated.length === 0" class="text-sm text-gray-500">
            Everyone is allocated.
          </p>
          <p v-else-if="filteredUnallocated.length === 0" class="text-sm text-gray-500">
            No unallocated participant matches “{{ unallocatedSearch }}”.
          </p>
          <div v-else class="max-h-72 overflow-y-auto">
            <ul class="space-y-1">
              <li
                v-for="person in filteredUnallocated"
                :key="person.id"
                class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                <span>
                  <strong>{{ person.name }}</strong>
                  <span class="text-gray-500">
                    · {{ personCategoryLabel(person) }} ·
                    {{ ageWithYears(person) }}
                    <span v-if="person.gender"> · {{ genderLabel(person.gender) }}</span>
                  </span>
                </span>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs text-gray-500">{{
                    person.email || person.phone || ''
                  }}</span>
                  <USelect
                    :model-value="''"
                    :items="roomAssignOptions(person)"
                    :placeholder="
                      roomAssignOptions(person).length > 0
                        ? 'Assign room…'
                        : 'No matching room'
                    "
                    :disabled="roomAssignOptions(person).length === 0 || busy"
                    size="xs"
                    class="w-44"
                    :aria-label="`Assign a room to ${person.name}`"
                    @update:model-value="assignRoomToPerson(person.id, String($event))"
                  />
                  <p
                    v-if="roomAssignOptions(person).length === 0"
                    class="w-full rounded bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    {{ roomAssignReason(person) }}
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </UCard>
      </div>
    </template>

    <!-- Room form -->
    <UModal :dismissible="false" v-model:open="roomOpen" title="Room">
      <template #body>
        <form id="event-room-form" class="space-y-3" @submit.prevent="saveRoom">
          <UAlert
            v-if="roomError"
            color="error"
            variant="subtle"
            :description="roomError"
          />
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Room name" required>
              <UInput
                v-model="roomForm.name"
                class="w-full"
                placeholder="e.g. Block A 1"
              />
            </UFormField>
            <UFormField
              label="Room code"
              hint="Short code printed on badges, e.g. A1 or Block-A."
            >
              <UInput
                v-model="roomForm.room_code"
                class="w-full font-mono"
                placeholder="e.g. A1"
                maxlength="24"
              />
            </UFormField>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Building / block">
              <UInput v-model="roomForm.building" class="w-full" />
            </UFormField>
            <UFormField label="Room leader / house parent">
              <UInput
                v-model="roomForm.leader"
                class="w-full"
                placeholder="e.g. Sister Grace"
                maxlength="120"
              />
            </UFormField>
            <UFormField label="Capacity" required>
              <UInput v-model="roomForm.capacity" type="number" min="1" class="w-full" />
            </UFormField>
            <UFormField label="Gender">
              <USelect v-model="roomForm.gender" :items="genderOptions" class="w-full" />
            </UFormField>
            <UFormField label="Age group">
              <USelect v-model="roomForm.age_group" :items="ageOptions" class="w-full" />
            </UFormField>
            <UFormField
              label="Registration types (optional)"
              hint="Select one or more registration types; leave blank to allow any type."
              class="sm:col-span-2"
            >
              <EntitySelect
                v-model="roomForm.participant_categories"
                :items="registrationTypeOptions"
                multiple
                placeholder="Any registration type"
                search-placeholder="Search registration types…"
                aria-label="Registration types allowed in this room"
              />
            </UFormField>
            <UFormField
              label="Departments sharing this room (optional)"
              hint="Select one or more departments — every selected department shares this room."
              class="sm:col-span-2"
            >
              <EntitySelect
                v-model="roomForm.department_ids"
                :items="departmentOptions"
                multiple
                placeholder="Any department"
                search-placeholder="Search departments…"
                empty-text="No departments match."
                aria-label="Departments sharing this room"
              />
            </UFormField>
            <UFormField label="Status">
              <USelect
                v-model="roomForm.status"
                :items="[
                  { label: 'Active', value: 'active' },
                  { label: 'Closed', value: 'closed' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Sort order">
              <UInput
                v-model="roomForm.sort_order"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
          </div>
          <UFormField label="Guide / notes">
            <UTextarea v-model="roomForm.notes" :rows="3" class="w-full" />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="roomOpen = false"
          />
          <UButton
            type="submit"
            form="event-room-form"
            label="Save room"
            :loading="busy"
          />
        </div>
      </template>
    </UModal>

    <!-- Mass move modal -->
    <UModal
      :dismissible="false"
      v-model:open="moveAllOpen"
      :title="`Move all from ${moveAllSource?.name ?? 'room'}`"
    >
      <template #body>
        <div class="space-y-3">
          <UAlert
            v-if="moveAllError"
            color="error"
            variant="subtle"
            :description="moveAllError"
          />
          <p class="text-sm text-gray-500">
            Move all {{ moveAllSource?.occupants.length ?? 0 }} occupant{{
              (moveAllSource?.occupants.length ?? 0) === 1 ? '' : 's'
            }}
            of {{ moveAllSource?.name }} into another room on this event. Only rooms with
            enough free beds are listed.
          </p>
          <UFormField label="Destination room" required>
            <USelect
              v-model="moveAllTarget"
              :items="moveAllSource ? moveAllTargetOptions(moveAllSource) : []"
              placeholder="Choose destination room"
              class="w-full"
            />
          </UFormField>
          <p
            v-if="
              moveAllSource &&
              moveAllSource.occupants.length > 0 &&
              moveAllTargetOptions(moveAllSource).length === 0
            "
            class="text-sm text-amber-700"
          >
            No other active room has enough free beds for all occupants.
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="moveAllOpen = false"
          />
          <UButton
            label="Move all occupants"
            :loading="busy"
            :disabled="!moveAllTarget"
            @click="saveMoveAll"
          />
        </div>
      </template>
    </UModal>

    <!-- Move selected modal -->
    <UModal
      :dismissible="false"
      v-model:open="moveSelectedOpen"
      :title="`Move selected from ${moveSelectedSource?.name ?? 'room'}`"
    >
      <template #body>
        <div class="space-y-3">
          <UAlert
            v-if="moveSelectedError"
            color="error"
            variant="subtle"
            :description="moveSelectedError"
          />
          <p class="text-sm text-gray-500">
            Tick the occupants of {{ moveSelectedSource?.name }} to move, then choose
            another room on this event. Only rooms that fit everyone selected and match
            their eligibility are listed.
          </p>
          <div
            class="max-h-56 overflow-y-auto rounded-lg border border-gray-200 p-2 dark:border-gray-800"
          >
            <p
              v-if="(moveSelectedSource?.occupants.length ?? 0) === 0"
              class="px-2 py-1 text-sm text-gray-500"
            >
              This room has no occupants.
            </p>
            <ul v-else class="space-y-1">
              <li
                v-for="occupant in moveSelectedSource?.occupants ?? []"
                :key="occupant.allocation_id"
                class="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                <UCheckbox
                  :model-value="moveSelectedIds.includes(occupant.allocation_id)"
                  :aria-label="`Select ${occupant.name} to move`"
                  @update:model-value="
                    (on: boolean) => toggleMoveSelected(occupant.allocation_id, on)
                  "
                />
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-medium">{{ occupant.name }}</span>
                  <span class="block truncate text-xs text-gray-500">
                    {{ personCategoryLabel(occupant) }} · {{ ageWithYears(occupant) }}
                    <span v-if="occupant.gender">
                      · {{ genderLabel(occupant.gender) }}
                    </span>
                  </span>
                </span>
              </li>
            </ul>
          </div>
          <UFormField label="Destination room" required>
            <USelect
              v-model="moveSelectedTarget"
              :items="moveSelectedTargetOptions()"
              :placeholder="
                moveSelectedIds.length === 0
                  ? 'Select occupants first'
                  : moveSelectedTargetOptions().length === 0
                    ? 'No room fits the selected people'
                    : 'Choose destination room'
              "
              :disabled="moveSelectedTargetOptions().length === 0"
              class="w-full"
            />
          </UFormField>
          <p
            v-if="moveSelectedIds.length > 0 && moveSelectedTargetOptions().length === 0"
            class="text-sm text-amber-700"
          >
            No other active room fits all selected occupants.
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="moveSelectedOpen = false"
          />
          <UButton
            :label="`Move selected (${moveSelectedIds.length})`"
            :loading="busy"
            :disabled="moveSelectedIds.length === 0 || !moveSelectedTarget"
            @click="saveMoveSelected"
          />
        </div>
      </template>
    </UModal>

    <!-- Allocate modal -->
    <UModal
      :dismissible="false"
      v-model:open="allocateOpen"
      :title="`Allocate ${allocateRoom?.name ?? 'room'}`"
    >
      <template #body>
        <div class="space-y-3">
          <UAlert
            v-if="allocateError"
            color="error"
            variant="subtle"
            :description="allocateError"
          />
          <p class="text-sm text-gray-500">
            {{ allocateRemaining }} bed{{ allocateRemaining === 1 ? '' : 's' }} available.
            Only matching gender, age group and registration type are listed.
          </p>
          <SearchInput
            v-model="allocateSearch"
            placeholder="Search name, phone or email…"
            aria-label="Search eligible registrations"
          />
          <p v-if="allocateCandidates.length === 0" class="text-sm text-gray-500">
            No unallocated registration matches this room.
          </p>
          <ul v-else class="max-h-80 space-y-1 overflow-y-auto">
            <li
              v-for="person in allocateCandidates"
              :key="person.id"
              class="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <UCheckbox
                :model-value="allocateSelected.includes(person.id)"
                :aria-label="`Allocate ${person.name}`"
                @update:model-value="(on: boolean) => toggleAllocate(person.id, on)"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium">{{ person.name }}</span>
                <span class="block truncate text-xs text-gray-500">
                  {{ personCategoryLabel(person) }} ·
                  {{ ageWithYears(person) }}
                  <span v-if="person.gender"> · {{ genderLabel(person.gender) }}</span>
                </span>
              </span>
            </li>
          </ul>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="allocateOpen = false"
          />
          <UButton
            :label="`Allocate ${allocateSelected.length}`"
            :loading="busy"
            :disabled="allocateSelected.length === 0"
            @click="saveAllocations"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
