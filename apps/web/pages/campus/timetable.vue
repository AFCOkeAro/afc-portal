<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import { COLLECTIONS, YOUTH_SUBJECTS } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()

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
  day_of_week?: string | null
  start_time?: string | null
  end_time?: string | null
  location?: string | null
  status: string
}

const programmes = await useAsyncData('campus-programmes', () =>
  api.get<{ data: Programme[] }>('/api/campus/programmes', { query: { limit: 100 } }),
)

const programmeId = ref('')
const day = ref('all')
const showForm = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)
const clashWarning = ref<string | null>(null)

const form = reactive({
  subject: '__none__',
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
  ...['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(
    (value) => ({ label: value.charAt(0).toUpperCase() + value.slice(1), value }),
  ),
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

/** Table columns (board Dec 2026): toggleable + exported (loaded set). */
const slotColumns: TableColumnDef<Slot>[] = [
  { key: 'subject', label: 'Subject', value: (r) => r.subject ?? '' },
  { key: 'day', label: 'Day', value: (r) => r.day_of_week ?? '' },
  {
    key: 'time',
    label: 'Time',
    value: (r) => `${String(r.start_time ?? '')} – ${String(r.end_time ?? '')}`,
  },
  { key: 'location', label: 'Location', value: (r) => r.location ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
  {
    key: 'facilitator',
    label: 'Facilitator',
    defaultVisible: false,
    value: (r) => r.facilitator ?? '',
  },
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
      day_of_week: form.day_of_week,
      start_time: form.start_time || null,
      end_time: form.end_time || null,
      location: form.location || null,
    })
    if (response.meta.clash_count > 0) {
      clashWarning.value = `Saved with ${response.meta.clash_count} clash${response.meta.clash_count === 1 ? '' : 'es'} flagged — same facilitator or location, overlapping times. The coordinator decides.`
    }
    form.subject = '__none__'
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
      description="Weekly slots per programme. Clashes (same facilitator or location, overlapping times) are flagged on save — the coordinator decides."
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
          <UFormField label="Day">
            <USelect v-model="form.day_of_week" :items="formDayOptions" class="w-full" />
          </UFormField>
          <UFormField label="Start (HH:MM)">
            <UInput v-model="form.start_time" placeholder="09:00" class="w-full" />
          </UFormField>
          <UFormField label="End (HH:MM)">
            <UInput v-model="form.end_time" placeholder="12:00" class="w-full" />
          </UFormField>
          <UFormField label="Location" class="sm:col-span-2">
            <UInput v-model="form.location" placeholder="Oke Aro hall" class="w-full" />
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
      <div class="grid gap-3 sm:grid-cols-2">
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
        description="Add the first weekly slot — subject, day, time, location and facilitator."
      />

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
              <th v-if="slotColumnVisible('time')" class="px-3 py-2 font-medium">Time</th>
              <th v-if="slotColumnVisible('location')" class="px-3 py-2 font-medium">
                Location
              </th>
              <th v-if="slotColumnVisible('status')" class="px-3 py-2 font-medium">
                Status
              </th>
              <th v-if="slotColumnVisible('facilitator')" class="px-3 py-2 font-medium">
                Facilitator
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="slot in slots"
              :key="slot.id"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td v-if="slotColumnVisible('subject')" class="px-3 py-3">
                {{ slot.subject }}
              </td>
              <td v-if="slotColumnVisible('day')" class="px-3 py-3 capitalize">
                {{ slot.day_of_week ?? '—' }}
              </td>
              <td v-if="slotColumnVisible('time')" class="px-3 py-3">
                {{ slot.start_time ?? '—' }} – {{ slot.end_time ?? '—' }}
              </td>
              <td v-if="slotColumnVisible('location')" class="px-3 py-3">
                {{ slot.location ?? '—' }}
              </td>
              <td v-if="slotColumnVisible('status')" class="px-3 py-3">
                {{ slot.status }}
              </td>
              <td v-if="slotColumnVisible('facilitator')" class="px-3 py-3">
                {{ slot.facilitator ?? '—' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
