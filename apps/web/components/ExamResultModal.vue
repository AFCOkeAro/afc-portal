<script setup lang="ts">
import {
  WAEC_GRADES,
  YOUTH_SUBJECTS,
  YOUTH_EXAM_BODY_LABELS,
  YOUTH_EXAM_BODIES,
  examBreakdown,
  examCompulsorySubjects,
  examMaxSubjects,
  isCompulsoryExamSubject,
} from '@afc/shared'
import type { ExamBreakdown, ExamResultLockedPerson, ExamResultRow } from '~/types/exam'

const props = withDefaults(
  defineProps<{
    open: boolean
    result?: ExamResultRow | null
    lockedPerson?: ExamResultLockedPerson | null
  }>(),
  { result: null, lockedPerson: null },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: []
}>()

const api = useApi()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

const showForm = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
})

const editingId = computed(() => props.result?.id ?? null)
const editingName = ref('')
const saving = ref(false)
const formError = ref('')
const formPerson = ref('')
const formExam = ref<'waec' | 'utme'>('waec')
const formExamBody = ref('waec')
const formYear = ref(String(new Date().getFullYear()))
const formStatus = ref('pending')
const formInstitution = ref('')
const formCourse = ref('')
const formCandidateNumber = ref('')
const formSubjects = ref<Array<{ subject: string; grade: string; score: string }>>([])

function makeSubjectRow(
  exam: 'waec' | 'utme',
  subject: string,
): { subject: string; grade: string; score: string } {
  return { subject, grade: 'C6', score: '50' }
}

function resetSubjects(): void {
  formSubjects.value = examCompulsorySubjects(formExam.value).map((subject) =>
    makeSubjectRow(formExam.value, subject),
  )
}

function ensureCompulsoryRows(
  exam: 'waec' | 'utme',
  rows: Array<{ subject: string; grade: string; score: string }>,
): Array<{ subject: string; grade: string; score: string }> {
  const max = examMaxSubjects(exam)
  const cleaned = rows
    .map((row) => ({
      subject: row.subject.trim(),
      grade: row.grade || 'C6',
      score: row.score || '50',
    }))
    .filter((row) => row.subject !== '')
  const result: Array<{ subject: string; grade: string; score: string }> = []
  for (const required of examCompulsorySubjects(exam)) {
    const found = cleaned.find(
      (row) =>
        row.subject.toLowerCase() === required.toLowerCase() ||
        (isCompulsoryExamSubject(exam, required) && row.subject === required),
    )
    result.push(found ?? makeSubjectRow(exam, required))
  }
  for (const row of cleaned) {
    if (
      result.some(
        (existing) => existing.subject.toLowerCase() === row.subject.toLowerCase(),
      )
    )
      continue
    if (result.length >= max) break
    result.push(row)
  }
  return result.slice(0, max)
}

function onExamChange(value: string): void {
  if (editingId.value) return
  formExam.value = value === 'utme' ? 'utme' : 'waec'
  formExamBody.value = formExam.value === 'waec' ? 'waec' : 'jamb'
  resetSubjects()
}

function seed(): void {
  formError.value = ''
  const existing = props.result
  if (existing) {
    formExam.value = existing.exam === 'utme' ? 'utme' : 'waec'
    formExamBody.value =
      existing.exam_body ?? (formExam.value === 'utme' ? 'jamb' : 'waec')
    formYear.value = String(existing.exam_year ?? new Date().getFullYear())
    formStatus.value = existing.status || 'pending'
    formInstitution.value = existing.institution ?? ''
    formCourse.value = existing.course ?? ''
    formCandidateNumber.value = existing.candidate_number ?? ''
    editingName.value = existing.person_name ?? 'Candidate'
    formPerson.value = existing.person ?? ''
    const rows =
      existing.breakdown?.subjects?.length > 0
        ? existing.breakdown.subjects.map((s) => ({
            subject: s.subject,
            grade: s.grade ?? 'C6',
            score: s.score != null ? String(s.score) : '50',
          }))
        : []
    formSubjects.value = ensureCompulsoryRows(formExam.value, rows)
    return
  }
  formPerson.value = props.lockedPerson?.id ?? ''
  editingName.value = props.lockedPerson?.name ?? ''
  formExam.value = 'waec'
  formExamBody.value = 'waec'
  formYear.value = String(new Date().getFullYear())
  formStatus.value = 'pending'
  formInstitution.value = ''
  formCourse.value = ''
  formCandidateNumber.value = ''
  resetSubjects()
}

watch(
  () => [props.open, props.result, props.lockedPerson] as const,
  () => {
    if (props.open) seed()
  },
  { immediate: true },
)

const examBodyFormOptions = computed(() =>
  formExam.value === 'waec'
    ? YOUTH_EXAM_BODIES.filter((body) =>
        ['waec', 'neco', 'gce', 'nabteb', 'other'].includes(body),
      ).map((body) => ({ label: YOUTH_EXAM_BODY_LABELS[body] ?? body, value: body }))
    : [{ label: 'JAMB', value: 'jamb' }],
)

const maxSubjects = computed(() => examMaxSubjects(formExam.value))
const compulsoryList = computed(() => examCompulsorySubjects(formExam.value).join(', '))
const waecGradeOptions = WAEC_GRADES.map((g: string) => ({ label: g, value: g }))
const statusOptions = [
  { label: 'Pending', value: 'pending' },
  { label: 'Passed', value: 'passed' },
  { label: 'Failed', value: 'failed' },
]

function isCompulsoryRow(index: number): boolean {
  const row = formSubjects.value[index]
  return row ? isCompulsoryExamSubject(formExam.value, row.subject) : false
}

function subjectSelectItems(index: number): Array<{ label: string; value: string }> {
  const current = formSubjects.value[index]?.subject ?? ''
  const usedByOthers = new Set(
    formSubjects.value
      .filter((_: { subject: string }, i: number) => i !== index)
      .map((s: { subject: string }) => s.subject.trim().toLowerCase())
      .filter(Boolean),
  )
  const names = YOUTH_SUBJECTS.filter(
    (subject) => !usedByOthers.has(subject.toLowerCase()),
  )
  const items = names.map((subject) => ({ label: subject, value: subject }))
  if (current && !items.some((item) => item.value === current)) {
    items.unshift({ label: current, value: current })
  }
  return isCompulsoryRow(index)
    ? items
    : [{ label: 'Select subject…', value: '__none__' }, ...items]
}

function updateSubject(index: number, value: unknown): void {
  const row = formSubjects.value[index]
  if (!row) return
  const next = String(value ?? '')
  row.subject = next === '__none__' ? '' : next
}

function addSubject(): void {
  if (formSubjects.value.length >= maxSubjects.value) return
  formSubjects.value.push(makeSubjectRow(formExam.value, ''))
}

function removeSubject(index: number): void {
  if (isCompulsoryRow(index)) return
  formSubjects.value.splice(index, 1)
}

const currentScores = computed<Record<string, unknown>>(() => {
  const subjects = formSubjects.value
    .map((s: { subject: string; grade: string; score: string }) => ({
      ...s,
      subject: s.subject.trim(),
    }))
    .filter((s: { subject: string }) => s.subject !== '')
  return formExam.value === 'waec'
    ? {
        subjects: subjects.map((s: { subject: string; grade: string }) => ({
          subject: s.subject,
          grade: s.grade,
        })),
      }
    : {
        subjects: subjects.map((s: { subject: string; score: string }) => ({
          subject: s.subject,
          score: Number(s.score) || 0,
        })),
      }
})

const aggregatePreview = computed(() => {
  const breakdown: ExamBreakdown = examBreakdown(formExam.value, currentScores.value)
  if (formExam.value === 'waec') {
    return `${breakdown.credits} credits${breakdown.fiveCredits ? ' (5 incl. English & Maths)' : ''}`
  }
  return breakdown.totalScore != null ? String(breakdown.totalScore) : ''
})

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
    .filter((s: { subject: string }) => s.subject !== '')
  if (subjects.length === 0) {
    formError.value = 'Add the compulsory subject(s) for this exam.'
    return
  }
  if (subjects.length > maxSubjects.value) {
    formError.value = `${formExam.value === 'waec' ? "O'Level" : 'UTME'} allows at most ${maxSubjects.value} subjects.`
    return
  }
  const seen = new Set<string>()
  for (const subject of subjects) {
    const key = subject.subject.toLowerCase()
    if (seen.has(key)) {
      formError.value = `Subject repeated: ${subject.subject}.`
      return
    }
    seen.add(key)
  }
  const missing = examCompulsorySubjects(formExam.value).filter(
    (required: string) =>
      !subjects.some(
        (s: { subject: string }) => s.subject.toLowerCase() === required.toLowerCase(),
      ),
  )
  if (missing.length > 0) {
    formError.value = `Compulsory subject missing: ${missing.join(', ')}.`
    return
  }
  if (formExam.value === 'utme') {
    for (const subject of subjects) {
      const score = Number(subject.score)
      if (!Number.isFinite(score) || score < 0 || score > 100) {
        formError.value = `Enter a score from 0 to 100 for ${subject.subject}.`
        return
      }
    }
  }
  const scores = currentScores.value
  const breakdown = examBreakdown(formExam.value, scores)
  const aggregate =
    formExam.value === 'waec'
      ? `${breakdown.credits} credits${breakdown.fiveCredits ? ' (5 incl. English & Maths)' : ''}`
      : String(breakdown.totalScore ?? '')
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
    emit('saved')
    emit('update:open', false)
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save this result'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="showForm"
    :title="editingId ? 'Edit exam result' : 'Record exam result'"
    :dismissible="false"
  >
    <template #body>
      <form id="exam-result-form" class="space-y-4" @submit.prevent="saveResult">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField v-if="!editingId && lockedPerson" label="Candidate (person)">
            <UInput
              :model-value="lockedPerson.name || lockedPerson.id"
              disabled
              class="w-full"
            />
          </UFormField>
          <UFormField v-else-if="!editingId" label="Candidate (person)">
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
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {{ formExam === 'waec' ? 'Subjects & grades' : 'Subjects & scores' }} —
              {{ formSubjects.length }} / {{ maxSubjects }}
            </h3>
            <UButton
              size="xs"
              variant="ghost"
              label="Add subject"
              :disabled="formSubjects.length >= maxSubjects"
              @click="addSubject"
            />
          </div>
          <div
            v-for="(s, index) in formSubjects"
            :key="index"
            class="mb-2 flex flex-wrap items-center gap-2"
          >
            <USelect
              :model-value="s.subject || '__none__'"
              :items="subjectSelectItems(index)"
              :disabled="isCompulsoryRow(index)"
              class="min-w-52 flex-1"
              aria-label="Subject"
              @update:model-value="updateSubject(index, $event)"
            />
            <UBadge v-if="isCompulsoryRow(index)" color="info" variant="subtle">
              Required
            </UBadge>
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
              v-if="!isCompulsoryRow(index)"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              aria-label="Remove subject"
              @click="removeSubject(index)"
            />
          </div>
          <p class="text-xs text-gray-500">
            Compulsory: {{ compulsoryList }}. Maximum {{ maxSubjects }} subjects. Choose
            every subject from the shared subject list; WAEC credits are A1–C6.
          </p>
        </div>

        <UFormField label="Aggregate (auto-calculated — not editable)" class="mt-3">
          <UInput :model-value="aggregatePreview || '—'" disabled class="w-full" />
        </UFormField>
        <UAlert
          v-if="formError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="formError"
        />
      </form>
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
          type="submit"
          form="exam-result-form"
          icon="i-lucide-save"
          label="Save result"
          :loading="saving"
        />
      </div>
    </template>
  </UModal>
</template>
