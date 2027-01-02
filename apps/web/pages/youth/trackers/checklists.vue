<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import CandidateChecklistModal from '~/components/CandidateChecklistModal.vue'
import CandidateChecklistTemplateModal from '~/components/CandidateChecklistTemplateModal.vue'
import type { CandidateChecklistRow } from '~/types/youth-checklist'
import { COLLECTIONS, YOUTH_SECONDARY_CLASS_LABELS } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const canEditTemplate = computed(() =>
  permissions.can(COLLECTIONS.youthProfiles, 'update'),
)

interface ChecklistRow {
  id: string
  person: string
  person_name: string | null
  branch: string | null
  branch_name: string | null
  zone_name: string | null
  secondary_class: string | null
  checklist: Record<string, boolean>
  checklist_year?: number
  progress: { done: number; total: number; percent: number }
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-trackers-checklists',
  () => api.get<{ data: ChecklistRow[] }>('/api/youth/trackers/checklists'),
)
const rows = computed<ChecklistRow[]>(() => data.value?.data ?? [])

const search = ref('')
const classFilter = ref('all')
const branchFilter = ref('all')
const onlyStarted = ref(false)

const classOptions = computed(() => [
  { label: 'Any class', value: 'all' },
  ...Object.entries(YOUTH_SECONDARY_CLASS_LABELS).map(([value, label]) => ({
    label,
    value,
  })),
])
const branchOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value)
    if (r.branch && r.branch_name) seen.set(r.branch, r.branch_name)
  return [
    { label: 'All branches', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})

const filtered = computed<ChecklistRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: ChecklistRow) => {
    if (classFilter.value !== 'all' && r.secondary_class !== classFilter.value)
      return false
    if (branchFilter.value !== 'all' && r.branch !== branchFilter.value) return false
    if (onlyStarted.value && r.progress.done === 0) return false
    if (q && !(r.person_name ?? '').toLowerCase().includes(q)) return false
    return true
  })
})

const columns: TableColumnDef<ChecklistRow>[] = [
  { key: 'person', label: 'Candidate', value: (r) => r.person_name ?? '' },
  {
    key: 'class',
    label: 'Class',
    value: (r) =>
      r.secondary_class
        ? (YOUTH_SECONDARY_CLASS_LABELS[r.secondary_class] ?? r.secondary_class)
        : '',
  },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'year', label: 'Year', value: (r) => r.checklist_year ?? '' },
  { key: 'done', label: 'Done', value: (r) => r.progress.done },
  { key: 'total', label: 'Total items', value: (r) => r.progress.total },
  { key: 'percent', label: 'Percent', value: (r) => r.progress.percent },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-checklists',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<ChecklistRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-checklists-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: ChecklistRow) =>
      cols.map((c: TableColumnDef<ChecklistRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const showChecklist = ref(false)
const showTemplate = ref(false)
const editing = ref<ChecklistRow | null>(null)

const checklistModalRow = computed<CandidateChecklistRow | null>(
  () => editing.value as CandidateChecklistRow | null,
)
function openChecklist(row: ChecklistRow): void {
  editing.value = row
  showChecklist.value = true
}
function onChecklistUpdated(payload: {
  id: string
  checklist: Record<string, boolean>
  checklist_year: number
  progress: ChecklistRow['progress']
}): void {
  if (data.value?.data) {
    data.value.data = data.value.data.map((row: ChecklistRow) =>
      row.id === payload.id
        ? {
            ...row,
            checklist: payload.checklist,
            checklist_year: payload.checklist_year,
            progress: payload.progress,
          }
        : row,
    )
  }
  if (editing.value?.id === payload.id) {
    editing.value = {
      ...editing.value,
      checklist: payload.checklist,
      checklist_year: payload.checklist_year,
      progress: payload.progress,
    }
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Candidate checklist"
      description="The YDD WAEC/JAMB candidate checklist — document verification, before registration, WAEC & JAMB registration and after registration — tracked per candidate."
    />
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/checklists" />

    <div v-if="canEditTemplate" class="mb-3 flex justify-end">
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-list-checks"
        label="Edit checklist template"
        @click="showTemplate = true"
      />
    </div>
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the checklist tracker"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search candidate…"
          aria-label="Search candidates"
        />
        <USelect
          v-model="classFilter"
          :items="classOptions"
          aria-label="Filter by class"
        />
        <USelect
          v-model="branchFilter"
          :items="branchOptions"
          aria-label="Filter by branch"
        />
        <div class="flex items-center justify-end gap-2">
          <ColumnVisibilityMenu v-model="visibleKeys" :columns="columns" />
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-lucide-download"
            label="Export CSV"
            @click="exportCsv"
          />
        </div>
      </div>
      <div class="mb-3">
        <label class="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <input
            v-model="onlyStarted"
            type="checkbox"
            class="size-4 accent-primary-600"
          />
          Only candidates with checklist started
        </label>
      </div>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        No candidates registered in the youth directory yet.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">Candidate</th>
              <th v-if="isVisible('class')" class="px-3 py-2 font-medium">Class</th>
              <th v-if="isVisible('branch')" class="px-3 py-2 font-medium">Branch</th>
              <th v-if="isVisible('year')" class="px-3 py-2 font-medium">Year</th>
              <th
                v-if="isVisible('done') || isVisible('total') || isVisible('percent')"
                class="px-3 py-2 font-medium"
              >
                Progress
              </th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td v-if="isVisible('person')" class="px-3 py-2 font-medium">
                {{ r.person_name ?? '—' }}
              </td>
              <td v-if="isVisible('class')" class="px-3 py-2">
                {{
                  r.secondary_class
                    ? (YOUTH_SECONDARY_CLASS_LABELS[r.secondary_class] ??
                      r.secondary_class)
                    : '—'
                }}
              </td>
              <td v-if="isVisible('branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="isVisible('year')" class="px-3 py-2">
                {{ r.checklist_year ?? '—' }}
              </td>
              <td
                v-if="isVisible('done') || isVisible('total') || isVisible('percent')"
                class="px-3 py-2"
              >
                <div class="flex items-center gap-2">
                  <div
                    class="h-2 w-40 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                  >
                    <div
                      class="h-2 rounded-full bg-primary-600 dark:bg-primary-400"
                      :style="{ width: `${r.progress.percent}%` }"
                    />
                  </div>
                  <span class="text-xs tabular-nums text-gray-600 dark:text-gray-300">
                    {{ r.progress.done }}/{{ r.progress.total }} ({{
                      r.progress.percent
                    }}%)
                  </span>
                </div>
              </td>
              <td class="px-3 py-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-list-checks"
                  label="Open checklist"
                  @click="openChecklist(r)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <CandidateChecklistModal
      v-model:open="showChecklist"
      :row="checklistModalRow"
      @updated="onChecklistUpdated"
    />
    <CandidateChecklistTemplateModal v-model:open="showTemplate" @saved="refresh()" />
  </div>
</template>
