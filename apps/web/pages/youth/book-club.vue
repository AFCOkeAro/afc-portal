<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface QuarterRow {
  id: string
  quarter: string
  book_title: string | null
  author: string | null
  facilitator: string | null
  meeting_date: string | null
  attendance_count: number
  review_notes: string | null
  status: string
}

const { data, pending, error, refresh } = await useAsyncData('youth-book-club', () =>
  api.get<{ data: QuarterRow[] }>('/api/youth/book-club'),
)
const rows = computed<QuarterRow[]>(() => data.value?.data ?? [])
const search = ref('')
const statusFilter = ref('all')
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((row: QuarterRow) => {
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    if (!q) return true
    return `${row.quarter} ${row.book_title ?? ''} ${row.author ?? ''} ${row.facilitator ?? ''} ${row.review_notes ?? ''}`
      .toLowerCase()
      .includes(q)
  })
})
const stats = computed(() => ({
  quarters: rows.value.length,
  completed: rows.value.filter((r: QuarterRow) => r.status === 'completed').length,
  attendance: rows.value.reduce(
    (sum: number, r: QuarterRow) => sum + Number(r.attendance_count || 0),
    0,
  ),
}))

const showForm = ref(false)
const editing = ref<QuarterRow | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  quarter: '',
  book_title: '',
  author: '',
  facilitator: '',
  meeting_date: '',
  attendance_count: 0,
  review_notes: '',
  status: 'planned',
})
const statusOptions = [
  { label: 'Planned', value: 'planned' },
  { label: 'Completed', value: 'completed' },
  { label: 'Cancelled', value: 'cancelled' },
]
function currentQuarter(): string {
  const now = new Date()
  return `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`
}
function openCreate(): void {
  editing.value = null
  Object.assign(form, {
    quarter: currentQuarter(),
    book_title: '',
    author: '',
    facilitator: '',
    meeting_date: '',
    attendance_count: 0,
    review_notes: '',
    status: 'planned',
  })
  formError.value = ''
  showForm.value = true
}
function openEdit(row: QuarterRow): void {
  editing.value = row
  Object.assign(form, {
    quarter: row.quarter ?? '',
    book_title: row.book_title ?? '',
    author: row.author ?? '',
    facilitator: row.facilitator ?? '',
    meeting_date: row.meeting_date ? row.meeting_date.slice(0, 10) : '',
    attendance_count: row.attendance_count ?? 0,
    review_notes: row.review_notes ?? '',
    status: row.status || 'planned',
  })
  formError.value = ''
  showForm.value = true
}
async function save(): Promise<void> {
  formError.value = ''
  if (!form.quarter.trim()) {
    formError.value = 'Enter the quarter (e.g. 2027-Q1).'
    return
  }
  saving.value = true
  try {
    await api.post('/api/youth/book-club', {
      id: editing.value?.id,
      quarter: form.quarter.trim(),
      book_title: form.book_title.trim() || null,
      author: form.author.trim() || null,
      facilitator: form.facilitator.trim() || null,
      meeting_date: form.meeting_date || null,
      attendance_count: Number(form.attendance_count) || 0,
      review_notes: form.review_notes.trim() || null,
      status: form.status,
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save book club record'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Youth book club"
      description="Quarterly book review for all young people: chosen book, facilitator, meeting date, attendance and review notes."
    >
      <template #actions>
        <UButton icon="i-lucide-plus" label="Add quarter" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />

    <div class="mb-4 grid grid-cols-3 gap-3">
      <StatCard label="Quarters" :value="stats.quarters" />
      <StatCard label="Completed reviews" :value="stats.completed" />
      <StatCard label="Total attendance" :value="stats.attendance" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load book club"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-3">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search quarter, book, author, notes…"
          aria-label="Search book club"
          class="sm:col-span-2"
        />
        <USelect
          v-model="statusFilter"
          :items="[{ label: 'Any status', value: 'all' }, ...statusOptions]"
          aria-label="Filter by status"
        />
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
        No quarterly book club reviews yet. Add the first quarter to start tracking.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">Quarter</th>
              <th class="px-3 py-2 font-medium">Book</th>
              <th class="px-3 py-2 font-medium">Author</th>
              <th class="px-3 py-2 font-medium">Facilitator</th>
              <th class="px-3 py-2 font-medium">Meeting</th>
              <th class="px-3 py-2 font-medium">Attendance</th>
              <th class="px-3 py-2 font-medium">Review notes</th>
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
              <td class="px-3 py-2 font-medium">{{ r.quarter }}</td>
              <td class="px-3 py-2">{{ r.book_title || '—' }}</td>
              <td class="px-3 py-2">{{ r.author || '—' }}</td>
              <td class="px-3 py-2">{{ r.facilitator || '—' }}</td>
              <td class="px-3 py-2">
                {{ r.meeting_date ? r.meeting_date.slice(0, 10) : '—' }}
              </td>
              <td class="px-3 py-2 tabular-nums">{{ r.attendance_count }}</td>
              <td class="px-3 py-2 text-xs">
                <p class="max-w-xs whitespace-pre-line text-gray-500">
                  {{ r.review_notes || '—' }}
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
      :title="editing ? 'Edit book club quarter' : 'Add book club quarter'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Quarter" required
            ><UInput v-model="form.quarter" placeholder="e.g. 2027-Q1" class="w-full"
          /></UFormField>
          <UFormField label="Status"
            ><USelect v-model="form.status" :items="statusOptions" class="w-full"
          /></UFormField>
          <UFormField label="Book title" class="sm:col-span-2"
            ><UInput v-model="form.book_title" class="w-full"
          /></UFormField>
          <UFormField label="Author"
            ><UInput v-model="form.author" class="w-full"
          /></UFormField>
          <UFormField label="Facilitator"
            ><UInput v-model="form.facilitator" class="w-full"
          /></UFormField>
          <UFormField label="Meeting date"
            ><UInput v-model="form.meeting_date" type="date" class="w-full"
          /></UFormField>
          <UFormField label="Attendance count"
            ><UInput
              v-model.number="form.attendance_count"
              type="number"
              min="0"
              class="w-full"
          /></UFormField>
          <UFormField label="Review notes" class="sm:col-span-2"
            ><UTextarea v-model="form.review_notes" :rows="4" class="w-full"
          /></UFormField>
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
            label="Save quarter"
            :loading="saving"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
