<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import { AFCF_JAMBITES_URL } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface AdmissionRow {
  id: string
  person_id: string | null
  person_name: string | null
  exam: string
  exam_year: number | null
  status: string
  institution: string | null
  course: string | null
  aggregate: string | null
  credits: number
  english_credit: boolean
  maths_credit: boolean
  five_credits: boolean
  afcf_url: string
}

interface CandidateOption {
  id: string
  name: string
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-trackers-admissions',
  () =>
    api.get<{ data: AdmissionRow[]; candidates: CandidateOption[] }>(
      '/api/youth/trackers/admissions',
    ),
)
const rows = computed<AdmissionRow[]>(() => data.value?.data ?? [])
const candidates = computed<CandidateOption[]>(() => data.value?.candidates ?? [])
const candidateOptions = computed(() =>
  candidates.value.map((candidate: CandidateOption) => ({
    label: candidate.name,
    value: candidate.id,
  })),
)

const search = ref('')
const statusFilter = ref('all')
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

const filtered = computed<AdmissionRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: AdmissionRow) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false
    if (yearFilter.value !== 'all' && String(r.exam_year ?? '') !== yearFilter.value)
      return false
    if (q) {
      const hay =
        `${r.person_name ?? ''} ${r.institution ?? ''} ${r.course ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const columns: TableColumnDef<AdmissionRow>[] = [
  { key: 'person', label: 'Candidate', value: (r) => r.person_name ?? '' },
  {
    key: 'credits',
    label: 'WAEC credits',
    value: (r) =>
      `${r.credits} credits · Eng:${r.english_credit ? 'yes' : 'no'} · Maths:${r.maths_credit ? 'yes' : 'no'} · 5+:${r.five_credits ? 'yes' : 'no'}`,
  },
  { key: 'institution', label: 'Institution', value: (r) => r.institution ?? '' },
  { key: 'course', label: 'Course', value: (r) => r.course ?? '' },
  { key: 'year', label: 'Year', value: (r) => r.exam_year ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-admissions',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<AdmissionRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-admissions-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: AdmissionRow) =>
      cols.map((c: TableColumnDef<AdmissionRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const showForm = ref(false)
const formPerson = ref('')
const formYear = ref(String(new Date().getFullYear()))
const formInstitution = ref('')
const formCourse = ref('')
const formStatus = ref('admitted')
const saving = ref(false)
const formError = ref('')

function openCreate(): void {
  formPerson.value = ''
  formYear.value = String(new Date().getFullYear())
  formInstitution.value = ''
  formCourse.value = ''
  formStatus.value = 'admitted'
  formError.value = ''
  showForm.value = true
}

async function saveAdmission(): Promise<void> {
  formError.value = ''
  if (!formPerson.value) {
    formError.value = 'Choose the candidate (person) first.'
    return
  }
  if (formInstitution.value.trim() === '' || formCourse.value.trim() === '') {
    formError.value = 'Institution and course are required for an admission record.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/campus/results', {
      person: formPerson.value,
      exam: 'admission',
      exam_year: Number(formYear.value),
      status: formStatus.value,
      institution: formInstitution.value.trim(),
      course: formCourse.value.trim(),
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save this admission'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Admission tracker"
      description="WAEC credit mapping against institution/course choices and the AFCF Jambites handshake. Only candidates with WAEC/UTME results are shown."
    >
      <template #actions>
        <UButton
          :to="AFCF_JAMBITES_URL"
          target="_blank"
          external
          color="neutral"
          variant="outline"
          icon="i-lucide-external-link"
          label="AFCF Jambites portal"
        />
        <UButton icon="i-lucide-plus" label="Record admission" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/admissions" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the admission tracker"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search candidate, institution, course…"
          aria-label="Search admissions"
        />
        <USelect
          v-model="statusFilter"
          :items="[
            { label: 'Any status', value: 'all' },
            { label: 'Admitted', value: 'admitted' },
            { label: 'Not admitted', value: 'not_admitted' },
            { label: 'Pending', value: 'pending' },
          ]"
          aria-label="Filter by status"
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
        No admission records yet for WAEC/UTME candidates. Record an admission with the
        institution and course to map the candidate’s WAEC credits; continue the handshake
        at the AFCF Jambites portal.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">Candidate</th>
              <th v-if="isVisible('credits')" class="px-3 py-2 font-medium">
                WAEC credit mapping
              </th>
              <th v-if="isVisible('institution')" class="px-3 py-2 font-medium">
                Institution
              </th>
              <th v-if="isVisible('course')" class="px-3 py-2 font-medium">Course</th>
              <th v-if="isVisible('year')" class="px-3 py-2 font-medium">Year</th>
              <th v-if="isVisible('status')" class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 font-medium">AFCF handshake</th>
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
              <td v-if="isVisible('credits')" class="px-3 py-2">
                <span class="flex flex-wrap items-center gap-1 text-xs">
                  <UBadge color="neutral" variant="subtle"
                    >{{ r.credits }} credits</UBadge
                  >
                  <UBadge
                    :color="r.english_credit ? 'success' : 'neutral'"
                    variant="subtle"
                  >
                    English
                  </UBadge>
                  <UBadge
                    :color="r.maths_credit ? 'success' : 'neutral'"
                    variant="subtle"
                  >
                    Maths
                  </UBadge>
                  <UBadge
                    :color="r.five_credits ? 'success' : 'warning'"
                    variant="subtle"
                  >
                    {{ r.five_credits ? '5 credits ✓' : 'Below 5-credit rule' }}
                  </UBadge>
                </span>
              </td>
              <td v-if="isVisible('institution')" class="px-3 py-2">
                {{ r.institution ?? '—' }}
              </td>
              <td v-if="isVisible('course')" class="px-3 py-2">{{ r.course ?? '—' }}</td>
              <td v-if="isVisible('year')" class="px-3 py-2">{{ r.exam_year ?? '—' }}</td>
              <td v-if="isVisible('status')" class="px-3 py-2">
                <UBadge
                  :color="
                    r.status === 'admitted'
                      ? 'success'
                      : r.status === 'not_admitted'
                        ? 'error'
                        : 'neutral'
                  "
                  variant="subtle"
                >
                  {{ r.status.replace('_', ' ') }}
                </UBadge>
              </td>
              <td class="px-3 py-2">
                <UButton
                  :to="r.afcf_url || AFCF_JAMBITES_URL"
                  target="_blank"
                  external
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-external-link"
                  label="Open Jambites"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      title="Record admission"
      description="Map the candidate's WAEC credits to the institution and course they were admitted to."
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Candidate (person)" class="sm:col-span-2">
            <EntitySelect
              v-model="formPerson"
              :items="candidateOptions"
              placeholder="Search a WAEC/UTME candidate…"
              class="w-full"
              empty-text="No WAEC/UTME candidates found."
            />
          </UFormField>
          <UFormField label="Institution">
            <UInput
              v-model="formInstitution"
              placeholder="e.g. University of Lagos"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Course">
            <UInput
              v-model="formCourse"
              placeholder="e.g. Computer Science"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Year">
            <UInput
              v-model="formYear"
              type="number"
              min="2000"
              max="2100"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Status">
            <USelect
              v-model="formStatus"
              :items="[
                { label: 'Admitted', value: 'admitted' },
                { label: 'Not admitted', value: 'not_admitted' },
                { label: 'Pending', value: 'pending' },
              ]"
              class="w-full"
            />
          </UFormField>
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
            label="Save admission"
            :loading="saving"
            @click="saveAdmission"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
