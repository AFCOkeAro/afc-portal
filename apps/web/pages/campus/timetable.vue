<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import { COLLECTIONS, YOUTH_SUBJECTS } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface Programme {
  id: string
  name: string
  exam: string
  year?: number | null
}

interface Slot {
  id: string
  programme: string
  subject: string
  facilitator?: string | null
  facilitator_name?: string | null
  day_of_week?: string | null
  start_time?: string | null
  end_time?: string | null
  location?: string | null
  status: string
}

const WEEK_DAYS = [
  { value: 'monday', label: 'Monday', short: 'Mon' },
  { value: 'tuesday', label: 'Tuesday', short: 'Tue' },
  { value: 'wednesday', label: 'Wednesday', short: 'Wed' },
  { value: 'thursday', label: 'Thursday', short: 'Thu' },
  { value: 'friday', label: 'Friday', short: 'Fri' },
  { value: 'saturday', label: 'Saturday', short: 'Sat' },
  { value: 'sunday', label: 'Sunday', short: 'Sun' },
]
const DAY_LABELS: Record<string, string> = Object.fromEntries(
  WEEK_DAYS.map((day) => [day.value, day.label]),
)

const programmes = await useAsyncData('campus-programmes', () =>
  api.get<{ data: Programme[] }>('/api/campus/programmes', { query: { limit: 100 } }),
)

const programmeId = ref('')
const day = ref('all')
const viewMode = ref<'calendar' | 'table'>('calendar')
const showForm = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)
const clashWarning = ref<string | null>(null)

const form = reactive({
  subject: '__none__',
  facilitator: '',
  day_of_week: 'saturday',
  start_time: '',
  end_time: '',
  location: '',
})

const programmeOptions = computed(() => [
  { label: 'Choose a programme', value: '' },
  ...(programmes.data.value?.data ?? []).map((row) => ({
    label: `${row.name} (${row.exam === 'both' ? 'WAEC & UTME' : row.exam.toUpperCase()}${row.year ? ` ${row.year}` : ''})`,
    value: row.id,
  })),
])

const dayOptions = [
  { label: 'Any day', value: 'all' },
  ...WEEK_DAYS.map((day) => ({ label: day.label, value: day.value })),
]

const formDayOptions = dayOptions.filter((option) => option.value !== 'all')
const subjectOptions = [
  { label: 'Select subject…', value: '__none__' },
  ...YOUTH_SUBJECTS.map((subject: string) => ({ label: subject, value: subject })),
]

const query = computed(() => ({
  ...(programmeId.value ? { programme: programmeId.value } : {}),
  ...(day.value !== 'all' ? { day_of_week: day.value } : {}),
  limit: 100,
}))

const { data, pending, error, refresh } = await useAsyncData(
  'campus-timetable',
  () => api.get<{ data: Slot[] }>('/api/campus/timetable', { query: query.value }),
  { watch: [query] },
)

watch(programmeId, () => {
  clashWarning.value = null
})

const slots = computed(() => data.value?.data ?? [])

function formatTime(value?: string | null): string {
  return value ? String(value).slice(0, 5) : '—'
}

function facilitatorLabel(slot: Slot): string {
  const name = String(slot.facilitator_name ?? '').trim()
  if (name) return name
  return slot.facilitator ? 'Unnamed tutor' : 'Tutor not assigned'
}

function timeMinutes(value?: string | null): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

const slotClashIds = computed(() => {
  const clashes = new Set<string>()
  const list = slots.value
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i]!
      const b = list[j]!
      if (!a.facilitator || !b.facilitator) continue
      if (String(a.facilitator) !== String(b.facilitator)) continue
      if ((a.day_of_week ?? '') !== (b.day_of_week ?? '')) continue
      const aStart = timeMinutes(a.start_time)
      const aEnd = timeMinutes(a.end_time)
      const bStart = timeMinutes(b.start_time)
      const bEnd = timeMinutes(b.end_time)
      if (aStart === null || aEnd === null || bStart === null || bEnd === null) continue
      if (aStart < bEnd && bStart < aEnd) {
        clashes.add(a.id)
        clashes.add(b.id)
      }
    }
  }
  return clashes
})

const tutorClashes = computed(() => {
  const groups = new Map<string, Slot[]>()
  for (const slot of slots.value) {
    if (!slotClashIds.value.has(slot.id) || !slot.facilitator) continue
    const key = `${slot.facilitator}|${slot.day_of_week ?? ''}`
    const group = groups.get(key) ?? []
    group.push(slot)
    groups.set(key, group)
  }
  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      facilitator: facilitatorLabel(group[0]!),
      dayLabel: DAY_LABELS[group[0]?.day_of_week ?? ''] ?? 'Unknown day',
      slots: [...group].sort(
        (a, b) =>
          (timeMinutes(a.start_time) ?? 0) - (timeMinutes(b.start_time) ?? 0) ||
          facilitatorLabel(a).localeCompare(facilitatorLabel(b)),
      ),
    }))
    .sort(
      (a, b) =>
        a.dayLabel.localeCompare(b.dayLabel) ||
        a.facilitator.localeCompare(b.facilitator),
    )
})

function clashSlotsText(groupSlots: Slot[]): string {
  return groupSlots
    .map(
      (slot: Slot) =>
        `${formatTime(slot.start_time)}–${formatTime(slot.end_time)} (${slot.subject})`,
    )
    .join(' & ')
}

const tutorClashSummary = computed(() =>
  tutorClashes.value
    .map(
      (clash: { facilitator: string; dayLabel: string; slots: Slot[] }) =>
        `${clash.facilitator} — ${clash.dayLabel}: ${clashSlotsText(clash.slots)}`,
    )
    .join(' • '),
)

function daySlots(dayKey: string): Slot[] {
  return slots.value
    .filter((slot: Slot) => slot.day_of_week === dayKey)
    .sort(
      (a: Slot, b: Slot) =>
        (timeMinutes(a.start_time) ?? 9999) - (timeMinutes(b.start_time) ?? 9999) ||
        facilitatorLabel(a).localeCompare(facilitatorLabel(b)) ||
        a.subject.localeCompare(b.subject),
    )
}

/** Table columns (board Dec 2026): toggleable + exported (loaded set). */
const slotColumns: TableColumnDef<Slot>[] = [
  { key: 'subject', label: 'Subject', value: (r) => r.subject ?? '' },
  { key: 'day', label: 'Day', value: (r) => r.day_of_week ?? '' },
  {
    key: 'time',
    label: 'Time',
    value: (r) => `${formatTime(r.start_time)} – ${formatTime(r.end_time)}`,
  },
  { key: 'location', label: 'Location', value: (r) => r.location ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
  { key: 'facilitator', label: 'Tutor / facilitator', value: (r) => facilitatorLabel(r) },
]
const {
  visibleKeys: slotVisibleKeys,
  orderedVisibleColumns: slotVisibleColumns,
  isVisible: slotColumnVisible,
} = useColumnVisibility('campus-timetable', slotColumns)

/** Export the loaded slots with the visible columns. */
function exportSlotsCsv(): void {
  const cols: TableColumnDef<Slot>[] = slotVisibleColumns.value
  downloadCsv(
    `campus-timetable-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    slots.value.map((r: Slot) => cols.map((c) => c.value?.(r) ?? '')),
  )
}

async function saveSlot() {
  if (!programmeId.value) return
  if (!form.subject || form.subject === '__none__') {
    formError.value = 'Choose a subject from the list.'
    return
  }
  saving.value = true
  formError.value = null
  clashWarning.value = null
  try {
    const response = await api.post<{
      data: Slot
      meta: { clashes: string[]; clash_count: number }
    }>('/api/campus/timetable', {
      programme: programmeId.value,
      subject: form.subject,
      facilitator: form.facilitator || null,
      day_of_week: form.day_of_week,
      start_time: form.start_time || null,
      end_time: form.end_time || null,
      location: form.location || null,
    })
    if (response.meta.clash_count > 0) {
      clashWarning.value = `Saved with ${response.meta.clash_count} clash${response.meta.clash_count === 1 ? '' : 'es'} flagged — same tutor or location, overlapping times. The coordinator decides.`
    }
    form.subject = '__none__'
    form.facilitator = ''
    form.start_time = ''
    form.end_time = ''
    form.location = ''
    showForm.value = false
    await refresh()
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not save the slot'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Coaching timetable"
      description="Weekly calendar and table views per programme. Tutor clashes (same tutor, same day, overlapping times) and location clashes are flagged on save and on the calendar — the coordinator decides."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.coachingTimetable" action="create">
          <UButton
            label="Add slot"
            icon="i-lucide-plus"
            :disabled="!programmeId"
            @click="showForm = true"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/school-leavers" />

    <UAlert
      v-if="clashWarning"
      class="mt-4"
      color="warning"
      variant="subtle"
      title="Timetable clash flagged"
      :description="clashWarning"
    />

    <UModal v-model:open="showForm" title="Add timetable slot" :dismissible="false">
      <template #body>
        <form class="grid gap-3 sm:grid-cols-2" @submit.prevent="saveSlot">
          <UFormField label="Subject" required>
            <USelect v-model="form.subject" :items="subjectOptions" class="w-full" />
          </UFormField>
          <UFormField label="Tutor / facilitator (optional)" class="sm:col-span-2">
            <EntitySelect
              v-model="form.facilitator"
              :items="personOptions"
              server-search
              :loading="personPending"
              placeholder="Type a tutor name to search…"
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Day">
            <USelect v-model="form.day_of_week" :items="formDayOptions" class="w-full" />
          </UFormField>
          <UFormField label="Location">
            <UInput v-model="form.location" placeholder="Oke Aro hall" class="w-full" />
          </UFormField>
          <UFormField label="Start (HH:MM)">
            <UInput v-model="form.start_time" placeholder="09:00" class="w-full" />
          </UFormField>
          <UFormField label="End (HH:MM)">
            <UInput v-model="form.end_time" placeholder="12:00" class="w-full" />
          </UFormField>
          <div class="flex gap-2 sm:col-span-2">
            <UButton type="submit" label="Save slot" :loading="saving" />
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showForm = false"
            />
          </div>
          <UAlert
            v-if="formError"
            class="sm:col-span-2"
            color="error"
            variant="subtle"
            title="Could not save the slot"
            :description="formError"
          />
        </form>
      </template>
    </UModal>

    <UCard class="mt-4">
      <div class="grid gap-3 sm:grid-cols-3">
        <EntitySelect
          v-model="programmeId"
          :items="programmeOptions"
          placeholder="Select programme…"
          class="w-full"
          aria-label="Filter by programme"
        />
        <USelect
          v-model="day"
          :items="dayOptions"
          class="w-full"
          aria-label="Filter by day"
        />
        <div class="flex items-end justify-end">
          <div
            class="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-800 dark:bg-gray-900/60"
            role="group"
            aria-label="Timetable view"
          >
            <UButton
              size="xs"
              :variant="viewMode === 'calendar' ? 'soft' : 'ghost'"
              :color="viewMode === 'calendar' ? 'primary' : 'neutral'"
              icon="i-lucide-calendar-days"
              label="Calendar view"
              aria-pressed="viewMode === 'calendar'"
              @click="viewMode = 'calendar'"
            />
            <UButton
              size="xs"
              :variant="viewMode === 'table' ? 'soft' : 'ghost'"
              :color="viewMode === 'table' ? 'primary' : 'neutral'"
              icon="i-lucide-table-2"
              label="Table view"
              aria-pressed="viewMode === 'table'"
              @click="viewMode = 'table'"
            />
          </div>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <ColumnVisibilityMenu v-model="slotVisibleKeys" :columns="slotColumns" />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          aria-label="Export filtered timetable slots as CSV"
          @click="exportSlotsCsv"
        />
      </div>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load the timetable"
        :description="error.message"
      />

      <p v-else-if="!programmeId" class="mt-6 text-sm text-gray-500">
        Choose a programme to see its weekly slots.
      </p>

      <div v-else-if="pending" class="mt-8 flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <EmptyState
        v-else-if="slots.length === 0"
        title="No slots for this programme yet"
        description="Add the first weekly slot — subject, day, time, location and tutor."
      />

      <template v-else>
        <UAlert
          v-if="tutorClashes.length > 0"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Tutor day/time clash detected"
          :description="tutorClashSummary"
        />

        <div v-if="viewMode === 'calendar'" class="mt-4 overflow-x-auto pb-2">
          <div class="grid min-w-[1120px] grid-cols-7 gap-2">
            <section
              v-for="weekDay in WEEK_DAYS"
              :key="weekDay.value"
              class="flex min-h-56 flex-col rounded-xl border border-gray-200 bg-gray-50/70 p-2 dark:border-gray-800 dark:bg-gray-900/50"
            >
              <div class="mb-2 flex items-center justify-between gap-1 px-1">
                <h3 class="text-sm font-semibold">{{ weekDay.label }}</h3>
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ daySlots(weekDay.value).length }}
                </UBadge>
              </div>
              <p
                v-if="daySlots(weekDay.value).length === 0"
                class="px-1 py-3 text-xs text-gray-400"
              >
                No classes
              </p>
              <div v-else class="space-y-2">
                <article
                  v-for="slot in daySlots(weekDay.value)"
                  :key="slot.id"
                  class="rounded-lg border p-2 shadow-sm"
                  :class="
                    slotClashIds.has(slot.id)
                      ? 'border-red-400 bg-red-50/80 dark:border-red-700 dark:bg-red-950/30'
                      : 'border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900'
                  "
                >
                  <div class="flex items-start justify-between gap-1">
                    <span
                      class="text-[11px] font-semibold tabular-nums text-gray-600 dark:text-gray-300"
                    >
                      {{ formatTime(slot.start_time) }}–{{ formatTime(slot.end_time) }}
                    </span>
                    <UBadge
                      v-if="slotClashIds.has(slot.id)"
                      color="error"
                      variant="solid"
                      size="xs"
                      title="This tutor has another class at the same day and overlapping time"
                    >
                      Tutor clash
                    </UBadge>
                  </div>
                  <p class="mt-1 text-sm font-semibold leading-snug">
                    {{ slot.subject }}
                  </p>
                  <p
                    class="mt-1 flex items-start gap-1 text-[11px] text-gray-600 dark:text-gray-300"
                  >
                    <UIcon name="i-lucide-user-round" class="mt-0.5 size-3.5 shrink-0" />
                    <span>{{ facilitatorLabel(slot) }}</span>
                  </p>
                  <p
                    v-if="slot.location"
                    class="mt-0.5 flex items-start gap-1 text-[11px] text-gray-500 dark:text-gray-400"
                  >
                    <UIcon name="i-lucide-map-pin" class="mt-0.5 size-3.5 shrink-0" />
                    <span>{{ slot.location }}</span>
                  </p>
                </article>
              </div>
            </section>
          </div>
        </div>

        <div v-else class="mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th v-if="slotColumnVisible('subject')" class="px-3 py-2 font-medium">
                  Subject
                </th>
                <th v-if="slotColumnVisible('day')" class="px-3 py-2 font-medium">Day</th>
                <th v-if="slotColumnVisible('time')" class="px-3 py-2 font-medium">
                  Time
                </th>
                <th v-if="slotColumnVisible('location')" class="px-3 py-2 font-medium">
                  Location
                </th>
                <th v-if="slotColumnVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
                <th v-if="slotColumnVisible('facilitator')" class="px-3 py-2 font-medium">
                  Tutor / facilitator
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="slot in slots"
                :key="slot.id"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
                :class="
                  slotClashIds.has(slot.id) ? 'bg-red-50/70 dark:bg-red-950/20' : ''
                "
              >
                <td v-if="slotColumnVisible('subject')" class="px-3 py-3">
                  {{ slot.subject }}
                  <UBadge
                    v-if="slotClashIds.has(slot.id)"
                    class="ml-1"
                    color="error"
                    variant="subtle"
                    size="xs"
                  >
                    Tutor clash
                  </UBadge>
                </td>
                <td v-if="slotColumnVisible('day')" class="px-3 py-3 capitalize">
                  {{ slot.day_of_week ?? '—' }}
                </td>
                <td v-if="slotColumnVisible('time')" class="px-3 py-3 tabular-nums">
                  {{ formatTime(slot.start_time) }} – {{ formatTime(slot.end_time) }}
                </td>
                <td v-if="slotColumnVisible('location')" class="px-3 py-3">
                  {{ slot.location ?? '—' }}
                </td>
                <td v-if="slotColumnVisible('status')" class="px-3 py-3">
                  {{ slot.status }}
                </td>
                <td v-if="slotColumnVisible('facilitator')" class="px-3 py-3">
                  {{ facilitatorLabel(slot) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </UCard>
  </div>
</template>
