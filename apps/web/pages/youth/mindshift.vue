<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import type { FeedbackQuestion } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface ChecklistItem {
  id?: string
  item: string
  done: boolean
}
interface FeedbackItem {
  id: string
  respondent_name: string | null
  rating: number
  comment: string | null
  answers?: Record<string, unknown> | null
  created_at: string | null
}
interface MonthRow {
  id: string
  month: string
  theme: string | null
  attendance_count: number
  feedback_summary: string | null
  feedback_score: number | null
  feedback?: FeedbackItem[]
  feedback_count?: number
  feedback_avg?: number | null
  feedback_questions?: FeedbackQuestion[]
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
    return `${row.month} ${feedbackText(row)}`.toLowerCase().includes(q)
  })
})
const allFeedback = computed(() => rows.value.flatMap((r: MonthRow) => r.feedback ?? []))
const stats = computed(() => ({
  total: rows.value.length,
  completed: rows.value.filter((r: MonthRow) => r.status === 'completed').length,
  attendance: rows.value.reduce(
    (sum: number, r: MonthRow) => sum + Number(r.attendance_count || 0),
    0,
  ),
  responses: allFeedback.value.length,
  avgScore:
    allFeedback.value.length > 0
      ? (
          allFeedback.value.reduce(
            (sum: number, f: FeedbackItem) => sum + Number(f.rating || 0),
            0,
          ) / allFeedback.value.length
        ).toFixed(1)
      : '—',
}))
const linkNotice = ref('')
function feedbackLink(month: string): string {
  const origin = import.meta.client ? window.location.origin : ''
  return `${origin}/mindshift-feedback?month=${encodeURIComponent(month.slice(0, 7))}`
}
function copyFeedbackLink(month: string): void {
  const value = feedbackLink(month)
  navigator.clipboard
    .writeText(value)
    .then(() => {
      linkNotice.value = 'Public feedback link copied.'
    })
    .catch(() => {
      linkNotice.value = value
    })
}
function feedbackText(row: MonthRow): string {
  const comments = (row.feedback ?? [])
    .map((f: FeedbackItem) => f.comment)
    .filter(Boolean)
  return `${row.theme ?? ''} ${row.feedback_summary ?? ''} ${comments.join(' ')} ${row.report ?? ''}`.toLowerCase()
}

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
function questionLabel(row: MonthRow | null, key: string): string {
  return (
    (row?.feedback_questions ?? []).find(
      (question: FeedbackQuestion) => question.key === key,
    )?.label ?? key
  )
}
function answerText(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === true) return 'Yes'
  if (value === false) return 'No'
  return String(value ?? '')
}

const showForm = ref(false)
const editing = ref<MonthRow | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  month: '',
  theme: '',
  attendance_count: 0,
  report: '',
  status: 'planned',
  checklist: [] as ChecklistItem[],
  feedback_questions: [] as FeedbackQuestion[],
})
const statusOptions = [
  { label: 'Planned', value: 'planned' },
  { label: 'Completed', value: 'completed' },
  { label: 'Cancelled', value: 'cancelled' },
]
function openCreate(): void {
  editing.value = null
  Object.assign(form, {
    month: new Date().toISOString().slice(0, 10),
    theme: '',
    attendance_count: 0,
    report: '',
    status: 'planned',
    checklist: [],
    feedback_questions: [],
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
    report: row.report ?? '',
    status: row.status || 'planned',
    checklist: (row.checklist ?? []).map((i: ChecklistItem) => ({
      item: i.item,
      done: i.done,
    })),
    feedback_questions: (row.feedback_questions ?? []).map(
      (question: FeedbackQuestion) => ({
        ...question,
        options: question.options ? [...question.options] : undefined,
      }),
    ),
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
      report: form.report.trim() || null,
      status: form.status,
      checklist: form.checklist
        .filter((i: ChecklistItem) => i.item.trim())
        .map((i: ChecklistItem) => ({ item: i.item.trim(), done: i.done })),
      feedback_questions: form.feedback_questions,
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
    <YouthHubTabs />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Months recorded" :value="stats.total" />
      <StatCard label="Completed" :value="stats.completed" />
      <StatCard label="Total attendance" :value="stats.attendance" />
      <StatCard label="Avg feedback" :value="stats.avgScore" />
    </div>

    <UAlert
      v-if="linkNotice"
      class="mb-3"
      color="success"
      variant="subtle"
      :title="linkNotice"
    />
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
        No MINDShift months recorded yet. Add a month to track feedback, report and
        next-month checklist.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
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
                <template v-if="(r.feedback_count ?? 0) > 0">
                  <UBadge v-if="r.feedback_avg" color="success" variant="subtle">
                    {{ r.feedback_avg }}/5 · {{ r.feedback_count }} response{{
                      r.feedback_count === 1 ? '' : 's'
                    }}
                  </UBadge>
                  <p
                    v-if="r.feedback?.[0]?.comment"
                    class="mt-1 max-w-xs truncate text-gray-500"
                  >
                    {{ r.feedback[0].comment }}
                  </p>
                </template>
                <span v-else class="text-gray-400">No public responses yet</span>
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
                <div class="flex gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-link"
                    label="Feedback link"
                    @click="copyFeedbackLink(r.month)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEdit(r)"
                  />
                </div>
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

          <UFormField label="Report / documentation" class="sm:col-span-2"
            ><UTextarea v-model="form.report" :rows="4" class="w-full"
          /></UFormField>
        </div>
        <div class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <div class="mb-2">
            <h3 class="text-sm font-semibold">Feedback form questions</h3>
            <p class="text-xs text-gray-500">
              Tap-friendly questions for the public MINDShift feedback form — one choice,
              checkboxes and stars reduce typing. Leave empty to ask only the overall
              rating and optional comment.
            </p>
          </div>
          <FeedbackQuestionEditor v-model="form.feedback_questions" />
        </div>

        <div class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">Public feedback</h3>
              <p class="text-xs text-gray-500">
                Collected automatically from the public MINDShift feedback page.
              </p>
            </div>
            <div class="flex flex-wrap gap-1">
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-link"
                label="Copy public link"
                @click="
                  copyFeedbackLink(form.month || new Date().toISOString().slice(0, 10))
                "
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-external-link"
                label="Open form"
                :to="`/mindshift-feedback?month=${(form.month || new Date().toISOString().slice(0, 10)).slice(0, 7)}`"
                target="_blank"
              />
            </div>
          </div>
          <template v-if="editing">
            <p
              v-if="(editing.feedback_count ?? 0) > 0"
              class="mb-2 text-xs text-gray-500"
            >
              {{ editing.feedback_count }} response{{
                editing.feedback_count === 1 ? '' : 's'
              }}
              · average {{ editing.feedback_avg ?? '—' }}/5
            </p>
            <FeedbackAnalysis
              v-if="(editing.feedback ?? []).length > 0"
              class="mb-3"
              :rows="editing.feedback ?? []"
              :questions="editing.feedback_questions ?? []"
            />
            <ul
              v-if="(editing.feedback ?? []).length > 0"
              class="max-h-48 space-y-2 overflow-y-auto text-xs"
            >
              <li
                v-for="item in editing.feedback"
                :key="item.id"
                class="rounded-md border border-gray-100 p-2 dark:border-gray-800"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="font-medium">{{
                    item.respondent_name || 'Anonymous'
                  }}</span>
                  <UBadge color="success" variant="subtle" size="xs"
                    >{{ item.rating }}/5</UBadge
                  >
                </div>
                <p
                  v-if="item.comment"
                  class="mt-1 whitespace-pre-line text-gray-600 dark:text-gray-300"
                >
                  {{ item.comment }}
                </p>
                <dl
                  v-if="item.answers && Object.keys(item.answers).length > 0"
                  class="mt-1 space-y-0.5 text-[11px] text-gray-500"
                >
                  <div v-for="(value, key) in item.answers" :key="key" class="flex gap-1">
                    <dt class="font-medium">
                      {{ questionLabel(editing, String(key)) }}:
                    </dt>
                    <dd>{{ answerText(value) }}</dd>
                  </div>
                </dl>
              </li>
            </ul>
            <p v-else class="text-xs text-gray-500">
              No responses yet — share the public feedback link with participants.
            </p>
          </template>
          <p v-else class="text-xs text-gray-500">
            Save the month first, then share its public feedback link with participants.
          </p>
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
