<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import { COLLECTIONS } from '@afc/shared'
import type { Paginated } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface ProgressRow {
  id: string
  campus_student?: string | null
  person?: string | null
  programme: string
  assessment?: string | null
  score?: number | null
  max_score?: number | null
  progress_date?: string | null
  remarks?: string | null
}

const programme = ref('')
const student = ref('')
const saving = ref(false)
const formError = ref<string | null>(null)

const form = reactive({
  assessment: '',
  score: '',
  max_score: '',
  progress_date: new Date().toISOString().slice(0, 10),
  remarks: '',
})

const query = computed(() => ({
  ...(programme.value ? { programme: programme.value } : {}),
  ...(student.value ? { campus_student: student.value } : {}),
  limit: 100,
}))

const { data, pending, error, refresh } = await useAsyncData(
  'campus-progress',
  () =>
    api.get<{ data: ProgressRow[]; meta: { total: number } }>('/api/campus/progress', {
      query: query.value,
    }),
  { watch: [query] },
)

const rows = computed(() => data.value?.data ?? [])

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
const progressColumns: TableColumnDef<ProgressRow>[] = [
  { key: 'date', label: 'Date', value: (r) => r.progress_date ?? '' },
  { key: 'assessment', label: 'Assessment', value: (r) => r.assessment ?? '' },
  {
    key: 'score',
    label: 'Score',
    value: (r) =>
      r.max_score != null ? `${r.score ?? ''} / ${r.max_score}` : String(r.score ?? ''),
  },
  { key: 'remarks', label: 'Remarks', value: (r) => r.remarks ?? '' },
  {
    key: 'programme',
    label: 'Programme',
    defaultVisible: false,
    value: (r) => r.programme ?? '',
  },
]
const {
  visibleKeys: progressVisibleKeys,
  orderedVisibleColumns: progressVisibleColumns,
  isVisible: progressColumnVisible,
} = useColumnVisibility('campus-progress', progressColumns)

const exportingProgress = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportProgressCsv(): Promise<void> {
  exportingProgress.value = true
  try {
    const all = await fetchAllPages<ProgressRow>(
      (page) =>
        api.get<{ data: ProgressRow[]; meta: { total: number } }>(
          '/api/campus/progress',
          { query: { ...query.value, page, limit: 200 } },
        ) as unknown as Promise<Paginated<ProgressRow>>,
    )
    const cols: TableColumnDef<ProgressRow>[] = progressVisibleColumns.value
    downloadCsv(
      `campus-progress-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingProgress.value = false
  }
}

// Preloaded caller-scoped option lists for the searchable pickers below.
// No new endpoints: same list routes the timetable/students pages use.
const programmesQuery = await useAsyncData('campus-progress-programmes', () =>
  api.get<{
    data: Array<{ id: string; name: string; exam: string; year?: number | null }>
  }>('/api/campus/programmes', { query: { limit: 100 } }),
)
const studentsQuery = await useAsyncData('campus-progress-students', () =>
  api.get<{
    data: Array<{ id: string; course?: string | null; level?: string | null }>
    meta: { total: number }
  }>('/api/campus/students', { query: { limit: 100 } }),
)

const programmeOptions = computed(() => [
  { label: 'All programmes', value: '' },
  ...(programmesQuery.data.value?.data ?? []).map((row) => ({
    label: `${row.name} (${row.exam === 'both' ? 'WAEC & UTME' : row.exam.toUpperCase()}${row.year ? ` ${row.year}` : ''})`,
    value: row.id,
  })),
])
const studentOptions = computed(() => [
  { label: 'All students', value: '' },
  ...(studentsQuery.data.value?.data ?? []).map((row) => ({
    label: `${row.course ?? 'Student record'} · ${(row.level ?? '').replace(/_/g, ' ')} · ${row.id.slice(0, 8)}`,
    value: row.id,
  })),
])

const csvHref = computed(() => {
  const params = new URLSearchParams()
  if (programme.value) params.set('programme', programme.value)
  if (student.value) params.set('campus_student', student.value)
  const suffix = params.toString()
  return `/api/campus/progress/report.csv${suffix ? `?${suffix}` : ''}`
})

async function saveProgress() {
  saving.value = true
  formError.value = null
  try {
    await api.post('/api/campus/progress', {
      campus_student: student.value || null,
      programme: programme.value || null,
      assessment: form.assessment || null,
      score: form.score === '' ? null : Number(form.score),
      max_score: form.max_score === '' ? null : Number(form.max_score),
      progress_date: form.progress_date || null,
      remarks: form.remarks || null,
    })
    form.assessment = ''
    form.score = ''
    form.max_score = ''
    form.remarks = ''
    await refresh()
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not record progress'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Progress & reports"
      description="Assessments per student. The coordinator export streams the same scoped query as this list (US-C2)."
    >
      <template #actions>
        <UButton
          :to="csvHref"
          external
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
        />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/school-leavers" />

    <UCard class="mt-4">
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField label="Programme">
          <EntitySelect
            v-model="programme"
            :items="programmeOptions"
            placeholder="Select programme…"
            :loading="programmesQuery.pending"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Campus student (optional)">
          <EntitySelect
            v-model="student"
            :items="studentOptions"
            placeholder="Select student…"
            :loading="studentsQuery.pending"
            class="w-full"
          />
        </UFormField>
      </div>
    </UCard>

    <PermissionGate :collection="COLLECTIONS.coachingProgress" action="create">
      <UCard class="mt-4">
        <form
          class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          @submit.prevent="saveProgress"
        >
          <UFormField label="Assessment">
            <UInput v-model="form.assessment" placeholder="Mock UTME 1" class="w-full" />
          </UFormField>
          <UFormField label="Score">
            <UInput
              v-model="form.score"
              type="number"
              min="0"
              step="any"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Max score">
            <UInput
              v-model="form.max_score"
              type="number"
              min="0"
              step="any"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Date">
            <UInput v-model="form.progress_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Remarks" class="sm:col-span-2">
            <UInput v-model="form.remarks" class="w-full" />
          </UFormField>
          <div class="flex items-end">
            <UButton
              type="submit"
              label="Record"
              :loading="saving"
              :disabled="!programme || !student"
            />
          </div>
          <UAlert
            v-if="formError"
            class="sm:col-span-2 xl:col-span-3"
            color="error"
            variant="subtle"
            title="Could not record progress"
            :description="formError"
          />
        </form>
      </UCard>
    </PermissionGate>

    <UCard class="mt-4">
      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <ColumnVisibilityMenu v-model="progressVisibleKeys" :columns="progressColumns" />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          :loading="exportingProgress"
          aria-label="Export filtered campus progress records as CSV"
          @click="exportProgressCsv"
        />
      </div>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        title="Could not load progress"
        :description="error.message"
      />

      <div v-else-if="pending" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <EmptyState
        v-else-if="rows.length === 0"
        title="No progress records for this filter"
        description="Record the first assessment above."
      />

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th v-if="progressColumnVisible('date')" class="px-3 py-2 font-medium">
                Date
              </th>
              <th
                v-if="progressColumnVisible('assessment')"
                class="px-3 py-2 font-medium"
              >
                Assessment
              </th>
              <th v-if="progressColumnVisible('score')" class="px-3 py-2 font-medium">
                Score
              </th>
              <th v-if="progressColumnVisible('remarks')" class="px-3 py-2 font-medium">
                Remarks
              </th>
              <th v-if="progressColumnVisible('programme')" class="px-3 py-2 font-medium">
                Programme
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="row in rows"
              :key="row.id"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td v-if="progressColumnVisible('date')" class="px-3 py-3">
                {{ row.progress_date ?? '—' }}
              </td>
              <td v-if="progressColumnVisible('assessment')" class="px-3 py-3">
                {{ row.assessment ?? '—' }}
              </td>
              <td v-if="progressColumnVisible('score')" class="px-3 py-3">
                {{ row.score ?? '—'
                }}{{ row.max_score != null ? ` / ${row.max_score}` : '' }}
              </td>
              <td v-if="progressColumnVisible('remarks')" class="px-3 py-3">
                {{ row.remarks ?? '—' }}
              </td>
              <td v-if="progressColumnVisible('programme')" class="px-3 py-3">
                {{ row.programme ?? '—' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
