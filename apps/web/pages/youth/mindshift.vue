<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface ChecklistItem {
  id?: string
  item: string
  done: boolean
}
interface MonthRow {
  id: string
  month: string
  theme: string | null
  attendance_count: number
  feedback_summary: string | null
  feedback_score: number | null
  report: string | null
  status: string
  checklist: ChecklistItem[]
}

const { data, pending, error, refresh } = await useAsyncData('youth-mindshift', () =>
  api.get<{ data: MonthRow[] }>('/api/youth/mindshift'),
)
const rows = computed<MonthRow[]>(() => data.value?.data ?? [])
const search = ref('')
const statusFilter = ref('all')
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((row: MonthRow) => {
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    if (!q) return true
    return `${row.month} ${row.theme ?? ''} ${row.feedback_summary ?? ''} ${row.report ?? ''}`
      .toLowerCase()
      .includes(q)
  })
})
const stats = computed(() => ({
  total: rows.value.length,
  completed: rows.value.filter((r: MonthRow) => r.status === 'completed').length,
  attendance: rows.value.reduce(
    (sum: number, r: MonthRow) => sum + Number(r.attendance_count || 0),
    0,
  ),
  avgScore:
    rows.value.filter((r: MonthRow) => r.feedback_score).length > 0
      ? (
          rows.value.reduce(
            (sum: number, r: MonthRow) => sum + Number(r.feedback_score || 0),
            0,
          ) / rows.value.filter((r: MonthRow) => r.feedback_score).length
        ).toFixed(1)
      : '—',
}))

function formatMonth(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}
function checklistDone(row: MonthRow): string {
  const done = (row.checklist ?? []).filter((i: ChecklistItem) => i.done).length
  return `${done}/${row.checklist?.length ?? 0}`
}

const showForm = ref(false)
const editing = ref<MonthRow | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  month: '',
  theme: '',
  attendance_count: 0,
  feedback_score: '' as string | number,
  feedback_summary: '',
  report: '',
  status: 'planned',
  checklist: [] as ChecklistItem[],
})
const statusOptions = [
  { label: 'Planned', value: 'planned' },
  { label: 'Completed', value: 'completed' },
  { label: 'Cancelled', value: 'cancelled' },
]
const scoreOptions = [
  { label: '1 — Poor', value: 1 },
  { label: '2 — Fair', value: 2 },
  { label: '3 — Good', value: 3 },
  { label: '4 — Very good', value: 4 },
  { label: '5 — Excellent', value: 5 },
]
function openCreate(): void {
  editing.value = null
  Object.assign(form, {
    month: new Date().toISOString().slice(0, 10),
    theme: '',
    attendance_count: 0,
    feedback_score: '',
    feedback_summary: '',
    report: '',
    status: 'planned',
    checklist: [],
  })
  formError.value = ''
  showForm.value = true
}
function openEdit(row: MonthRow): void {
  editing.value = row
  Object.assign(form, {
    month: row.month?.slice(0, 10) ?? '',
    theme: row.theme ?? '',
    attendance_count: row.attendance_count ?? 0,
    feedback_score: row.feedback_score ?? '',
    feedback_summary: row.feedback_summary ?? '',
    report: row.report ?? '',
    status: row.status || 'planned',
    checklist: (row.checklist ?? []).map((i: ChecklistItem) => ({
      item: i.item,
      done: i.done,
    })),
  })
  formError.value = ''
  showForm.value = true
}
function addChecklistItem(): void {
  form.checklist.push({ item: '', done: false })
}
function removeChecklistItem(index: number): void {
  form.checklist.splice(index, 1)
}
async function save(): Promise<void> {
  formError.value = ''
  if (!form.month) {
    formError.value = 'Choose the month.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/youth/mindshift', {
      id: editing.value?.id,
      month: form.month,
      theme: form.theme.trim() || null,
      attendance_count: Number(form.attendance_count) || 0,
      feedback_score: form.feedback_score === '' ? null : Number(form.feedback_score),
      feedback_summary: form.feedback_summary.trim() || null,
      report: form.report.trim() || null,
      status: form.status,
      checklist: form.checklist
        .filter((i: ChecklistItem) => i.item.trim())
        .map((i: ChecklistItem) => ({ item: i.item.trim(), done: i.done })),
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save MINDShift record'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="MINDShift"
      description="Monthly MINDShift programme: attendance, feedback, reports and preparation checklist for the next edition."
    >
      <template #actions>
        <UButton icon="i-lucide-plus" label="Add month" @click="openCreate" />
      </template>
    </PageHeader>
    <SectionHubTabs group="youth" active="/youth/mindshift" />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Months recorded" :value="stats.total" />
      <StatCard label="Completed" :value="stats.completed" />
      <StatCard label="Total attendance" :value="stats.attendance" />
      <StatCard label="Avg feedback" :value="stats.avgScore" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load MINDShift"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-3">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search theme, feedback, report…"
          class="sm:col-span-2"
        />
        <USelect
          v-model="statusFilter"
          :items="[{ label: 'Any status', value: 'all' }, ...statusOptions]"
        />
      </div>
      <div v-if="pending" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        No MINDShift months recorded yet. Add a month to track feedback, report and
        next-month checklist.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">Month</th>
              <th class="px-3 py-2 font-medium">Theme</th>
              <th class="px-3 py-2 font-medium">Attendance</th>
              <th class="px-3 py-2 font-medium">Feedback</th>
              <th class="px-3 py-2 font-medium">Prep checklist</th>
              <th class="px-3 py-2 font-medium">Report</th>
              <th class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td class="px-3 py-2 font-medium">{{ formatMonth(r.month) }}</td>
              <td class="px-3 py-2">{{ r.theme || '—' }}</td>
              <td class="px-3 py-2 tabular-nums">{{ r.attendance_count }}</td>
              <td class="px-3 py-2 text-xs">
                <UBadge v-if="r.feedback_score" color="success" variant="subtle"
                  >{{ r.feedback_score }}/5</UBadge
                >
                <p
                  v-if="r.feedback_summary"
                  class="mt-1 max-w-xs whitespace-pre-line text-gray-500"
                >
                  {{ r.feedback_summary }}
                </p>
                <span
                  v-if="!r.feedback_score && !r.feedback_summary"
                  class="text-gray-400"
                  >—</span
                >
              </td>
              <td class="px-3 py-2 tabular-nums">{{ checklistDone(r) }}</td>
              <td class="px-3 py-2 text-xs">
                <p class="max-w-xs whitespace-pre-line text-gray-500">
                  {{ r.report || '—' }}
                </p>
              </td>
              <td class="px-3 py-2">
                <UBadge
                  :color="
                    r.status === 'completed'
                      ? 'success'
                      : r.status === 'cancelled'
                        ? 'neutral'
                        : 'warning'
                  "
                  variant="subtle"
                  >{{ r.status }}</UBadge
                >
              </td>
              <td class="px-3 py-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  label="Edit"
                  @click="openEdit(r)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit MINDShift month' : 'Add MINDShift month'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Month" required
            ><UInput v-model="form.month" type="date" class="w-full"
          /></UFormField>
          <UFormField label="Status"
            ><USelect v-model="form.status" :items="statusOptions" class="w-full"
          /></UFormField>
          <UFormField label="Theme / topic" class="sm:col-span-2"
            ><UInput v-model="form.theme" class="w-full"
          /></UFormField>
          <UFormField label="Attendance count"
            ><UInput
              v-model.number="form.attendance_count"
              type="number"
              min="0"
              class="w-full"
          /></UFormField>
          <UFormField label="Feedback score"
            ><USelect v-model="form.feedback_score" :items="scoreOptions" class="w-full"
          /></UFormField>
          <UFormField label="Feedback summary" class="sm:col-span-2"
            ><UTextarea v-model="form.feedback_summary" :rows="3" class="w-full"
          /></UFormField>
          <UFormField label="Report / documentation" class="sm:col-span-2"
            ><UTextarea v-model="form.report" :rows="4" class="w-full"
          /></UFormField>
        </div>
        <div class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-sm font-semibold">Preparation checklist for next month</h3>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-plus"
              label="Add item"
              @click="addChecklistItem"
            />
          </div>
          <p v-if="form.checklist.length === 0" class="text-xs text-gray-500">
            No checklist items yet.
          </p>
          <ul v-else class="space-y-2">
            <li
              v-for="(item, index) in form.checklist"
              :key="index"
              class="flex items-center gap-2"
            >
              <input
                v-model="item.done"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              <UInput v-model="item.item" placeholder="Checklist item" class="flex-1" />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                aria-label="Remove checklist item"
                @click="removeChecklistItem(index)"
              />
            </li>
          </ul>
        </div>
        <UAlert
          v-if="formError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="formError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save MINDShift"
            :loading="saving"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
