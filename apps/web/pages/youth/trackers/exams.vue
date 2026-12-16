<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  WAEC_GRADES,
  WAEC_SUBJECT_SUGGESTIONS,
  UTME_SUBJECT_SUGGESTIONS,
  YOUTH_EXAM_BODIES,
  YOUTH_EXAM_BODY_LABELS,
  examBreakdown,
} from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface Breakdown {
  subjects: Array<{ subject: string; grade?: string; score?: number; credit?: boolean }>
  subjectCount: number
  credits: number
  englishCredit: boolean
  mathsCredit: boolean
  fiveCredits: boolean
  totalScore: number | null
}
interface ExamRow {
  id: string
  person: string | null
  campus_student: string | null
  person_name: string | null
  exam: string
  exam_body: string | null
  exam_year: number | null
  scores: Record<string, unknown>
  aggregate: string | null
  status: string
  institution: string | null
  course: string | null
  candidate_number: string | null
  breakdown: Breakdown
}

const { data, pending, error, refresh } = await useAsyncData('youth-trackers-exams', () =>
  api.get<{ data: ExamRow[] }>('/api/youth/trackers/exams'),
)
const rows = computed<ExamRow[]>(() => data.value?.data ?? [])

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

function examLabel(r: ExamRow): string {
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

function subjectSummary(r: ExamRow): string {
  return (r.breakdown?.subjects ?? [])
    .map((s) =>
      r.exam === 'waec'
        ? `${s.subject}: ${s.grade ?? '—'}`
        : `${s.subject}: ${s.score ?? 0}`,
    )
    .join('; ')
}

const filtered = computed<ExamRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: ExamRow) => {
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

const columns: TableColumnDef<ExamRow>[] = [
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
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-exams',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<ExamRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-exams-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: ExamRow) =>
      cols.map((c: TableColumnDef<ExamRow>) => c.value?.(r) ?? ''),
    ),
  )
}

/* ---------------- record / edit modal ---------------- */

const showForm = ref(false)
const editingId = ref<string | null>(null)
const editingName = ref('')
const saving = ref(false)
const formError = ref('')
const formPerson = ref('')
const formExam = ref<'waec' | 'utme'>('waec')
const formExamBody = ref('waec')
const formYear = ref(String(new Date().getFullYear()))
const formStatus = ref('passed')
const formAggregate = ref('')
const formInstitution = ref('')
const formCourse = ref('')
const formCandidateNumber = ref('')
const formSubjects = ref<Array<{ subject: string; grade: string; score: string }>>([
  { subject: 'English Language', grade: 'C6', score: '50' },
])

function resetSubjects(): void {
  formSubjects.value =
    formExam.value === 'waec'
      ? [{ subject: 'English Language', grade: 'C6', score: '50' }]
      : [{ subject: 'Use of English', grade: 'C6', score: '50' }]
}

function onExamChange(value: string): void {
  formExam.value = value === 'utme' ? 'utme' : 'waec'
  formExamBody.value = formExam.value === 'waec' ? 'waec' : 'jamb'
  resetSubjects()
}
const examBodyFormOptions = computed(() =>
  formExam.value === 'waec'
    ? YOUTH_EXAM_BODIES.filter((body) =>
        ['waec', 'neco', 'gce', 'nabteb', 'other'].includes(body),
      ).map((body) => ({ label: YOUTH_EXAM_BODY_LABELS[body] ?? body, value: body }))
    : [{ label: 'JAMB', value: 'jamb' }],
)

function openCreate(): void {
  editingId.value = null
  editingName.value = ''
  formPerson.value = ''
  formExam.value = 'waec'
  formExamBody.value = 'waec'
  formYear.value = String(new Date().getFullYear())
  formStatus.value = 'passed'
  formAggregate.value = ''
  formInstitution.value = ''
  formCourse.value = ''
  formCandidateNumber.value = ''
  resetSubjects()
  formError.value = ''
  showForm.value = true
}

function openEdit(row: ExamRow): void {
  editingId.value = row.id
  editingName.value = row.person_name ?? 'Candidate'
  formExam.value = row.exam === 'utme' ? 'utme' : 'waec'
  formExamBody.value = row.exam_body ?? (row.exam === 'utme' ? 'jamb' : 'waec')
  formYear.value = String(row.exam_year ?? new Date().getFullYear())
  formStatus.value = row.status || 'passed'
  formAggregate.value = row.aggregate ?? ''
  formInstitution.value = row.institution ?? ''
  formCourse.value = row.course ?? ''
  formCandidateNumber.value = row.candidate_number ?? ''
  formSubjects.value =
    row.breakdown?.subjects?.length > 0
      ? row.breakdown.subjects.map((s) => ({
          subject: s.subject,
          grade: s.grade ?? 'C6',
          score: s.score != null ? String(s.score) : '50',
        }))
      : [{ subject: '', grade: 'C6', score: '50' }]
  formError.value = ''
  showForm.value = true
}

function addSubject(): void {
  if (formSubjects.value.length >= 12) return
  formSubjects.value.push({
    subject: '',
    grade: 'C6',
    score: '50',
  })
}
function removeSubject(index: number): void {
  formSubjects.value.splice(index, 1)
  if (formSubjects.value.length === 0) resetSubjects()
}

async function saveResult(): Promise<void> {
  formError.value = ''
  if (!editingId.value && !formPerson.value) {
    formError.value = 'Choose the candidate (person) first.'
    return
  }
  const subjects = formSubjects.value
    .map((s: { subject: string; grade: string; score: string }) => ({
      ...s,
      subject: s.subject.trim(),
    }))
    .filter((s: { subject: string; grade: string; score: string }) => s.subject !== '')
  if (subjects.length === 0) {
    formError.value = 'Add at least one subject.'
    return
  }
  const scores =
    formExam.value === 'waec'
      ? {
          subjects: subjects.map(
            (s: { subject: string; grade: string; score: string }) => ({
              subject: s.subject,
              grade: s.grade,
            }),
          ),
        }
      : {
          subjects: subjects.map(
            (s: { subject: string; grade: string; score: string }) => ({
              subject: s.subject,
              score: Number(s.score) || 0,
            }),
          ),
        }
  const b = examBreakdown(formExam.value, scores)
  const aggregate =
    formAggregate.value.trim() ||
    (formExam.value === 'waec'
      ? `${b.credits} credits${b.fiveCredits ? ' (5 incl. English & Maths)' : ''}`
      : String(b.totalScore ?? ''))
  saving.value = true
  try {
    if (editingId.value) {
      await api.patch(`/api/campus/results/${editingId.value}`, {
        exam_body: formExamBody.value,
        exam_year: Number(formYear.value),
        status: formStatus.value,
        aggregate,
        scores,
        institution: formInstitution.value.trim() || null,
        course: formCourse.value.trim() || null,
        candidate_number: formCandidateNumber.value.trim() || null,
      })
    } else {
      await api.post('/api/campus/results', {
        person: formPerson.value,
        exam: formExam.value,
        exam_body: formExamBody.value,
        exam_year: Number(formYear.value),
        status: formStatus.value,
        aggregate,
        scores,
        institution: formInstitution.value.trim() || null,
        course: formCourse.value.trim() || null,
        candidate_number: formCandidateNumber.value.trim() || null,
      })
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save this result'
  } finally {
    saving.value = false
  }
}

const waecGradeOptions = WAEC_GRADES.map((g: string) => ({ label: g, value: g }))
const statusOptions = [
  { label: 'Pending', value: 'pending' },
  { label: 'Passed', value: 'passed' },
  { label: 'Failed', value: 'failed' },
]
const suggestionHint = computed(() =>
  (formExam.value === 'waec' ? WAEC_SUBJECT_SUGGESTIONS : UTME_SUBJECT_SUGGESTIONS)
    .slice(0, 8)
    .join(', '),
)
</script>

<template>
  <div>
    <PageHeader
      title="Exam tracker (O'Level / UTME)"
      description="WAEC, NECO, GCE and other O'Level subject grades (5 credits incl. English & Maths), UTME subject scores, candidate exam number and institution chosen. A candidate can have one or both exams in a year and add another O'Level body."
    >
      <template #actions>
        <UButton icon="i-lucide-plus" label="Record result" @click="openCreate" />
      </template>
    </PageHeader>
    <SectionHubTabs group="youth" active="/youth/trackers" />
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

      <div v-if="pending" class="flex justify-center py-10">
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
      :title="editingId ? 'Edit exam result' : 'Record exam result'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField v-if="!editingId" label="Candidate (person)">
            <EntitySelect
              v-model="formPerson"
              :items="personOptions"
              placeholder="Type a name to search…"
              :loading="personPending"
              server-search
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField v-else label="Candidate">
            <UInput :model-value="editingName" disabled class="w-full" />
          </UFormField>
          <UFormField label="Exam">
            <USelect
              :model-value="formExam"
              :items="[
                { label: 'O\'Level (WAEC/NECO/GCE)', value: 'waec' },
                { label: 'UTME', value: 'utme' },
              ]"
              :disabled="Boolean(editingId)"
              class="w-full"
              @update:model-value="(value: string) => onExamChange(String(value))"
            />
          </UFormField>
          <UFormField label="Exam body">
            <USelect v-model="formExamBody" :items="examBodyFormOptions" class="w-full" />
          </UFormField>
          <UFormField label="Exam year">
            <UInput
              v-model="formYear"
              type="number"
              min="2000"
              max="2100"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Status">
            <USelect v-model="formStatus" :items="statusOptions" class="w-full" />
          </UFormField>
          <UFormField label="Candidate exam number">
            <UInput v-model="formCandidateNumber" class="w-full" />
          </UFormField>
          <UFormField label="Institution chosen">
            <UInput v-model="formInstitution" class="w-full" />
          </UFormField>
          <UFormField label="Course (optional)">
            <UInput v-model="formCourse" class="w-full" />
          </UFormField>
        </div>

        <div class="mt-4">
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {{ formExam === 'waec' ? 'Subjects & grades' : 'Subjects & scores' }}
            </h3>
            <UButton size="xs" variant="ghost" label="Add subject" @click="addSubject" />
          </div>
          <div
            v-for="(s, index) in formSubjects"
            :key="index"
            class="mb-2 flex flex-wrap items-center gap-2"
          >
            <UInput
              v-model="s.subject"
              :placeholder="
                formExam === 'waec'
                  ? 'Subject (e.g. English Language)'
                  : 'Subject (e.g. Use of English)'
              "
              class="min-w-48 flex-1"
            />
            <USelect
              v-if="formExam === 'waec'"
              v-model="s.grade"
              :items="waecGradeOptions"
              class="w-24"
              aria-label="Grade"
            />
            <UInput
              v-else
              v-model="s.score"
              type="number"
              min="0"
              max="100"
              placeholder="Score"
              class="w-24"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              aria-label="Remove subject"
              @click="removeSubject(index)"
            />
          </div>
          <p class="text-xs text-gray-500">
            Suggestions: {{ suggestionHint }}… WAEC credits are A1–C6; a candidate needs 5
            credits including English and Mathematics.
          </p>
        </div>

        <UFormField label="Aggregate (optional)" class="mt-3">
          <UInput
            v-model="formAggregate"
            placeholder="Auto-calculated when left blank"
            class="w-full"
          />
        </UFormField>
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
            label="Save result"
            :loading="saving"
            @click="saveResult"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
