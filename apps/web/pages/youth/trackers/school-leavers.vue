<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import CandidateChecklistModal from '~/components/CandidateChecklistModal.vue'
import CandidateChecklistTemplateModal from '~/components/CandidateChecklistTemplateModal.vue'
import type { CandidateChecklistRow } from '~/types/youth-checklist'
import { COLLECTIONS } from '@afc/shared'
import type { ExamResultRow } from '~/types/exam'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()

const canCreateResult = computed(() => permissions.can(COLLECTIONS.examResults, 'create'))
const canUpdateResult = computed(() => permissions.can(COLLECTIONS.examResults, 'update'))
const canEditChecklist = computed(() =>
  permissions.can(COLLECTIONS.youthProfiles, 'update'),
)

interface SchoolLeaverRow {
  id: string
  person: string
  person_name: string | null
  branch: string | null
  branch_name: string | null
  education_level: string | null
  post_secondary_status: string | null
  post_secondary_level: string | null
  candidate_status: string | null
  secondary_class: string | null
  school_status: string
  school_status_label: string
  institution: string | null
  course_of_study: string | null
  waec_subjects?: string[]
  utme_subjects?: string[]
  results: ExamResultRow[]
  result_count: number
  result_status: 'recorded' | 'missing'
  has_result: boolean
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-school-leavers',
  async () => {
    const safe = async <T,>(load: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await load()
      } catch {
        return fallback
      }
    }
    const [students, checklists] = await Promise.all([
      api.get<{ data: SchoolLeaverRow[] }>('/api/youth/trackers/school-leavers'),
      safe(
        () =>
          api.get<{ data: CandidateChecklistRow[] }>('/api/youth/trackers/checklists'),
        { data: [] as CandidateChecklistRow[] },
      ),
    ])
    return {
      students: students.data ?? [],
      checklists: checklists.data ?? [],
    }
  },
)

const students = computed<SchoolLeaverRow[]>(() => data.value?.students ?? [])
const checklistRows = computed<CandidateChecklistRow[]>(
  () => data.value?.checklists ?? [],
)
const checklistByPerson = computed(
  () =>
    new Map(
      checklistRows.value.map((r: CandidateChecklistRow) => [String(r.person ?? ''), r]),
    ),
)
function checklistFor(row: SchoolLeaverRow): CandidateChecklistRow | undefined {
  return checklistByPerson.value.get(String(row.person ?? ''))
}
const checklistOpen = ref(false)
const checklistTemplateOpen = ref(false)
const checklistRow = ref<CandidateChecklistRow | null>(null)
function openChecklist(row: SchoolLeaverRow): void {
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
  if (data.value?.checklists) {
    data.value.checklists = data.value.checklists.map((r: CandidateChecklistRow) =>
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
const studentSearch = ref('')
const resultSubjects = (row: SchoolLeaverRow): string[] => {
  const fromResults = row.results.flatMap((result) =>
    (result.breakdown?.subjects ?? []).map((subject) => subject.subject),
  )
  return [
    ...new Set([
      ...fromResults,
      ...(row.waec_subjects ?? []),
      ...(row.utme_subjects ?? []),
    ]),
  ]
}
const filteredStudents = computed(() => {
  const q = studentSearch.value.trim().toLowerCase()
  return students.value.filter((row: SchoolLeaverRow) => {
    if (!q) return true
    const hay =
      `${row.person_name ?? ''} ${row.branch_name ?? ''} ${row.school_status_label} ${row.institution ?? ''} ${row.course_of_study ?? ''} ${resultSubjects(row).join(' ')}`.toLowerCase()
    return hay.includes(q)
  })
})
const candidateColumns: TableColumnDef<SchoolLeaverRow>[] = [
  { key: 'candidate', label: 'Candidate', value: (r) => r.person_name ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'status', label: 'School status', value: (r) => r.school_status_label },
  {
    key: 'result',
    label: 'Result status',
    value: (r) =>
      r.results
        .map((result) => `${result.exam} ${result.exam_year ?? ''} ${result.status}`)
        .join('; '),
  },
  { key: 'subjects', label: 'Subjects', value: (r) => resultSubjects(r).join('; ') },
  {
    key: 'checklist',
    label: 'Checklist',
    value: (r) => `${checklistFor(r)?.progress.percent ?? 0}%`,
  },
]
const { visibleKeys: candidateVisibleKeys, isVisible: candidateVisible } =
  useColumnVisibility('youth-school-leavers-candidates', candidateColumns)
const missingResultCount = computed(
  () => students.value.filter((row: SchoolLeaverRow) => !row.has_result).length,
)
const notice = ref('')
const actionError = ref('')

/* ---------------- result modal (WAEC/UTME, prefilled candidate) ---------------- */
const resultModalOpen = ref(false)
const resultEditing = ref<ExamResultRow | null>(null)
const resultLockedPerson = ref<{ id: string; name?: string | null } | null>(null)

function openRecordResult(row: SchoolLeaverRow): void {
  resultEditing.value = null
  resultLockedPerson.value = { id: row.person, name: row.person_name }
  resultModalOpen.value = true
}

function openEditResult(result: ExamResultRow): void {
  resultEditing.value = result
  resultLockedPerson.value = null
  resultModalOpen.value = true
}
</script>

<template>
  <div>
    <PageHeader
      title="School Leavers"
      description="School-leaver candidates from the church database (post-secondary awaiting result / processing admission), their WAEC/UTME result status and candidate checklist."
    >
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/school-leavers" />

    <UAlert
      v-if="error"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Could not load School Leavers data"
      :description="error.message"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />
    <UAlert
      v-if="actionError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Could not save"
      :description="actionError"
    />

    <UCard class="mb-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold">
            School-leaver candidates ({{ students.length }})
          </h2>
          <div class="flex flex-wrap items-center gap-2">
            <UBadge v-if="missingResultCount > 0" color="warning" variant="subtle">
              {{ missingResultCount }} result{{ missingResultCount === 1 ? '' : 's' }}
              missing
            </UBadge>
            <UButton
              v-if="canEditChecklist"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-list-checks"
              label="Edit checklist template"
              @click="checklistTemplateOpen = true"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              to="/youth/trackers/exams"
              icon="i-lucide-award"
              label="Open exams tracker"
            />
          </div>
        </div>
      </template>
      <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
        Source: church People profiles with Education level = Post Secondary or
        post-secondary status Awaiting result / Processing admission (plus completed
        secondary youth profiles). This is a filtered school-leaver list, not the entire
        church directory. Each row shows whether a WAEC/UTME result exists; Record result
        opens the exam form already tied to that candidate.
      </p>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <UInput
          v-model="studentSearch"
          icon="i-lucide-search"
          placeholder="Search school leaver, branch, status, school, subject…"
          aria-label="Search school-leaver candidates"
          class="max-w-md flex-1"
        />
        <ColumnVisibilityMenu
          v-model="candidateVisibleKeys"
          :columns="candidateColumns"
        />
      </div>
      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-6"
      >
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-gray-400" />
      </div>
      <p v-else-if="filteredStudents.length === 0" class="py-3 text-sm text-gray-500">
        No school-leaver candidates match. Candidates appear from People profiles where
        Education level is Post Secondary, or from youth profiles with a secondary
        candidate status / completed secondary class.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="candidateVisible('candidate')" class="px-2 py-1.5 font-medium">
                Candidate
              </th>
              <th v-if="candidateVisible('branch')" class="px-2 py-1.5 font-medium">
                Branch
              </th>
              <th v-if="candidateVisible('status')" class="px-2 py-1.5 font-medium">
                School status
              </th>
              <th v-if="candidateVisible('result')" class="px-2 py-1.5 font-medium">
                Result status
              </th>
              <th v-if="candidateVisible('subjects')" class="px-2 py-1.5 font-medium">
                Subjects
              </th>
              <th v-if="candidateVisible('checklist')" class="px-2 py-1.5 font-medium">
                Checklist
              </th>
              <th class="px-2 py-1.5 font-medium">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, i) in filteredStudents"
              :key="r.person"
              :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td v-if="candidateVisible('candidate')" class="px-2 py-2 font-medium">
                <NuxtLink
                  :to="`/people/${r.person}`"
                  class="text-gray-900 hover:text-primary-600 dark:text-white"
                >
                  {{ r.person_name ?? 'Unnamed' }}
                </NuxtLink>
                <p
                  v-if="r.institution || r.course_of_study"
                  class="text-xs text-gray-500"
                >
                  {{ [r.institution, r.course_of_study].filter(Boolean).join(' · ') }}
                </p>
              </td>
              <td
                v-if="candidateVisible('branch')"
                class="px-2 py-2 text-gray-600 dark:text-gray-300"
              >
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="candidateVisible('status')" class="px-2 py-2">
                <UBadge color="neutral" variant="subtle">
                  {{ r.school_status_label }}
                </UBadge>
              </td>
              <td v-if="candidateVisible('result')" class="px-2 py-2">
                <div class="flex flex-wrap items-center gap-1">
                  <UBadge :color="r.has_result ? 'success' : 'warning'" variant="subtle">
                    {{ r.has_result ? 'Result recorded' : 'Result missing' }}
                  </UBadge>
                  <UBadge
                    v-for="result in r.results"
                    :key="result.id"
                    color="info"
                    variant="subtle"
                  >
                    {{ examResultLabel(result) }}
                  </UBadge>
                </div>
              </td>
              <td
                v-if="candidateVisible('subjects')"
                class="max-w-xs px-2 py-2 text-xs text-gray-600 dark:text-gray-300"
              >
                {{ resultSubjects(r).join(', ') || '—' }}
              </td>
              <td v-if="candidateVisible('checklist')" class="px-2 py-2">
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
              <td class="px-2 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    v-if="!r.has_result && canCreateResult"
                    size="xs"
                    color="primary"
                    variant="soft"
                    icon="i-lucide-clipboard-plus"
                    label="Record result"
                    @click="openRecordResult(r)"
                  />
                  <UButton
                    v-else-if="r.has_result && canUpdateResult"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Edit result"
                    @click="openEditResult(r.results[0]!)"
                  />
                  <span v-else class="text-xs text-gray-400">View only</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
    <ExamResultModal
      v-model:open="resultModalOpen"
      :result="resultEditing"
      :locked-person="resultLockedPerson"
      @saved="refresh()"
    />
    <CandidateChecklistModal
      v-model:open="checklistOpen"
      :row="checklistRow"
      @updated="onChecklistUpdated"
    />
    <CandidateChecklistTemplateModal
      v-model:open="checklistTemplateOpen"
      @saved="refresh()"
    />
  </div>
</template>
