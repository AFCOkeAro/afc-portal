<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import CandidateChecklistModal from '~/components/CandidateChecklistModal.vue'
import type { CandidateChecklistRow } from '~/types/youth-checklist'
import { YOUTH_EXAM_BODIES, YOUTH_EXAM_BODY_LABELS } from '@afc/shared'
import type { ExamResultRow } from '~/types/exam'

definePageMeta({ middleware: 'staff' })

const api = useApi()

const { data, pending, error, refresh } = await useAsyncData('youth-trackers-exams', () =>
  api.get<{ data: ExamResultRow[] }>('/api/youth/trackers/exams'),
)
const rows = computed<ExamResultRow[]>(() => data.value?.data ?? [])

const { data: checklistData } = await useAsyncData('youth-exams-checklists', () =>
  api.get<{ data: CandidateChecklistRow[] }>('/api/youth/trackers/checklists'),
)
const checklists = computed<CandidateChecklistRow[]>(
  () => checklistData.value?.data ?? [],
)
const checklistByPerson = computed(
  () =>
    new Map(
      checklists.value.map((r: CandidateChecklistRow) => [String(r.person ?? ''), r]),
    ),
)
function checklistFor(row: ExamResultRow): CandidateChecklistRow | undefined {
  return row.person ? checklistByPerson.value.get(String(row.person)) : undefined
}
const checklistOpen = ref(false)
const checklistRow = ref<CandidateChecklistRow | null>(null)
function openChecklist(row: ExamResultRow): void {
  const found = checklistFor(row)
  if (!found) return
  checklistRow.value = found
  checklistOpen.value = true
}
function onChecklistUpdated(payload: {
  id: string
  checklist: Record<string, boolean>
  checklist_year?: number
  progress: CandidateChecklistRow['progress']
}): void {
  if (checklistData.value?.data) {
    checklistData.value.data = checklistData.value.data.map((r: CandidateChecklistRow) =>
      r.id === payload.id
        ? {
            ...r,
            checklist: payload.checklist,
            checklist_year: payload.checklist_year ?? r.checklist_year,
            progress: payload.progress,
          }
        : r,
    )
  }
  if (checklistRow.value?.id === payload.id) {
    checklistRow.value = {
      ...checklistRow.value,
      checklist: payload.checklist,
      checklist_year: payload.checklist_year ?? checklistRow.value.checklist_year,
      progress: payload.progress,
    }
  }
}

const search = ref('')
const examFilter = ref('all')
const examBodyFilter = ref('all')
const yearFilter = ref('all')

const yearOptions = computed(() => {
  const years = new Set<number>()
  for (const r of rows.value) if (r.exam_year) years.add(r.exam_year)
  return [
    { label: 'Any year', value: 'all' },
    ...[...years]
      .sort((a, b) => b - a)
      .map((y) => ({ label: String(y), value: String(y) })),
  ]
})

function examLabel(r: ExamResultRow): string {
  if (r.exam === 'waec') {
    return YOUTH_EXAM_BODY_LABELS[r.exam_body ?? 'waec'] ?? r.exam_body ?? 'WAEC'
  }
  if (r.exam === 'utme') return 'UTME'
  return r.exam
}
const examBodyFilterOptions = [
  { label: 'Any exam body', value: 'all' },
  ...YOUTH_EXAM_BODIES.map((value: string) => ({
    label: YOUTH_EXAM_BODY_LABELS[value] ?? value,
    value,
  })),
]

function subjectSummary(r: ExamResultRow): string {
  return (r.breakdown?.subjects ?? [])
    .map((s) =>
      r.exam === 'waec'
        ? `${s.subject}: ${s.grade ?? '—'}`
        : `${s.subject}: ${s.score ?? 0}`,
    )
    .join('; ')
}

const filtered = computed<ExamResultRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: ExamResultRow) => {
    if (examFilter.value !== 'all' && r.exam !== examFilter.value) return false
    if (examBodyFilter.value !== 'all' && (r.exam_body ?? '') !== examBodyFilter.value)
      return false
    if (yearFilter.value !== 'all' && String(r.exam_year ?? '') !== yearFilter.value)
      return false
    if (q) {
      const hay =
        `${r.person_name ?? ''} ${subjectSummary(r)} ${r.institution ?? ''} ${r.candidate_number ?? ''} ${r.exam_body ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const columns: TableColumnDef<ExamResultRow>[] = [
  { key: 'person', label: 'Candidate', value: (r) => r.person_name ?? '' },
  { key: 'exam', label: 'Exam / body', value: (r) => examLabel(r) },
  { key: 'year', label: 'Year', value: (r) => r.exam_year ?? '' },
  {
    key: 'candidate_number',
    label: 'Candidate exam no.',
    value: (r) => r.candidate_number ?? '',
  },
  { key: 'subjects', label: 'Subjects & grades/scores', value: (r) => subjectSummary(r) },
  { key: 'institution', label: 'Institution chosen', value: (r) => r.institution ?? '' },
  { key: 'course', label: 'Course', defaultVisible: false, value: (r) => r.course ?? '' },
  {
    key: 'credits',
    label: 'Credits',
    value: (r) => (r.exam === 'waec' ? (r.breakdown?.credits ?? 0) : ''),
  },
  {
    key: 'eligibility',
    label: 'English / Maths / 5 credits',
    value: (r) =>
      r.exam === 'waec'
        ? `Eng:${r.breakdown?.englishCredit ? 'yes' : 'no'} Maths:${r.breakdown?.mathsCredit ? 'yes' : 'no'} 5+:${r.breakdown?.fiveCredits ? 'yes' : 'no'}`
        : `Total:${r.breakdown?.totalScore ?? ''}`,
  },
  {
    key: 'aggregate',
    label: 'Aggregate',
    defaultVisible: false,
    value: (r) => r.aggregate ?? '',
  },
  { key: 'status', label: 'Status', value: (r) => r.status },
  {
    key: 'checklist',
    label: 'Checklist',
    value: (r) => {
      const c = checklistFor(r)
      return c ? `${c.progress.done}/${c.progress.total} (${c.progress.percent}%)` : ''
    },
  },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-exams',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<ExamResultRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-exams-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: ExamResultRow) =>
      cols.map((c: TableColumnDef<ExamResultRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const showForm = ref(false)
const editingRow = ref<ExamResultRow | null>(null)

function openCreate(): void {
  editingRow.value = null
  showForm.value = true
}

function openEdit(row: ExamResultRow): void {
  editingRow.value = row
  showForm.value = true
}
</script>

<template>
  <div>
    <PageHeader
      title="Exam tracker (O'Level / UTME)"
      description="WAEC, NECO, GCE and other O'Level subject grades (5 credits incl. English & Maths), UTME subject scores, candidate exam number and institution chosen. Subjects come from the shared list; WAEC is capped at 9 subjects (English & Maths compulsory), UTME at 4 (Use of English compulsory)."
    >
      <template #actions>
        <UButton icon="i-lucide-plus" label="Record result" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/exams" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the exam tracker"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-5">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search candidate or subject…"
          aria-label="Search exams"
        />
        <USelect
          v-model="examFilter"
          :items="[
            { label: 'Any exam', value: 'all' },
            { label: 'O\'Level (WAEC/NECO/GCE)', value: 'waec' },
            { label: 'UTME', value: 'utme' },
          ]"
          aria-label="Filter by exam"
        />
        <USelect
          v-model="examBodyFilter"
          :items="examBodyFilterOptions"
          aria-label="Filter by exam body"
        />
        <USelect v-model="yearFilter" :items="yearOptions" aria-label="Filter by year" />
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
        No exam results recorded yet. Use “Record result” to capture WAEC or UTME results.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">Candidate</th>
              <th v-if="isVisible('exam')" class="px-3 py-2 font-medium">Exam / body</th>
              <th v-if="isVisible('year')" class="px-3 py-2 font-medium">Year</th>
              <th v-if="isVisible('candidate_number')" class="px-3 py-2 font-medium">
                Candidate exam no.
              </th>
              <th v-if="isVisible('subjects')" class="px-3 py-2 font-medium">
                Subjects & grades/scores
              </th>
              <th v-if="isVisible('credits')" class="px-3 py-2 font-medium">Credits</th>
              <th v-if="isVisible('eligibility')" class="px-3 py-2 font-medium">
                Checks
              </th>
              <th v-if="isVisible('aggregate')" class="px-3 py-2 font-medium">
                Aggregate
              </th>
              <th v-if="isVisible('status')" class="px-3 py-2 font-medium">Status</th>
              <th v-if="isVisible('checklist')" class="px-3 py-2 font-medium">
                Checklist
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
              <td v-if="isVisible('exam')" class="px-3 py-2">
                <UBadge :color="r.exam === 'waec' ? 'info' : 'warning'" variant="subtle">
                  {{ examLabel(r) }}
                </UBadge>
              </td>
              <td v-if="isVisible('year')" class="px-3 py-2">{{ r.exam_year ?? '—' }}</td>
              <td
                v-if="isVisible('candidate_number')"
                class="px-3 py-2 font-mono text-xs"
              >
                {{ r.candidate_number ?? '—' }}
              </td>
              <td v-if="isVisible('subjects')" class="max-w-md px-3 py-2 text-xs">
                <span
                  v-for="(s, si) in r.breakdown?.subjects ?? []"
                  :key="`${r.id}-${si}`"
                  class="mr-2 inline-block whitespace-nowrap"
                >
                  {{ s.subject }}:
                  <strong>{{ r.exam === 'waec' ? s.grade : s.score }}</strong>
                  <span
                    v-if="r.exam === 'waec' && s.credit"
                    class="ml-0.5 text-emerald-600"
                    title="Credit"
                    >✓</span
                  >
                </span>
              </td>
              <td v-if="isVisible('credits')" class="px-3 py-2">
                <template v-if="r.exam === 'waec'">
                  <UBadge
                    :color="r.breakdown?.fiveCredits ? 'success' : 'neutral'"
                    variant="subtle"
                  >
                    {{ r.breakdown?.credits ?? 0 }} credits
                  </UBadge>
                </template>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td v-if="isVisible('eligibility')" class="px-3 py-2">
                <template v-if="r.exam === 'waec'">
                  <span class="flex flex-wrap gap-1">
                    <UBadge
                      :color="r.breakdown?.englishCredit ? 'success' : 'neutral'"
                      variant="subtle"
                    >
                      English
                    </UBadge>
                    <UBadge
                      :color="r.breakdown?.mathsCredit ? 'success' : 'neutral'"
                      variant="subtle"
                    >
                      Maths
                    </UBadge>
                    <UBadge
                      :color="r.breakdown?.fiveCredits ? 'success' : 'error'"
                      variant="subtle"
                    >
                      5 credits
                    </UBadge>
                  </span>
                </template>
                <span v-else class="font-medium tabular-nums">
                  {{ r.breakdown?.totalScore ?? 0 }}
                </span>
              </td>
              <td v-if="isVisible('institution')" class="px-3 py-2 text-xs">
                <span class="block">{{ r.institution ?? '—' }}</span>
                <span v-if="r.course" class="text-gray-500">{{ r.course }}</span>
              </td>
              <td v-if="isVisible('course')" class="px-3 py-2 text-xs">
                {{ r.course ?? '—' }}
              </td>
              <td v-if="isVisible('aggregate')" class="px-3 py-2 text-xs">
                {{ r.aggregate ?? '—' }}
              </td>
              <td v-if="isVisible('status')" class="px-3 py-2">
                <UBadge color="neutral" variant="subtle">{{ r.status }}</UBadge>
              </td>
              <td v-if="isVisible('checklist')" class="px-3 py-2">
                <UButton
                  v-if="checklistFor(r)"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-list-checks"
                  :label="`${checklistFor(r)!.progress.percent}%`"
                  :title="`${checklistFor(r)!.progress.done}/${checklistFor(r)!.progress.total} checklist items`"
                  @click="openChecklist(r)"
                />
                <span v-else class="text-xs text-gray-400">No profile</span>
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

    <ExamResultModal v-model:open="showForm" :result="editingRow" @saved="refresh()" />
    <CandidateChecklistModal
      v-model:open="checklistOpen"
      :row="checklistRow"
      @updated="onChecklistUpdated"
    />
  </div>
</template>
