<script setup lang="ts">
import type { CalendarItemType } from '@afc/shared'
import {
  CALENDAR_REMINDER_CATEGORIES,
  CALENDAR_REMINDER_CATEGORY_LABELS,
  CALENDAR_REMINDER_NTH_OPTIONS,
  CALENDAR_REMINDER_RECURRENCES,
  CALENDAR_REMINDER_RECURRENCE_LABELS,
  CALENDAR_REMINDER_WEEKDAY_LABELS,
  CALENDAR_TYPE_META,
  COLLECTIONS,
  calendarPillClass,
} from '@afc/shared'
import {
  isCalendarView,
  isISODate,
  rangeForView,
  shiftFocused,
  todayISO,
} from '~/utils/calendar-ranges'
import type { CalendarView, CalendarViewItem } from '~/utils/calendar-ranges'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()

function queryParam(name: string): string {
  const value = route.query[name]
  return typeof value === 'string' ? value : ''
}

/** Month is the default view; view + focused date live in the query (deep-linkable). */
const initialView = queryParam('view')
const view = ref<CalendarView>(isCalendarView(initialView) ? initialView : 'month')
const initialDate = queryParam('date')
const focused = ref<string>(isISODate(initialDate) ? initialDate : todayISO())
/** Staff = scoped feed; Public = the session-free published-public feed preview. */
const scope = ref<'staff' | 'public'>(
  queryParam('scope') === 'public' ? 'public' : 'staff',
)
const itemType = ref(queryParam('item_type') || 'all')

/** The feed is paged per visible range (server cap of 200 unchanged). */
const range = computed(() => rangeForView(view.value, focused.value))
const endpoint = computed(() =>
  scope.value === 'public' ? '/api/calendar/public' : '/api/calendar',
)
const query = computed(() => ({
  date_from: range.value.from,
  date_to: range.value.to,
  ...(itemType.value !== 'all' ? { item_type: itemType.value as CalendarItemType } : {}),
}))
const {
  data,
  pending,
  refresh: refreshFeed,
} = await useAsyncData(
  'calendar-feed',
  () =>
    api.get<{ data: Record<string, unknown>[] }>(endpoint.value, { query: query.value }),
  { watch: [query, endpoint] },
)

/** Keep the URL behind the state so every view is a shareable link. */
watch([view, focused, scope, itemType], () => {
  router.replace({
    query: {
      view: view.value,
      date: focused.value,
      ...(scope.value === 'public' ? { scope: 'public' } : {}),
      ...(itemType.value !== 'all' ? { item_type: itemType.value } : {}),
    },
  })
})

/** Same-page strip navigation (AFC-588): query-only link, sync the filter. */
watch(
  () => route.query.item_type,
  (next: unknown) => {
    const value = typeof next === 'string' ? next : 'all'
    if (value !== itemType.value) itemType.value = value
  },
)

/* Legend chips (AFC-853): per-type counts; clicking a chip filters to
 * that type, clicking again clears back to all. */
const legendCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = {
    service: 0,
    event: 0,
    programme: 0,
    celebration: 0,
    birthday: 0,
    anniversary: 0,
    task: 0,
    marriage: 0,
    reminder: 0,
  }
  for (const row of rows.value) {
    if (row.item_type in counts) counts[row.item_type]! += 1
  }
  return counts
})

/**
 * Category checklist (AFC-879, Kargul reference): staff show/hide whole
 * categories without changing the shareable item_type link. Persisted per
 * browser; unknown stored values are dropped so a future type never
 * hides by accident.
 */
const HIDDEN_KEY = 'afc-calendar-hidden-types'
const ALL_TYPES = [
  'service',
  'event',
  'programme',
  'celebration',
  'birthday',
  'anniversary',
  'task',
  'marriage',
  'reminder',
]
const hiddenTypes = ref<string[]>([])
if (import.meta.client) {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]')
    if (Array.isArray(stored)) {
      hiddenTypes.value = stored.filter(
        (entry: unknown): entry is string =>
          typeof entry === 'string' && ALL_TYPES.includes(entry),
      )
    }
  } catch {
    hiddenTypes.value = []
  }
}

function persistHiddenTypes(): void {
  if (import.meta.client) {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(hiddenTypes.value))
    } catch {
      /* Storage full or blocked: the session choice still applies. */
    }
  }
}
function toggleHidden(type: string): void {
  hiddenTypes.value = hiddenTypes.value.includes(type)
    ? hiddenTypes.value.filter((entry: string) => entry !== type)
    : [...hiddenTypes.value, type]
  persistHiddenTypes()
}
function clearHiddenTypes(): void {
  hiddenTypes.value = []
  persistHiddenTypes()
}

/** Rows after the checklist hides categories (legend + grid follow). */
const shownRows = computed<CalendarViewItem[]>(() =>
  hiddenTypes.value.length === 0
    ? rows.value
    : rows.value.filter(
        (row: CalendarViewItem) => !hiddenTypes.value.includes(row.item_type),
      ),
)

/* Keyboard (AFC-853, Kargul reference): T today, arrows move, M/W/D/L/Y
 * switch views. Ignored while typing in a field. */
function onCalendarKeys(e: KeyboardEvent): void {
  const target = e.target as HTMLElement | null
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable)
  )
    return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  const key = e.key.toLowerCase()
  if (key === 't') focused.value = todayISO()
  else if (key === 'arrowleft')
    focused.value = shiftFocused(view.value, focused.value, -1)
  else if (key === 'arrowright')
    focused.value = shiftFocused(view.value, focused.value, 1)
  else if (key === 'm') view.value = 'month'
  else if (key === 'w') view.value = 'week'
  else if (key === 'd') view.value = 'day'
  else if (key === 'l') view.value = 'list'
  else if (key === 'y') view.value = 'year'
}

onMounted(() => {
  window.addEventListener('keydown', onCalendarKeys)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onCalendarKeys)
})

/** Dashboard strip (AFC-588): client-side range totals, no new backend. */
const rows = computed<CalendarViewItem[]>(() =>
  (data.value?.data ?? []).map((row) => ({
    id: String(row.id ?? ''),
    item_type: String(row.item_type ?? ''),
    title: String(row.title ?? 'Untitled'),
    date: String(row.date ?? ''),
    starts_at: typeof row.starts_at === 'string' ? row.starts_at : null,
    branch: typeof row.branch === 'string' ? row.branch : null,
    branch_name: typeof row.branch_name === 'string' ? row.branch_name : null,
    href: typeof row.href === 'string' ? row.href : null,
  })),
)

function typeIcon(type: string): string {
  return CALENDAR_TYPE_META[type as CalendarItemType]?.icon ?? 'i-lucide-circle'
}

const stripItems = computed(() => {
  const all = shownRows.value
  const count = (type: string) =>
    all.filter((row: CalendarViewItem) => row.item_type === type).length
  const base = `?view=${view.value}&date=${focused.value}`
  return [
    {
      label: 'Entries',
      value: all.length,
      to: `/calendar${base}`,
      hint: 'Open filtered view',
    },
    {
      label: 'Services',
      value: count('service'),
      to: `/calendar${base}&item_type=service`,
      hint: 'Open filtered view',
    },
    {
      label: 'Events',
      value: count('event'),
      to: `/calendar${base}&item_type=event`,
      hint: 'Open filtered view',
    },
    {
      label: 'Celebrations',
      value: count('celebration'),
      to: `/calendar${base}&item_type=celebration`,
      hint: 'Open filtered view',
    },
    {
      label: 'Reminders',
      value: count('reminder'),
      to: `/calendar${base}&item_type=reminder`,
      hint: 'Open filtered view',
    },
  ]
})

/* ---- Lightweight calendar reminders (recurring placeholders) ---- */
interface ReminderException {
  id: string
  occurrence_date: string
  action: 'moved' | 'cancelled'
  moved_to: string | null
  moved_time: string | null
  note: string | null
}
interface ReminderRow {
  id: string
  title: string
  notes: string | null
  category: string
  branch: string | null
  zone: string | null
  area: string | null
  start_date: string
  end_date: string | null
  recurrence: string
  interval_count: number | null
  weekday: number | null
  day_of_month: number | null
  nth: number | null
  month: number | null
  start_time: string | null
  location: string | null
  is_active: boolean
  paused_from: string | null
  paused_until: string | null
  exceptions: ReminderException[]
}
interface ScopeRow {
  id: string
  name: string
}
const canReadReminders = computed(() =>
  permissions.can(COLLECTIONS.calendarReminders, 'read'),
)
const canCreateReminders = computed(() =>
  permissions.can(COLLECTIONS.calendarReminders, 'create'),
)
const canUpdateReminders = computed(() =>
  permissions.can(COLLECTIONS.calendarReminders, 'update'),
)
const canDeleteReminders = computed(() =>
  permissions.can(COLLECTIONS.calendarReminders, 'delete'),
)
const { data: remindersData, refresh: refreshReminders } = await useAsyncData(
  'calendar-reminders',
  () =>
    canReadReminders.value
      ? api.get<{ data: ReminderRow[] }>('/api/calendar/reminders')
      : Promise.resolve({ data: [] as ReminderRow[] }),
)
const reminderRows = computed<ReminderRow[]>(() => remindersData.value?.data ?? [])
const { data: reminderScopeData } = await useAsyncData(
  'calendar-reminder-scopes',
  async () => {
    const safe = async (path: string): Promise<ScopeRow[]> => {
      try {
        const res = await api.get<ScopeRow[] | { data: ScopeRow[] }>(path)
        return Array.isArray(res) ? res : (res.data ?? [])
      } catch {
        return []
      }
    }
    const [areas, zones, branches] = await Promise.all([
      safe('/api/areas'),
      safe('/api/zones'),
      safe('/api/branches'),
    ])
    return { areas, zones, branches }
  },
)
const reminderScopes = computed<{
  areas: ScopeRow[]
  zones: ScopeRow[]
  branches: ScopeRow[]
}>(() => reminderScopeData.value ?? { areas: [], zones: [], branches: [] })
function categoryLabel(category: string): string {
  return (
    CALENDAR_REMINDER_CATEGORY_LABELS[
      category as keyof typeof CALENDAR_REMINDER_CATEGORY_LABELS
    ] ?? category
  )
}
function scopeName(row: ReminderRow): string {
  if (row.branch) {
    return (
      reminderScopes.value.branches.find((b: ScopeRow) => b.id === row.branch)?.name ??
      'Branch'
    )
  }
  if (row.zone) {
    return (
      reminderScopes.value.zones.find((z: ScopeRow) => z.id === row.zone)?.name ?? 'Zone'
    )
  }
  if (row.area) {
    return (
      reminderScopes.value.areas.find((a: ScopeRow) => a.id === row.area)?.name ?? 'Area'
    )
  }
  return 'All branches'
}
function recurrenceSummary(row: ReminderRow): string {
  const interval = Number(row.interval_count ?? 1)
  const every = interval > 1 ? `every ${interval} ` : ''
  if (row.recurrence === 'none') return 'One-off'
  if (row.recurrence === 'daily') return `${every}daily`.trim()
  if (row.recurrence === 'weekly') {
    return `${every}weekly on ${
      CALENDAR_REMINDER_WEEKDAY_LABELS[row.weekday ?? 0] ?? 'day'
    }`
  }
  if (row.recurrence === 'monthly_day') {
    return `${every}monthly on day ${row.day_of_month ?? '—'}`
  }
  if (row.recurrence === 'monthly_nth_weekday') {
    const nth = CALENDAR_REMINDER_NTH_OPTIONS.find(
      (option) => option.value === Number(row.nth),
    )?.label
    return `${every}monthly on ${nth ?? 'nth'} ${
      CALENDAR_REMINDER_WEEKDAY_LABELS[row.weekday ?? 0] ?? 'weekday'
    }`
  }
  if (row.recurrence === 'yearly') {
    return `${every}yearly on ${row.month ?? '—'}/${row.day_of_month ?? '—'}`
  }
  if (row.recurrence === 'teachers_conference') {
    return `Teacher’s Conference schedule${row.start_time ? ` · ${row.start_time}` : ''}${
      row.location ? ` · ${row.location}` : ''
    }`
  }
  return row.recurrence
}
const categoryOptions = CALENDAR_REMINDER_CATEGORIES.map((value) => ({
  label: CALENDAR_REMINDER_CATEGORY_LABELS[value],
  value,
}))
const recurrenceOptions = CALENDAR_REMINDER_RECURRENCES.map((value) => ({
  label: CALENDAR_REMINDER_RECURRENCE_LABELS[value],
  value,
}))
const weekdayOptions = CALENDAR_REMINDER_WEEKDAY_LABELS.map((label, value) => ({
  label,
  value: String(value),
}))
const nthOptions = CALENDAR_REMINDER_NTH_OPTIONS.map((option) => ({
  label: option.label,
  value: String(option.value),
}))
const monthOptions = Array.from({ length: 12 }, (_, index) => ({
  label: new Date(Date.UTC(2026, index, 1)).toLocaleDateString('en-NG', {
    month: 'long',
    timeZone: 'UTC',
  }),
  value: String(index + 1),
}))
const scopeTypeOptions = [
  { label: 'All branches', value: 'all' },
  { label: 'Branch', value: 'branch' },
  { label: 'Zone', value: 'zone' },
  { label: 'Area', value: 'area' },
]
const showReminderModal = ref(false)
const editingReminderId = ref('')
const reminderSaving = ref(false)
const reminderError = ref('')
const reminderNotice = ref('')
const reminderForm = ref({
  title: '',
  notes: '',
  category: 'bible_study',
  scope_type: 'all',
  scope_id: '',
  start_date: todayISO(),
  end_date: '',
  recurrence: 'weekly',
  interval_count: 1,
  weekday: '3',
  day_of_month: '1',
  nth: '-1',
  month: '1',
  start_time: '',
  location: '',
  is_active: true,
  paused_from: '',
  paused_until: '',
})
const scopeTargetItems = computed<Array<{ label: string; value: string }>>(() => {
  const kind = reminderForm.value.scope_type
  const list =
    kind === 'branch'
      ? reminderScopes.value.branches
      : kind === 'zone'
        ? reminderScopes.value.zones
        : kind === 'area'
          ? reminderScopes.value.areas
          : []
  return list.map((row: ScopeRow) => ({ label: row.name, value: row.id }))
})
watch(
  () => reminderForm.value.scope_type,
  () => {
    reminderForm.value.scope_id = ''
  },
)
const editingReminder = computed<ReminderRow | null>(
  () =>
    reminderRows.value.find((row: ReminderRow) => row.id === editingReminderId.value) ??
    null,
)
const exceptionForm = ref({
  occurrence_date: '',
  action: 'moved',
  moved_to: '',
  moved_time: '',
  note: '',
})
const exceptionSaving = ref(false)
const exceptionError = ref('')
function openNewReminder(): void {
  editingReminderId.value = ''
  reminderForm.value = {
    title: '',
    notes: '',
    category: 'bible_study',
    scope_type: 'all',
    scope_id: '',
    start_date: todayISO(),
    end_date: '',
    recurrence: 'weekly',
    interval_count: 1,
    weekday: '3',
    day_of_month: '1',
    nth: '-1',
    month: '1',
    start_time: '',
    location: '',
    is_active: true,
    paused_from: '',
    paused_until: '',
  }
  reminderError.value = ''
  exceptionError.value = ''
  showReminderModal.value = true
}
function openEditReminder(row: ReminderRow): void {
  editingReminderId.value = row.id
  reminderForm.value = {
    title: row.title,
    notes: row.notes ?? '',
    category: row.category,
    scope_type: row.branch ? 'branch' : row.zone ? 'zone' : row.area ? 'area' : 'all',
    scope_id: row.branch ?? row.zone ?? row.area ?? '',
    start_date: row.start_date,
    end_date: row.end_date ?? '',
    recurrence: row.recurrence,
    interval_count: row.interval_count ?? 1,
    weekday: String(row.weekday ?? 0),
    day_of_month: String(row.day_of_month ?? 1),
    nth: String(row.nth ?? -1),
    month: String(row.month ?? 1),
    start_time: row.start_time ?? '',
    location: row.location ?? '',
    is_active: row.is_active,
    paused_from: row.paused_from ?? '',
    paused_until: row.paused_until ?? '',
  }
  reminderError.value = ''
  exceptionError.value = ''
  exceptionForm.value = {
    occurrence_date: '',
    action: 'moved',
    moved_to: '',
    moved_time: '',
    note: '',
  }
  showReminderModal.value = true
}
function reminderPayload(): Record<string, unknown> {
  const form = reminderForm.value
  const scope = form.scope_type
  return {
    title: form.title.trim(),
    notes: form.notes.trim() || null,
    category: form.category,
    branch: scope === 'branch' ? form.scope_id || null : null,
    zone: scope === 'zone' ? form.scope_id || null : null,
    area: scope === 'area' ? form.scope_id || null : null,
    start_date: form.start_date,
    end_date: form.end_date || null,
    recurrence: form.recurrence,
    interval_count: Number(form.interval_count) || 1,
    weekday:
      form.recurrence === 'weekly' || form.recurrence === 'monthly_nth_weekday'
        ? Number(form.weekday)
        : null,
    day_of_month:
      form.recurrence === 'monthly_day' || form.recurrence === 'yearly'
        ? Number(form.day_of_month)
        : null,
    nth: form.recurrence === 'monthly_nth_weekday' ? Number(form.nth) : null,
    month: form.recurrence === 'yearly' ? Number(form.month) : null,
    start_time: form.start_time.trim() || null,
    location: form.location.trim() || null,
    is_active: form.is_active,
    paused_from: form.paused_from || null,
    paused_until: form.paused_until || null,
  }
}
async function saveReminder(): Promise<void> {
  reminderSaving.value = true
  reminderError.value = ''
  reminderNotice.value = ''
  try {
    if (editingReminderId.value) {
      await api.patch(
        `/api/calendar/reminders/${editingReminderId.value}`,
        reminderPayload(),
      )
      reminderNotice.value = 'Reminder updated.'
    } else {
      await api.post('/api/calendar/reminders', reminderPayload())
      reminderNotice.value = 'Reminder created.'
    }
    showReminderModal.value = false
    await Promise.all([refreshReminders(), refreshFeed()])
  } catch (cause) {
    reminderError.value =
      (cause as { message?: string }).message ?? 'Could not save the reminder'
  } finally {
    reminderSaving.value = false
  }
}
async function toggleReminderActive(row: ReminderRow): Promise<void> {
  reminderError.value = ''
  try {
    await api.patch(`/api/calendar/reminders/${row.id}`, { is_active: !row.is_active })
    await Promise.all([refreshReminders(), refreshFeed()])
  } catch (cause) {
    reminderError.value =
      (cause as { message?: string }).message ?? 'Could not update the reminder'
  }
}
async function deleteReminder(row: ReminderRow): Promise<void> {
  const ok = await confirmAction({
    title: 'Delete reminder?',
    message: `Delete "${row.title}" and all of its exceptions? This cannot be undone.`,
    confirmLabel: 'Delete reminder',
  })
  if (!ok) return
  reminderError.value = ''
  try {
    await api.remove(`/api/calendar/reminders/${row.id}`)
    reminderNotice.value = `Removed ${row.title}.`
    showReminderModal.value = false
    await Promise.all([refreshReminders(), refreshFeed()])
  } catch (cause) {
    reminderError.value =
      (cause as { message?: string }).message ?? 'Could not delete the reminder'
  }
}
async function addException(): Promise<void> {
  if (!editingReminderId.value) return
  exceptionSaving.value = true
  exceptionError.value = ''
  try {
    await api.post(`/api/calendar/reminders/${editingReminderId.value}/exceptions`, {
      occurrence_date: exceptionForm.value.occurrence_date,
      action: exceptionForm.value.action,
      moved_to:
        exceptionForm.value.action === 'moved'
          ? exceptionForm.value.moved_to || null
          : null,
      moved_time:
        exceptionForm.value.action === 'moved'
          ? exceptionForm.value.moved_time || null
          : null,
      note: exceptionForm.value.note.trim() || null,
    })
    exceptionForm.value = {
      occurrence_date: '',
      action: 'moved',
      moved_to: '',
      moved_time: '',
      note: '',
    }
    await Promise.all([refreshReminders(), refreshFeed()])
  } catch (cause) {
    exceptionError.value =
      (cause as { message?: string }).message ?? 'Could not save the exception'
  } finally {
    exceptionSaving.value = false
  }
}
async function removeException(exception: ReminderException): Promise<void> {
  if (!editingReminderId.value) return
  const ok = await confirmAction({
    title: 'Remove exception?',
    message: `Remove the exception for ${exception.occurrence_date}?`,
    confirmLabel: 'Remove exception',
  })
  if (!ok) return
  exceptionError.value = ''
  try {
    await api.remove(
      `/api/calendar/reminders/${editingReminderId.value}/exceptions/${exception.id}`,
    )
    await Promise.all([refreshReminders(), refreshFeed()])
  } catch (cause) {
    exceptionError.value =
      (cause as { message?: string }).message ?? 'Could not remove the exception'
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Calendar"
      description="Services, events, programmes and celebrations in your scope. Select an entry for its detail."
    >
      <template #actions>
        <UButton
          v-if="permissions.can(COLLECTIONS.events, 'create')"
          to="/events"
          icon="i-lucide-plus"
          label="New programme"
          size="sm"
          color="neutral"
          variant="outline"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="office" active="/calendar" />

    <DashboardStrip :items="stripItems" />

    <div class="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Entry type legend">
      <button
        v-for="(meta, type) in CALENDAR_TYPE_META"
        :key="type"
        type="button"
        class="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
        :class="
          !hiddenTypes.includes(type)
            ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
            : 'border-gray-200 opacity-60 dark:border-gray-800'
        "
        :aria-pressed="!hiddenTypes.includes(type)"
        @click="toggleHidden(type)"
      >
        <UIcon :name="meta.icon" class="size-3.5" aria-hidden="true" />
        {{ meta.label }}
        <span class="text-gray-500 dark:text-gray-400">{{
          legendCounts[type] ?? 0
        }}</span>
      </button>
      <button
        v-if="hiddenTypes.length > 0"
        type="button"
        class="rounded-full border border-gray-300 px-2.5 py-1 text-xs font-medium text-primary-700 dark:border-gray-700 dark:text-afc-300"
        @click="clearHiddenTypes"
      >
        Show all types
      </button>
      <span class="ml-auto hidden text-[11px] text-gray-400 sm:inline">
        T today · ←/→ move · M/W/D/L/Y views
      </span>
    </div>

    <UCard>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-1" role="group" aria-label="Calendar scope">
          <UButton
            label="Staff"
            size="sm"
            :color="scope === 'staff' ? 'primary' : 'neutral'"
            :variant="scope === 'staff' ? 'solid' : 'ghost'"
            @click="scope = 'staff'"
          />
          <UButton
            label="Public"
            size="sm"
            :color="scope === 'public' ? 'primary' : 'neutral'"
            :variant="scope === 'public' ? 'solid' : 'ghost'"
            @click="scope = 'public'"
          />
        </div>
      </div>

      <p v-if="scope === 'public'" class="mt-3 text-sm text-gray-500 dark:text-gray-400">
        Preview of the public feed: published public items only, as a visitor without
        login sees them.
        <NuxtLink
          to="/calendar/public"
          class="text-primary-600 hover:underline dark:text-primary-400"
        >
          Open the public calendar
        </NuxtLink>
      </p>

      <CalendarViews
        v-model:view="view"
        v-model:focused="focused"
        :items="shownRows"
        :pending="pending"
        class="mt-4"
      >
        <template #row="{ item }">
          <NuxtLink
            v-if="item.href"
            :to="String(item.href)"
            :class="[
              'flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:underline',
              calendarPillClass(item.item_type),
            ]"
          >
            <UIcon
              :name="typeIcon(item.item_type)"
              class="size-3 shrink-0"
              aria-hidden="true"
            />
            <span class="truncate">{{ item.title }}</span>
          </NuxtLink>
          <span
            v-else
            :class="[
              'flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium',
              calendarPillClass(item.item_type),
            ]"
          >
            <UIcon
              :name="typeIcon(item.item_type)"
              class="size-3 shrink-0"
              aria-hidden="true"
            />
            <span class="truncate">{{ item.title }}</span>
          </span>
        </template>
      </CalendarViews>
    </UCard>

    <UCard v-if="canReadReminders || reminderRows.length > 0" class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Calendar reminders</h2>
            <p class="text-xs text-gray-500">
              Recurring placeholders for Bible Study, prayer meetings, conferences and
              special days — no event registration or check-in needed. Occurrences can be
              paused, moved or cancelled individually.
            </p>
          </div>
          <UButton
            v-if="canCreateReminders"
            icon="i-lucide-plus"
            label="Add reminder"
            size="sm"
            @click="openNewReminder"
          />
        </div>
      </template>
      <p
        v-if="reminderNotice"
        class="mb-3 rounded-lg border border-green-200 bg-green-50 p-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200"
      >
        {{ reminderNotice }}
      </p>
      <p
        v-if="reminderError"
        class="mb-3 rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
      >
        {{ reminderError }}
      </p>
      <p v-if="reminderRows.length === 0" class="text-sm text-gray-500">
        No reminders yet.
      </p>
      <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
        <li
          v-for="row in reminderRows"
          :key="row.id"
          class="flex flex-wrap items-start justify-between gap-2 py-2.5 text-sm"
        >
          <div class="min-w-0">
            <p class="font-medium">
              {{ row.title }}
              <UBadge v-if="!row.is_active" color="neutral" variant="subtle" size="xs">
                Inactive
              </UBadge>
              <UBadge
                v-if="row.paused_from || row.paused_until"
                color="warning"
                variant="subtle"
                size="xs"
              >
                Paused
              </UBadge>
            </p>
            <p class="text-xs text-gray-500">
              {{ categoryLabel(row.category) }}
              · {{ recurrenceSummary(row) }} · {{ scopeName(row) }} · from
              {{ row.start_date }}
              <span v-if="row.end_date"> to {{ row.end_date }}</span>
            </p>
            <p v-if="row.notes" class="text-xs text-gray-500">{{ row.notes }}</p>
          </div>
          <div class="flex shrink-0 flex-wrap gap-1">
            <UButton
              v-if="canUpdateReminders"
              size="xs"
              color="neutral"
              variant="outline"
              label="Edit"
              @click="openEditReminder(row)"
            />
            <UButton
              v-if="canUpdateReminders"
              size="xs"
              color="neutral"
              variant="ghost"
              :label="row.is_active ? 'Pause' : 'Resume'"
              @click="toggleReminderActive(row)"
            />
            <UButton
              v-if="canDeleteReminders"
              size="xs"
              color="error"
              variant="ghost"
              label="Delete"
              @click="deleteReminder(row)"
            />
          </div>
        </li>
      </ul>
    </UCard>

    <UModal
      v-model:open="showReminderModal"
      :title="editingReminderId ? 'Edit calendar reminder' : 'Add calendar reminder'"
      :dismissible="false"
    >
      <template #body>
        <UAlert
          v-if="reminderError"
          class="mb-3"
          color="error"
          variant="subtle"
          title="Could not save the reminder"
          :description="reminderError"
        />
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Title" class="sm:col-span-2">
            <UInput
              v-model="reminderForm.title"
              class="w-full"
              placeholder="e.g. Wednesday Bible Study"
            />
          </UFormField>
          <UFormField label="Category">
            <USelect
              v-model="reminderForm.category"
              :items="categoryOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Recurrence">
            <USelect
              v-model="reminderForm.recurrence"
              :items="recurrenceOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Scope">
            <USelect
              v-model="reminderForm.scope_type"
              :items="scopeTypeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField v-if="reminderForm.scope_type !== 'all'" label="Scope target">
            <USelect
              v-model="reminderForm.scope_id"
              :items="scopeTargetItems"
              placeholder="Choose…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Start date">
            <UInput v-model="reminderForm.start_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="End date (optional)">
            <UInput v-model="reminderForm.end_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Interval (every N)">
            <UInput
              v-model.number="reminderForm.interval_count"
              type="number"
              min="1"
              max="52"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="
              reminderForm.recurrence === 'weekly' ||
              reminderForm.recurrence === 'monthly_nth_weekday'
            "
            label="Weekday"
          >
            <USelect
              v-model="reminderForm.weekday"
              :items="weekdayOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="reminderForm.recurrence === 'monthly_nth_weekday'"
            label="Nth weekday"
          >
            <USelect v-model="reminderForm.nth" :items="nthOptions" class="w-full" />
          </UFormField>
          <UFormField
            v-if="
              reminderForm.recurrence === 'monthly_day' ||
              reminderForm.recurrence === 'yearly'
            "
            label="Day of month"
          >
            <UInput
              v-model="reminderForm.day_of_month"
              type="number"
              min="1"
              max="31"
              class="w-full"
            />
          </UFormField>
          <UFormField v-if="reminderForm.recurrence === 'yearly'" label="Month">
            <USelect v-model="reminderForm.month" :items="monthOptions" class="w-full" />
          </UFormField>
          <UFormField label="Start time (optional)">
            <UInput
              v-model="reminderForm.start_time"
              type="time"
              class="w-full"
              aria-label="Reminder start time"
            />
          </UFormField>
          <UFormField label="Combined location (optional)">
            <UInput
              v-model="reminderForm.location"
              placeholder="e.g. Oke Aro Branch"
              class="w-full"
            />
          </UFormField>
          <p
            v-if="reminderForm.recurrence === 'teachers_conference'"
            class="text-xs text-gray-500 sm:col-span-2"
          >
            Teacher’s Conference schedule: every Saturday 11:00 AM; last Saturday moves to
            Friday 6:00 PM; first Saturday of Jan/Apr/Jul/Oct is Combined at the location
            above; first Saturday of Feb/Jun/Aug/Dec is Zonal.
          </p>
          <UFormField label="Paused from (optional)">
            <UInput v-model="reminderForm.paused_from" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Paused until (optional)">
            <UInput v-model="reminderForm.paused_until" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2">
            <UTextarea v-model="reminderForm.notes" :rows="2" class="w-full" />
          </UFormField>
        </div>
        <div
          v-if="editingReminder"
          class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <h3 class="text-sm font-semibold">Occurrence changes</h3>
          <p class="text-xs text-gray-500">
            Move or cancel one occurrence without changing the series. Use the original
            occurrence date (for example the last Saturday of the month).
          </p>
          <ul v-if="editingReminder.exceptions.length > 0" class="mt-2 space-y-1 text-xs">
            <li
              v-for="exception in editingReminder.exceptions"
              :key="exception.id"
              class="flex flex-wrap items-center gap-2 rounded bg-gray-50 px-2 py-1 dark:bg-gray-900"
            >
              <span class="font-mono">{{ exception.occurrence_date }}</span>
              <span>
                {{
                  exception.action === 'moved'
                    ? `moved to ${exception.moved_to}${exception.moved_time ? ` ${exception.moved_time}` : ''}`
                    : 'cancelled'
                }}
                <span v-if="exception.note"> · {{ exception.note }}</span>
              </span>
              <UButton
                v-if="canUpdateReminders"
                size="xs"
                color="neutral"
                variant="ghost"
                label="Remove"
                class="ml-auto"
                @click="removeException(exception)"
              />
            </li>
          </ul>
          <div v-if="canUpdateReminders" class="mt-3 grid gap-2 sm:grid-cols-4">
            <UFormField label="Original date">
              <UInput
                v-model="exceptionForm.occurrence_date"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Action">
              <USelect
                v-model="exceptionForm.action"
                :items="[
                  { label: 'Move to', value: 'moved' },
                  { label: 'Cancel', value: 'cancelled' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField v-if="exceptionForm.action === 'moved'" label="New date">
              <UInput v-model="exceptionForm.moved_to" type="date" class="w-full" />
            </UFormField>
            <UFormField
              v-if="exceptionForm.action === 'moved'"
              label="New time (optional)"
            >
              <UInput v-model="exceptionForm.moved_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Note (optional)">
              <UInput v-model="exceptionForm.note" class="w-full" />
            </UFormField>
            <div class="sm:col-span-4">
              <p v-if="exceptionError" class="mb-2 text-xs text-red-600">
                {{ exceptionError }}
              </p>
              <UButton
                size="xs"
                icon="i-lucide-calendar-cog"
                label="Save occurrence change"
                :loading="exceptionSaving"
                :disabled="!exceptionForm.occurrence_date"
                @click="addException"
              />
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showReminderModal = false"
          />
          <UButton
            icon="i-lucide-save"
            :label="editingReminderId ? 'Save reminder' : 'Create reminder'"
            :loading="reminderSaving"
            :disabled="!reminderForm.title.trim()"
            @click="saveReminder"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
