<script setup lang="ts">
/**
 * Schedule builder (AFC-826): an event's sessions with per-session
 * programme items.
 *
 * One model: schedule sessions ARE attendance_sessions (0023) — the same
 * rows capture/check-in read. This component lists the event's sessions,
 * creates new ones, and manages each session's activity breakdown
 * (session_activities, 0050). Scope is enforced server-side on every
 * route; the UI only hides what the capability list already denies.
 */
import { COLLECTIONS, SESSION_ACTIVITY_TYPES } from '@afc/shared'

interface Props {
  eventId: string
  canEdit: boolean
}

const props = defineProps<Props>()

const api = useApi()
const permissions = usePermissions()
const canOpenRoster = computed(() =>
  permissions.can(COLLECTIONS.attendanceSessions, 'read'),
)

interface ScheduleSession {
  id: string
  session_date: string
  session_type: string
  session_name: string | null
  start_time: string | null
  end_time: string | null
  venue: string | null
  speaker: string | null
  /** Multi-speaker set (0130); the legacy speaker mirrors the first. */
  speakers: string[]
  join_url: string | null
  public_visible: boolean
  requires_checkout: boolean
  summary: string | null
}

interface ProgrammeItem {
  id: string
  session: string
  activity_type: string
  title: string
  position: number
  duration_minutes: number | null
  notes: string | null
  /** Linked speaker booking (0083); null when the item has no speaker. */
  speaker: string | null
  /** Multi-speaker set (0130); the legacy speaker mirrors the first. */
  speakers: string[]
}

interface ScheduleSpeaker {
  id: string
  name: string
}

interface ConcurrentRow {
  name: string
  venue: string
  /** Multi-speaker set (0130); the legacy speaker mirrors the first. */
  speakers: string[]
}

const SESSION_TYPE_OPTIONS = [
  'event',
  'breakout',
  'panel',
  'talk',
  'q_and_a',
  'workshop',
  'worship',
  'article_review',
  'interactive',
  'prayer_session',
  'keynote',
  'movie',
  'meal',
  'sunday_service',
  'midweek',
  'camp',
  'department',
  'other',
]

const SESSION_TYPE_LABELS: Record<string, string> = {
  event: 'Event',
  breakout: 'Breakout',
  panel: 'Panel',
  talk: 'Talk',
  q_and_a: 'Q&A',
  workshop: 'Workshop',
  worship: 'Worship',
  article_review: 'Article Review',
  interactive: 'Interactive session',
  prayer_session: 'Prayer session',
  keynote: 'Keynote',
  movie: 'Movie',
  meal: 'Meal (breakfast / lunch / dinner)',
  sunday_service: 'Sunday service',
  midweek: 'Midweek',
  camp: 'Camp',
  department: 'Department',
  other: 'Other',
  sunday_school: 'Sunday school',
  elementary: 'Elementary',
  devotional: 'Devotional',
  youth_service: 'Youth service',
  revival_service: 'Revival service',
  special: 'Special',
}

const ACTIVITY_LABELS: Record<string, string> = {
  music: 'Music',
  prayer: 'Prayer',
  announcement: 'Announcement',
  talk: 'Talk',
  bible_reading: 'Bible reading',
  offering: 'Offering',
  testimony: 'Testimony',
  drama: 'Drama',
  communion: 'Communion',
  welcome: 'Welcome',
  closing: 'Closing',
  other: 'Other',
}

const sessions = ref<ScheduleSession[]>([])
const sessionsPending = ref(false)
const sessionsError = ref('')
const activities = ref<Record<string, ProgrammeItem[]>>({})
const openSession = ref<string | null>(null)
function blankSession() {
  return {
    session_date: '',
    session_type: 'event',
    session_name: '',
    start_time: '',
    end_time: '',
    venue: '',
    speakers: [] as string[],
    join_url: '',
    public_visible: true,
    requires_checkout: false,
    summary: '',
  }
}
const newSession = ref(blankSession())
const showSessionForm = ref(false)
const sessionConcurrent = ref(false)
function submitSessionModal(): void {
  if (sessionConcurrent.value) void createConcurrentSessions()
  else void createSession()
}
const sessionSaving = ref(false)
const sessionError = ref('')
/** Portal schedule views: table first, day-grouped cards, or a Kanban of venues. */
type ScheduleView = 'table' | 'list' | 'kanban' | 'timeline'
const scheduleView = ref<ScheduleView>('table')
const kanbanDay = ref('')
const collapsedDays = ref<string[]>([])
const concurrentForm = reactive({
  session_date: '',
  start_time: '',
  end_time: '',
  session_type: 'breakout',
})
const concurrentRows = ref<ConcurrentRow[]>([
  { name: '', venue: '', speakers: [] },
  { name: '', venue: '', speakers: [] },
])
const concurrentSaving = ref(false)
const concurrentError = ref('')
const editingSession = ref<string | null>(null)
const editForm = ref(blankSession())
const editSaving = ref(false)
const editError = ref('')
const newItem = ref<
  Record<
    string,
    {
      activity_type: string
      title: string
      duration: string
      speaker: string
      speakers: string[]
    }
  >
>({})
const itemSaving = ref(false)
const itemError = ref('')
const editingItemId = ref<string | null>(null)
const itemEdit = reactive({
  activity_type: 'other',
  title: '',
  duration: '',
  speakers: [] as string[],
})

function beginItemEdit(item: ProgrammeItem): void {
  editingItemId.value = item.id
  itemEdit.activity_type = item.activity_type
  itemEdit.title = item.title
  itemEdit.duration = item.duration_minutes === null ? '' : String(item.duration_minutes)
  itemEdit.speakers = [...(item.speakers ?? [])]
}

function cancelItemEdit(): void {
  editingItemId.value = null
}

async function saveItem(sessionId: string, item: ProgrammeItem): Promise<void> {
  if (itemEdit.title.trim() === '') {
    itemError.value = 'Name the programme item.'
    return
  }
  itemSaving.value = true
  itemError.value = ''
  try {
    await api.patch(`/api/attendance/activities/${item.id}`, {
      activity_type: itemEdit.activity_type,
      title: itemEdit.title.trim(),
      duration_minutes: itemEdit.duration === '' ? null : Number(itemEdit.duration),
      speakers: itemEdit.speakers,
    })
    editingItemId.value = null
    await loadActivities(sessionId)
  } catch (cause) {
    itemError.value = (cause as { message?: string }).message ?? 'Could not save the item'
  } finally {
    itemSaving.value = false
  }
}
const speakers = ref<ScheduleSpeaker[]>([])
const speakerNames = computed(
  () => new Map(speakers.value.map((row: ScheduleSpeaker) => [row.id, row.name])),
)
const speakerMultiOptions = computed(() =>
  speakers.value.map((row: ScheduleSpeaker) => ({ label: row.name, value: row.id })),
)

function speakerNamesOf(ids: string[] | null | undefined): string {
  if (!ids || ids.length === 0) return ''
  return ids.map((id) => speakerNames.value.get(id) ?? 'Speaker').join(', ')
}

/** Display names for a session or item, falling back to the legacy column. */
function sessionSpeakerNames(row: {
  speakers?: string[] | null
  speaker?: string | null
}): string {
  const ids =
    row.speakers && row.speakers.length > 0
      ? row.speakers
      : row.speaker
        ? [row.speaker]
        : []
  return speakerNamesOf(ids)
}

function scheduleDayLabel(value: string): string {
  if (!value || value === 'Unscheduled') return value || 'Unscheduled'
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}

/** Day-grouped sessions for the tall multi-day list; each day collapses. */
const sessionsByDay = computed(() => {
  const groups = new Map<string, ScheduleSession[]>()
  for (const session of sortedSessions.value) {
    const day = session.session_date || 'Unscheduled'
    const list = groups.get(day) ?? []
    list.push(session)
    groups.set(day, list)
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))
})

function toggleDay(day: string): void {
  collapsedDays.value = collapsedDays.value.includes(day)
    ? collapsedDays.value.filter((value: string) => value !== day)
    : [...collapsedDays.value, day]
}

async function loadSpeakers(): Promise<void> {
  try {
    const response = await api.get<{ data: ScheduleSpeaker[] }>(
      `/api/events/${props.eventId}/speakers`,
    )
    speakers.value = response.data ?? []
  } catch {
    speakers.value = []
  }
}

const sortedSessions = computed(() =>
  [...sessions.value].sort((a, b) => {
    if (a.session_date !== b.session_date)
      return a.session_date.localeCompare(b.session_date)
    const at = a.start_time ?? ''
    const bt = b.start_time ?? ''
    if (at !== bt) {
      if (at === '') return 1
      if (bt === '') return -1
      return at.localeCompare(bt)
    }
    const av = a.venue ?? ''
    const bv = b.venue ?? ''
    if (av !== bv) return av.localeCompare(bv)
    return String(a.session_name ?? '').localeCompare(String(b.session_name ?? ''))
  }),
)

const venueOptions = computed(() =>
  [
    ...new Set(
      sessions.value
        .map((row: ScheduleSession) => row.venue)
        .filter((value: string | null): value is string => Boolean(value)),
    ),
  ].sort(),
)

/** Kanban: pick a day, columns are its venues running side by side. */
const kanbanDays = computed(() =>
  sessionsByDay.value.map(([day]: [string, ScheduleSession[]]) => day),
)
const kanbanSessions = computed(() =>
  sortedSessions.value.filter((session: ScheduleSession) =>
    kanbanDay.value ? session.session_date === kanbanDay.value : true,
  ),
)
const kanbanVenues = computed(() => {
  const venues = new Map<string, ScheduleSession[]>()
  for (const session of kanbanSessions.value) {
    const venue = session.venue?.trim() || 'No venue'
    const list = venues.get(venue) ?? []
    list.push(session)
    venues.set(venue, list)
  }
  return [...venues.entries()].sort((a, b) => a[0].localeCompare(b[0]))
})

watch(
  kanbanDays,
  (days: string[]) => {
    if (!kanbanDay.value && days.length > 0) kanbanDay.value = days[0] ?? ''
    if (kanbanDay.value && !days.includes(kanbanDay.value))
      kanbanDay.value = days[0] ?? ''
  },
  { immediate: true },
)

function sessionTypeLabel(type: string): string {
  return SESSION_TYPE_LABELS[type] ?? type
}

function timeRange(session: ScheduleSession): string {
  const start = session.start_time ? session.start_time.slice(0, 5) : ''
  const end = session.end_time ? session.end_time.slice(0, 5) : ''
  if (start && end) return `${start}–${end}`
  return start || end
}

async function loadSessions(): Promise<void> {
  sessionsPending.value = true
  sessionsError.value = ''
  try {
    const res = await api.get<{ data: ScheduleSession[] }>('/api/attendance', {
      query: { event: props.eventId, limit: 100 },
    })
    sessions.value = res.data ?? []
  } catch (cause) {
    sessionsError.value =
      (cause as { message?: string }).message ?? 'Could not load sessions'
  } finally {
    sessionsPending.value = false
  }
}

function addConcurrentRow(): void {
  concurrentRows.value.push({ name: '', venue: '', speakers: [] })
}

function removeConcurrentRow(index: number): void {
  if (concurrentRows.value.length <= 1) return
  concurrentRows.value.splice(index, 1)
}

async function createConcurrentSessions(): Promise<void> {
  concurrentError.value = ''
  if (concurrentForm.session_date === '') {
    concurrentError.value = 'Choose the date the sessions run on.'
    return
  }
  if (
    concurrentForm.start_time !== '' &&
    concurrentForm.end_time !== '' &&
    concurrentForm.end_time < concurrentForm.start_time
  ) {
    concurrentError.value = 'End time must be the same as or after the start time.'
    return
  }
  const rows = concurrentRows.value
    .map((row: ConcurrentRow) => ({
      ...row,
      name: row.name.trim(),
      venue: row.venue.trim(),
    }))
    .filter((row: ConcurrentRow) => row.name !== '' || row.venue !== '')
  if (rows.length === 0) {
    concurrentError.value = 'Add at least one session name.'
    return
  }
  if (rows.some((row: ConcurrentRow) => row.name === '')) {
    concurrentError.value = 'Every row needs a session name.'
    return
  }
  concurrentSaving.value = true
  try {
    for (const row of rows) {
      await api.post('/api/attendance', {
        event: props.eventId,
        session_date: concurrentForm.session_date,
        session_type: concurrentForm.session_type,
        session_name: row.name,
        ...(concurrentForm.start_time === ''
          ? {}
          : { start_time: concurrentForm.start_time }),
        ...(concurrentForm.end_time === '' ? {} : { end_time: concurrentForm.end_time }),
        ...(row.venue === '' ? {} : { venue: row.venue }),
        ...(row.speakers.length > 0 ? { speakers: row.speakers } : {}),
        public_visible: true,
        requires_checkout: false,
        headcount_men: 0,
        headcount_women: 0,
        headcount_children: 0,
      })
    }
    concurrentRows.value = [
      { name: '', venue: '', speakers: [] },
      { name: '', venue: '', speakers: [] },
    ]
    concurrentForm.session_date = ''
    concurrentForm.start_time = ''
    concurrentForm.end_time = ''
    showSessionForm.value = false
    await loadSessions()
  } catch (cause) {
    concurrentError.value =
      (cause as { message?: string }).message ??
      'Some sessions were created before the error — check the list.'
    await loadSessions()
  } finally {
    concurrentSaving.value = false
  }
}

async function createSession(): Promise<void> {
  if (
    newSession.value.session_date === '' ||
    newSession.value.session_name.trim() === ''
  ) {
    sessionError.value = 'Give the session a date and a name.'
    return
  }
  if (
    newSession.value.start_time !== '' &&
    newSession.value.end_time !== '' &&
    newSession.value.end_time < newSession.value.start_time
  ) {
    sessionError.value = 'End time must be the same as or after the start time.'
    return
  }
  sessionSaving.value = true
  sessionError.value = ''
  try {
    await api.post('/api/attendance', {
      event: props.eventId,
      session_date: newSession.value.session_date,
      session_type: newSession.value.session_type,
      session_name: newSession.value.session_name.trim(),
      ...(newSession.value.start_time === ''
        ? {}
        : { start_time: newSession.value.start_time }),
      ...(newSession.value.end_time === ''
        ? {}
        : { end_time: newSession.value.end_time }),
      ...(newSession.value.venue.trim() === ''
        ? {}
        : { venue: newSession.value.venue.trim() }),
      ...(newSession.value.speakers.length > 0
        ? { speakers: newSession.value.speakers }
        : {}),
      ...(newSession.value.join_url.trim() === ''
        ? {}
        : { join_url: newSession.value.join_url.trim() }),
      public_visible: newSession.value.public_visible,
      requires_checkout: newSession.value.requires_checkout,
      headcount_men: 0,
      headcount_women: 0,
      headcount_children: 0,
    })
    newSession.value = blankSession()
    showSessionForm.value = false
    await loadSessions()
  } catch (cause) {
    sessionError.value =
      (cause as { message?: string }).message ?? 'Could not add the session'
  } finally {
    sessionSaving.value = false
  }
}

async function toggleSession(id: string): Promise<void> {
  openSession.value = openSession.value === id ? null : id
  if (openSession.value === id && !activities.value[id]) await loadActivities(id)
}

async function loadActivities(sessionId: string): Promise<void> {
  try {
    const res = await api.get<{ data: ProgrammeItem[] }>(
      `/api/attendance/sessions/${sessionId}/activities`,
    )
    activities.value = { ...activities.value, [sessionId]: res.data ?? [] }
  } catch (cause) {
    itemError.value = (cause as { message?: string }).message ?? 'Could not load items'
  }
}

function itemDraft(sessionId: string): {
  activity_type: string
  title: string
  duration: string
  speaker: string
  speakers: string[]
} {
  const found = newItem.value[sessionId]
  if (found) return found
  const draft = {
    activity_type: 'music',
    title: '',
    duration: '',
    speaker: '',
    speakers: [] as string[],
  }
  newItem.value = { ...newItem.value, [sessionId]: draft }
  return draft
}

async function addItem(sessionId: string): Promise<void> {
  const draft = itemDraft(sessionId)
  if (draft.title.trim() === '') {
    itemError.value = 'Name the programme item.'
    return
  }
  itemSaving.value = true
  itemError.value = ''
  try {
    const existing = activities.value[sessionId] ?? []
    await api.post(`/api/attendance/sessions/${sessionId}/activities`, {
      activity_type: draft.activity_type,
      title: draft.title.trim(),
      position: existing.length,
      ...(draft.duration === '' ? {} : { duration_minutes: Number(draft.duration) }),
      ...(draft.speakers.length > 0 ? { speakers: draft.speakers } : {}),
    })
    newItem.value = {
      ...newItem.value,
      [sessionId]: {
        activity_type: 'music',
        title: '',
        duration: '',
        speaker: '',
        speakers: [] as string[],
      },
    }
    await loadActivities(sessionId)
  } catch (cause) {
    itemError.value = (cause as { message?: string }).message ?? 'Could not add the item'
  } finally {
    itemSaving.value = false
  }
}

async function setSpeakers(
  sessionId: string,
  itemId: string,
  speakers: string[],
): Promise<void> {
  itemError.value = ''
  try {
    await api.patch(`/api/attendance/activities/${itemId}`, {
      speakers,
    })
    await loadActivities(sessionId)
  } catch (cause) {
    itemError.value =
      (cause as { message?: string }).message ?? 'Could not link the speakers'
  }
}

async function setItemSpeakers(
  sessionId: string,
  itemId: string,
  value: unknown,
): Promise<void> {
  const ids = Array.isArray(value) ? value.map(String).filter(Boolean) : []
  await setSpeakers(sessionId, itemId, ids)
}

async function removeItem(sessionId: string, itemId: string): Promise<void> {
  itemError.value = ''
  try {
    await api.remove(`/api/attendance/activities/${itemId}`)
    await loadActivities(sessionId)
  } catch (cause) {
    itemError.value =
      (cause as { message?: string }).message ?? 'Could not remove the item'
  }
}

async function moveItem(sessionId: string, index: number, delta: -1 | 1): Promise<void> {
  const list = [...(activities.value[sessionId] ?? [])]
  const other = index + delta
  if (other < 0 || other >= list.length) return
  const current = list[index]
  const swap = list[other]
  if (!current || !swap) return
  itemError.value = ''
  try {
    await api.patch(`/api/attendance/activities/${current.id}`, { position: other })
    await api.patch(`/api/attendance/activities/${swap.id}`, { position: index })
    await loadActivities(sessionId)
  } catch (cause) {
    itemError.value = (cause as { message?: string }).message ?? 'Could not reorder items'
  }
}

function beginEdit(session: ScheduleSession): void {
  editingSession.value = session.id
  openSession.value = session.id
  editError.value = ''
  editForm.value = {
    session_date: session.session_date,
    session_type: session.session_type,
    session_name: session.session_name ?? '',
    start_time: session.start_time ? session.start_time.slice(0, 5) : '',
    end_time: session.end_time ? session.end_time.slice(0, 5) : '',
    venue: session.venue ?? '',
    speakers: [...(session.speakers ?? [])],
    join_url: session.join_url ?? '',
    public_visible: session.public_visible !== false,
    requires_checkout: session.requires_checkout === true,
    summary: session.summary ?? '',
  }
}

function cancelEdit(): void {
  editingSession.value = null
  editError.value = ''
}

async function saveSession(id: string): Promise<void> {
  if (editForm.value.session_date === '' || editForm.value.session_name.trim() === '') {
    editError.value = 'Give the session a date and a name.'
    return
  }
  if (
    editForm.value.start_time !== '' &&
    editForm.value.end_time !== '' &&
    editForm.value.end_time < editForm.value.start_time
  ) {
    editError.value = 'End time must be the same as or after the start time.'
    return
  }
  editSaving.value = true
  editError.value = ''
  try {
    await api.patch(`/api/attendance/sessions/${id}`, {
      session_date: editForm.value.session_date,
      session_type: editForm.value.session_type,
      session_name: editForm.value.session_name.trim(),
      start_time: editForm.value.start_time === '' ? null : editForm.value.start_time,
      end_time: editForm.value.end_time === '' ? null : editForm.value.end_time,
      venue: editForm.value.venue.trim() === '' ? null : editForm.value.venue.trim(),
      speakers: editForm.value.speakers,
      join_url:
        editForm.value.join_url.trim() === '' ? null : editForm.value.join_url.trim(),
      public_visible: editForm.value.public_visible,
      requires_checkout: editForm.value.requires_checkout,
      summary: editForm.value.summary.trim() === '' ? null : editForm.value.summary,
    })
    editingSession.value = null
    await loadSessions()
  } catch (cause) {
    editError.value =
      (cause as { message?: string }).message ?? 'Could not save the session'
  } finally {
    editSaving.value = false
  }
}

function activityLabel(type: string): string {
  return ACTIVITY_LABELS[type] ?? type
}

onMounted(() => {
  void loadSessions()
  void loadSpeakers()
})
</script>

<template>
  <div>
    <p
      v-if="sessionsPending"
      role="status"
      aria-live="polite"
      class="text-sm text-gray-500"
    >
      Loading schedule…
    </p>
    <p v-else-if="sessionsError !== ''" class="text-sm text-red-600">
      {{ sessionsError }}
    </p>
    <div v-else-if="sortedSessions.length === 0">
      <UCard>
        <EmptyState
          title="No schedule yet"
          description="Add days, services and sessions. Turn on check-in for any event where ushers take attendance."
        />
      </UCard>
    </div>
    <div v-else class="space-y-3">
      <div
        class="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Schedule view"
      >
        <UButton
          size="sm"
          :color="scheduleView === 'table' ? 'primary' : 'neutral'"
          :variant="scheduleView === 'table' ? 'solid' : 'outline'"
          icon="i-lucide-table"
          label="Table"
          @click="scheduleView = 'table'"
        />
        <UButton
          size="sm"
          :color="scheduleView === 'list' ? 'primary' : 'neutral'"
          :variant="scheduleView === 'list' ? 'solid' : 'outline'"
          icon="i-lucide-list"
          label="Groups"
          @click="scheduleView = 'list'"
        />
        <UButton
          size="sm"
          :color="scheduleView === 'kanban' ? 'primary' : 'neutral'"
          :variant="scheduleView === 'kanban' ? 'solid' : 'outline'"
          icon="i-lucide-columns-3"
          label="Kanban"
          @click="scheduleView = 'kanban'"
        />
        <UButton
          size="sm"
          :color="scheduleView === 'timeline' ? 'primary' : 'neutral'"
          :variant="scheduleView === 'timeline' ? 'solid' : 'outline'"
          icon="i-lucide-clock"
          label="Timeline"
          @click="scheduleView = 'timeline'"
        />
        <USelectMenu
          v-if="scheduleView === 'kanban'"
          v-model="kanbanDay"
          :items="kanbanDays"
          class="w-48"
          aria-label="Kanban day"
        />
      </div>
      <div v-if="scheduleView === 'table'" class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-sm">
          <thead>
            <tr
              class="text-left text-xs font-semibold uppercase tracking-wide text-gray-500"
            >
              <th class="px-3 py-2">Date</th>
              <th class="px-3 py-2">Time</th>
              <th class="px-3 py-2">Session</th>
              <th class="px-3 py-2">Type</th>
              <th class="px-3 py-2">Venue</th>
              <th class="px-3 py-2">Speakers</th>
              <th v-if="props.canEdit" class="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="session in sortedSessions"
              :key="session.id"
              class="border-t border-gray-100 align-top dark:border-gray-800"
            >
              <td class="whitespace-nowrap px-3 py-2">
                {{ scheduleDayLabel(session.session_date) }}
              </td>
              <td class="whitespace-nowrap px-3 py-2">{{ timeRange(session) || '—' }}</td>
              <td class="px-3 py-2 font-medium">
                {{ session.session_name }}
                <UBadge
                  v-if="!session.public_visible"
                  color="warning"
                  variant="subtle"
                  size="xs"
                  class="ml-1"
                  >Hidden</UBadge
                >
              </td>
              <td class="whitespace-nowrap px-3 py-2">
                {{ sessionTypeLabel(session.session_type) }}
              </td>
              <td class="px-3 py-2">{{ session.venue || '—' }}</td>
              <td class="px-3 py-2">{{ sessionSpeakerNames(session) || '—' }}</td>
              <td v-if="props.canEdit" class="whitespace-nowrap px-3 py-2 text-right">
                <UButton
                  v-if="canOpenRoster"
                  :to="`/attendance/${session.id}`"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-list-checks"
                  label="Roster"
                  class="mr-1"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  label="Edit"
                  @click="beginEdit(session)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="scheduleView === 'kanban'" class="overflow-x-auto">
        <div class="flex min-w-max items-start gap-3">
          <div
            v-for="[venue, venueSessions] in kanbanVenues"
            :key="venue"
            class="w-72 shrink-0 rounded-xl border border-gray-200 bg-gray-50 p-2 dark:border-gray-800 dark:bg-gray-900"
          >
            <p class="px-1 py-1 text-sm font-semibold">{{ venue }}</p>
            <div class="space-y-2">
              <div
                v-for="session in venueSessions"
                :key="session.id"
                class="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
              >
                <button
                  type="button"
                  class="block w-full p-2 text-left"
                  @click="toggleSession(session.id)"
                >
                  <p class="text-sm font-medium">{{ session.session_name }}</p>
                  <p class="mt-0.5 text-xs text-gray-500">
                    {{ scheduleDayLabel(session.session_date) }} ·
                    {{ timeRange(session) }}
                  </p>
                  <p class="text-xs text-gray-500">
                    {{ sessionTypeLabel(session.session_type) }}
                  </p>
                  <p
                    v-if="speakerNamesOf(session.speakers).length > 0"
                    class="mt-0.5 text-xs font-medium text-primary-700"
                  >
                    {{ speakerNamesOf(session.speakers) }}
                  </p>
                </button>
                <div
                  v-if="props.canEdit"
                  class="flex justify-end border-t border-gray-100 px-2 py-1.5 dark:border-gray-700"
                >
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="beginEdit(session)"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
        <p v-if="kanbanVenues.length === 0" class="text-sm text-gray-500">
          No sessions on this day yet.
        </p>
      </div>
      <template v-if="scheduleView === 'timeline'">
        <div class="space-y-6">
          <section
            v-for="[day, daySessions] in sessionsByDay"
            :key="`timeline-${day}`"
            class="space-y-2"
          >
            <h3
              class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              {{ scheduleDayLabel(day) }}
            </h3>
            <div
              class="relative ml-2 border-l-2 border-gray-200 pl-4 dark:border-gray-800"
            >
              <article
                v-for="session in daySessions"
                :key="`timeline-${session.id}`"
                class="relative pb-4 last:pb-0"
              >
                <span
                  class="absolute -left-[1.45rem] top-4 size-3 rounded-full border-2 border-white bg-primary-600 ring-2 ring-primary-100 dark:border-gray-900 dark:ring-primary-950"
                  aria-hidden="true"
                />
                <div class="flex gap-3">
                  <div
                    class="w-20 shrink-0 pt-3 text-right text-xs tabular-nums text-gray-600 dark:text-gray-300"
                  >
                    <p class="font-semibold">
                      {{ session.start_time ? session.start_time.slice(0, 5) : '—' }}
                    </p>
                    <p v-if="session.end_time" class="text-[11px] text-gray-400">
                      {{ session.end_time.slice(0, 5) }}
                    </p>
                  </div>
                  <div
                    class="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white p-3 shadow-xs dark:border-gray-800 dark:bg-gray-900"
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <h4 class="text-sm font-semibold">{{ session.session_name }}</h4>
                      <UBadge color="neutral" variant="subtle" size="xs">
                        {{ sessionTypeLabel(session.session_type) }}
                      </UBadge>
                      <UBadge
                        v-if="!session.public_visible"
                        color="warning"
                        variant="subtle"
                        size="xs"
                      >
                        Hidden
                      </UBadge>
                      <UBadge
                        v-if="session.requires_checkout"
                        color="neutral"
                        variant="subtle"
                        size="xs"
                      >
                        Check-out
                      </UBadge>
                      <UButton
                        v-if="props.canEdit"
                        class="ml-auto"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        label="Edit"
                        @click="beginEdit(session)"
                      />
                    </div>
                    <div
                      v-if="session.venue || session.join_url"
                      class="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500"
                    >
                      <span v-if="session.venue" class="inline-flex items-center gap-1">
                        <UIcon name="i-lucide-map-pin" class="size-3.5" />
                        {{ session.venue }}
                      </span>
                      <a
                        v-if="session.join_url"
                        :href="session.join_url"
                        target="_blank"
                        rel="noopener"
                        class="inline-flex items-center gap-1 text-primary-600 hover:underline"
                      >
                        <UIcon name="i-lucide-link" class="size-3.5" />
                        Join link
                      </a>
                    </div>
                    <p
                      v-if="sessionSpeakerNames(session)"
                      class="mt-1 text-xs font-medium text-primary-700 dark:text-primary-300"
                    >
                      {{ sessionSpeakerNames(session) }}
                    </p>
                    <p
                      v-if="session.summary"
                      class="mt-1 whitespace-pre-line text-xs text-gray-600 dark:text-gray-400"
                    >
                      {{ session.summary }}
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </section>
        </div>
      </template>
      <template v-if="scheduleView === 'list'">
        <div v-for="[day, daySessions] in sessionsByDay" :key="day" class="space-y-3">
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-left text-sm font-semibold dark:border-gray-800 dark:bg-gray-900"
            :aria-expanded="!collapsedDays.includes(day)"
            @click="toggleDay(day)"
          >
            <UIcon
              :name="
                collapsedDays.includes(day)
                  ? 'i-lucide-chevron-right'
                  : 'i-lucide-chevron-down'
              "
              class="size-4 text-gray-400"
            />
            {{ scheduleDayLabel(day) }}
            <span class="font-normal text-gray-500"
              >{{ daySessions.length }} session{{
                daySessions.length === 1 ? '' : 's'
              }}</span
            >
          </button>
          <template v-if="!collapsedDays.includes(day)">
            <UCard v-for="session in daySessions" :key="session.id">
              <template #header>
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    class="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                    @click="toggleSession(session.id)"
                  >
                    <span class="font-semibold">{{ session.session_name }}</span>
                    <UBadge color="neutral" variant="subtle">
                      {{ sessionTypeLabel(session.session_type) }}
                    </UBadge>
                    <span class="text-xs text-gray-500">{{ session.session_date }}</span>
                    <span v-if="timeRange(session)" class="text-xs text-gray-500">
                      {{ timeRange(session) }}
                    </span>
                    <span v-if="session.venue" class="text-xs text-gray-500">
                      · {{ session.venue }}
                    </span>
                    <span
                      v-if="sessionSpeakerNames(session).length > 0"
                      class="text-xs font-medium text-primary-700"
                    >
                      {{ sessionSpeakerNames(session) }}
                    </span>
                    <UBadge
                      v-if="!session.public_visible"
                      color="warning"
                      variant="subtle"
                      size="xs"
                    >
                      Hidden from public
                    </UBadge>
                    <UBadge
                      v-if="session.requires_checkout"
                      color="neutral"
                      variant="subtle"
                      size="xs"
                    >
                      Check-out
                    </UBadge>
                    <UIcon
                      :name="
                        openSession === session.id
                          ? 'i-lucide-chevron-up'
                          : 'i-lucide-chevron-down'
                      "
                      class="ml-auto size-4 text-gray-400"
                    />
                  </button>
                  <UButton
                    v-if="props.canEdit"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="beginEdit(session)"
                  />
                </div>
              </template>
              <div v-if="openSession === session.id">
                <ul v-if="(activities[session.id] ?? []).length > 0" class="space-y-1.5">
                  <li
                    v-for="(item, index) in activities[session.id]"
                    :key="item.id"
                    class="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 text-sm dark:bg-gray-900"
                  >
                    <span class="font-mono text-xs text-gray-500">{{ index + 1 }}</span>
                    <template v-if="editingItemId === item.id">
                      <USelect
                        v-model="itemEdit.activity_type"
                        :items="
                          SESSION_ACTIVITY_TYPES.map((type: string) => ({
                            label: activityLabel(type),
                            value: type,
                          }))
                        "
                        size="xs"
                        class="w-36"
                      />
                      <UInput
                        v-model="itemEdit.title"
                        size="xs"
                        class="min-w-48 flex-1"
                      />
                      <UInput
                        v-model="itemEdit.duration"
                        type="number"
                        min="0"
                        size="xs"
                        class="w-20"
                        placeholder="min"
                      />
                      <USelectMenu
                        v-model="itemEdit.speakers"
                        :items="speakerMultiOptions"
                        value-key="value"
                        multiple
                        size="xs"
                        class="w-44"
                        aria-label="Speakers for this item"
                      />
                      <UButton
                        size="xs"
                        label="Save"
                        :loading="itemSaving"
                        @click="saveItem(session.id, item)"
                      />
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        label="Cancel"
                        @click="cancelItemEdit()"
                      />
                    </template>
                    <template v-else>
                      <span class="font-medium">{{
                        activityLabel(item.activity_type)
                      }}</span>
                      <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
                    </template>
                    <USelectMenu
                      v-if="props.canEdit && speakers.length > 0"
                      :model-value="item.speakers ?? []"
                      :items="speakerMultiOptions"
                      value-key="value"
                      multiple
                      size="xs"
                      class="w-44"
                      aria-label="Speakers for this item"
                      @update:model-value="setItemSpeakers(session.id, item.id, $event)"
                    />
                    <span
                      v-else-if="sessionSpeakerNames(item).length > 0"
                      class="shrink-0 text-xs font-medium text-primary-700"
                    >
                      {{ sessionSpeakerNames(item) }}
                    </span>
                    <span
                      v-if="item.duration_minutes !== null"
                      class="text-xs text-gray-500"
                    >
                      {{ item.duration_minutes }} min
                    </span>
                    <template v-if="props.canEdit && editingItemId !== item.id">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        :aria-label="`Edit ${item.title}`"
                        @click="beginItemEdit(item)"
                      />
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-arrow-up"
                        :disabled="index === 0"
                        :aria-label="`Move ${item.title} up`"
                        @click="moveItem(session.id, index, -1)"
                      />
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-arrow-down"
                        :disabled="index === (activities[session.id] ?? []).length - 1"
                        :aria-label="`Move ${item.title} down`"
                        @click="moveItem(session.id, index, 1)"
                      />
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-x"
                        :aria-label="`Remove ${item.title}`"
                        @click="removeItem(session.id, item.id)"
                      />
                    </template>
                  </li>
                </ul>
                <p v-else class="text-sm text-gray-500">No programme items yet.</p>
                <div v-if="props.canEdit" class="mt-3 flex flex-wrap items-end gap-2">
                  <UFormField label="Type" class="w-36">
                    <USelect
                      v-model="itemDraft(session.id).activity_type"
                      :items="
                        SESSION_ACTIVITY_TYPES.map((type: string) => ({
                          label: activityLabel(type),
                          value: type,
                        }))
                      "
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Item" class="min-w-48 flex-1">
                    <UInput
                      v-model="itemDraft(session.id).title"
                      placeholder="e.g. Opening prayer"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Minutes" class="w-24">
                    <UInput
                      v-model="itemDraft(session.id).duration"
                      type="number"
                      min="0"
                      placeholder="10"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField v-if="speakers.length > 0" label="Speakers" class="w-56">
                    <USelectMenu
                      v-model="itemDraft(session.id).speakers"
                      :items="speakerMultiOptions"
                      value-key="value"
                      multiple
                      placeholder="Add a person…"
                      class="w-full"
                    />
                  </UFormField>
                  <UButton
                    label="Add item"
                    icon="i-lucide-plus"
                    :loading="itemSaving"
                    @click="addItem(session.id)"
                  />
                </div>
                <p v-if="itemError !== ''" class="mt-2 text-sm text-red-600">
                  {{ itemError }}
                </p>
              </div>
            </UCard>
          </template>
        </div>
      </template>
    </div>
    <div v-if="props.canEdit" class="mt-4 flex justify-end">
      <UButton
        size="sm"
        icon="i-lucide-plus"
        label="Add session"
        @click="showSessionForm = true"
      />
    </div>

    <UModal
      :dismissible="false"
      v-if="props.canEdit"
      :open="editingSession !== null"
      title="Edit session"
      @update:open="!$event && cancelEdit()"
    >
      <template #body>
        <div class="space-y-3">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Date">
              <UInput v-model="editForm.session_date" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Type">
              <USelect
                v-model="editForm.session_type"
                :items="
                  SESSION_TYPE_OPTIONS.map((type: string) => ({
                    label: sessionTypeLabel(type),
                    value: type,
                  }))
                "
                class="w-full"
              />
            </UFormField>
            <UFormField label="Name" class="sm:col-span-2">
              <UInput v-model="editForm.session_name" class="w-full" />
            </UFormField>
            <UFormField label="Starts">
              <UInput v-model="editForm.start_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Ends">
              <UInput v-model="editForm.end_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Venue / room">
              <UInput
                v-model="editForm.venue"
                list="schedule-venues"
                placeholder="e.g. Main hall"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Join link"
              hint="Hybrid breakout only; leave blank for a single hall."
            >
              <UInput v-model="editForm.join_url" type="url" class="w-full" />
            </UFormField>
            <UFormField label="Speakers" hint="A panel can carry several.">
              <USelectMenu
                v-model="editForm.speakers"
                :items="speakerMultiOptions"
                value-key="value"
                multiple
                placeholder="Add a person…"
                class="w-full"
              />
            </UFormField>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <UCheckbox
              v-model="editForm.public_visible"
              label="Show on the public schedule"
            />
            <UCheckbox
              v-model="editForm.requires_checkout"
              label="Outdoor / off-site — track return check-out"
            />
          </div>
          <UFormField
            label="Session summary"
            hint="Used by Reports → Summary and the combined event report."
          >
            <UTextarea
              v-model="editForm.summary"
              :rows="3"
              maxlength="4000"
              placeholder="What happened in this session?"
              class="w-full"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full items-center justify-end gap-2">
          <p v-if="editError !== ''" class="mr-auto text-sm text-red-600">
            {{ editError }}
          </p>
          <UButton color="neutral" variant="ghost" label="Cancel" @click="cancelEdit()" />
          <UButton
            label="Save session"
            icon="i-lucide-save"
            :loading="editSaving"
            :disabled="editingSession === null"
            @click="editingSession && saveSession(editingSession)"
          />
        </div>
      </template>
    </UModal>

    <UModal
      :dismissible="false"
      v-if="props.canEdit"
      v-model:open="showSessionForm"
      title="Add a session"
    >
      <template #body>
        <UFormField
          label="Concurrent sessions"
          hint="On = several breakouts at the same date and time, each with its own venue."
          class="mb-3"
        >
          <USwitch v-model="sessionConcurrent" />
        </UFormField>
        <div v-if="!sessionConcurrent">
          <div class="flex flex-wrap items-end gap-2">
            <UFormField label="Date" class="w-40">
              <UInput v-model="newSession.session_date" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Type" class="w-40">
              <USelect
                v-model="newSession.session_type"
                :items="
                  SESSION_TYPE_OPTIONS.map((type: string) => ({
                    label: sessionTypeLabel(type),
                    value: type,
                  }))
                "
                class="w-full"
              />
            </UFormField>
            <UFormField label="Name" class="min-w-48 flex-1">
              <UInput
                v-model="newSession.session_name"
                placeholder="e.g. Day 2 — Morning"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Starts" class="w-32">
              <UInput v-model="newSession.start_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Ends" class="w-32">
              <UInput v-model="newSession.end_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Venue / room" class="w-48">
              <UInput
                v-model="newSession.venue"
                list="schedule-venues"
                placeholder="e.g. Main hall / Room 1"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Join link"
              class="w-56"
              hint="Hybrid breakout only; blank for a single hall."
            >
              <UInput v-model="newSession.join_url" type="url" class="w-full" />
            </UFormField>
            <UFormField label="Speakers" class="w-64">
              <USelectMenu
                v-model="newSession.speakers"
                :items="speakerMultiOptions"
                value-key="value"
                multiple
                placeholder="Add a person…"
                class="w-full"
              />
            </UFormField>
            <UButton
              label="Add session"
              icon="i-lucide-plus"
              :loading="sessionSaving"
              @click="submitSessionModal"
            />
          </div>
          <div class="mt-2 flex flex-wrap items-center gap-4 text-sm">
            <UCheckbox
              v-model="newSession.requires_checkout"
              label="Outdoor / off-site — track return check-out"
            />
            <span class="text-xs text-gray-500">
              Return check appears in the Check-in tab when this session is selected.
            </span>
          </div>
          <datalist id="schedule-venues">
            <option v-for="venue in venueOptions" :key="venue" :value="venue" />
          </datalist>
          <p v-if="sessionError !== ''" class="mt-2 text-sm text-red-600">
            {{ sessionError }}
          </p>
        </div>
        <div v-else>
          <div class="grid gap-2 sm:grid-cols-4">
            <UFormField label="Date">
              <UInput v-model="concurrentForm.session_date" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Starts">
              <UInput v-model="concurrentForm.start_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Ends">
              <UInput v-model="concurrentForm.end_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Type">
              <USelect
                v-model="concurrentForm.session_type"
                :items="
                  SESSION_TYPE_OPTIONS.map((type: string) => ({
                    label: sessionTypeLabel(type),
                    value: type,
                  }))
                "
                class="w-full"
              />
            </UFormField>
          </div>
          <div class="mt-3 space-y-2">
            <div
              v-for="(row, index) in concurrentRows"
              :key="index"
              class="grid gap-2 sm:grid-cols-[1.2fr_1fr_1fr_auto]"
            >
              <UInput v-model="row.name" placeholder="Session name" class="w-full" />
              <UInput
                v-model="row.venue"
                list="schedule-venues"
                placeholder="Venue / room"
                class="w-full"
              />
              <USelectMenu
                v-model="row.speakers"
                :items="speakerMultiOptions"
                value-key="value"
                multiple
                placeholder="Add a person…"
                class="w-full"
              />
              <UButton
                icon="i-lucide-trash-2"
                color="neutral"
                variant="ghost"
                :disabled="concurrentRows.length <= 1"
                @click="removeConcurrentRow(index)"
              />
            </div>
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <UButton
              label="Add another row"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              @click="addConcurrentRow"
            />
            <UButton
              label="Create sessions"
              icon="i-lucide-calendar-plus"
              :loading="concurrentSaving"
              @click="createConcurrentSessions"
            />
          </div>
          <p v-if="concurrentError !== ''" class="mt-2 text-sm text-red-600">
            {{ concurrentError }}
          </p>
        </div>
      </template>
    </UModal>
  </div>
</template>
