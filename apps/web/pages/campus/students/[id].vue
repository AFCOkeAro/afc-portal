<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import { COLLECTIONS, computeYearOnCampus } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

const id = computed(() => String(route.params.id ?? ''))

interface StudentDetail {
  id: string
  person?: string | null
  person_name?: string | null
  mentor_person?: string | null
  mentor_name?: string | null
  poc_person?: string | null
  poc_name?: string | null
  institution?: string | null
  institution_name?: string | null
  campus?: string | null
  campus_match_status?: string | null
  campus_match_note?: string | null
  course?: string | null
  level?: string | null
  admission_year?: number | null
  graduation_year?: number | null
  afcf_handshake_status?: string | null
  afcmf_linked?: boolean | null
  nysc_status?: string | null
  nysc_deployment?: string | null
  next_checkup_date?: string | null
  status: string
  notes?: string | null
  support_total?: number | null
}

interface SupportRow {
  id: string
  amount?: number | null
  term?: string | null
  source?: string | null
  status: string
  support_date?: string | null
}

const { data, pending, error, refresh } = await useAsyncData(
  'campus-student-detail',
  () => api.get<{ data: StudentDetail }>(`/api/campus/students/${id.value}`),
)

const support = await useAsyncData('campus-student-support', () =>
  api.get<{ data: SupportRow[] }>(`/api/campus/support`, {
    query: { student: id.value, limit: 100 },
  }),
)

const row = computed(() => data.value?.data ?? null)
const supportRows = computed(() => support.data.value?.data ?? [])

interface InstitutionDirectory {
  id: string
  name: string
  campuses: Array<{ id: string; name: string }>
}
const { data: institutionsResponse } = await useAsyncData(
  'campus-student-institutions',
  async () => {
    try {
      return await api.get<{ data: InstitutionDirectory[] }>('/api/campus/institutions')
    } catch {
      return { data: [] as InstitutionDirectory[] }
    }
  },
)
const institutions = computed<InstitutionDirectory[]>(
  () => institutionsResponse.value?.data ?? [],
)
const institutionOptions = computed(() =>
  institutions.value.map((entry: InstitutionDirectory) => ({
    label: entry.name,
    value: entry.id,
  })),
)
const campusOptions = computed(() => {
  const entry = institutions.value.find(
    (item: InstitutionDirectory) => item.id === form.institution,
  )
  const options = (entry?.campuses ?? []).map((campus: { id: string; name: string }) => ({
    label: campus.name,
    value: campus.name,
  }))
  if (
    form.campus &&
    !options.some(
      (option: { label: string; value: string }) => option.value === form.campus,
    )
  ) {
    options.unshift({ label: form.campus, value: form.campus })
  }
  return options
})
const yearOnCampus = computed(() =>
  computeYearOnCampus(
    row.value?.admission_year == null ? null : Number(row.value.admission_year),
  ),
)
const supportSearch = ref('')
const filteredSupportRows = computed(() => {
  const q = supportSearch.value.trim().toLowerCase()
  if (!q) return supportRows.value
  return supportRows.value.filter((item: SupportRow) =>
    `${item.term ?? ''} ${item.source ?? ''} ${item.status ?? ''} ${item.support_date ?? ''}`
      .toLowerCase()
      .includes(q),
  )
})
const supportColumns: TableColumnDef<SupportRow>[] = [
  { key: 'date', label: 'Date', value: (r) => r.support_date ?? '' },
  { key: 'amount', label: 'Amount', value: (r) => r.amount ?? '' },
  { key: 'term', label: 'Term', value: (r) => r.term ?? '' },
  { key: 'source', label: 'Source', value: (r) => r.source ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
]
const { visibleKeys: supportVisibleKeys, isVisible: supportVisible } =
  useColumnVisibility('campus-student-support', supportColumns)

const saving = ref(false)
const formError = ref<string | null>(null)
const savedNote = ref<string | null>(null)

const form = reactive({
  institution: '',
  campus: '',
  admission_year: '',
  level: '',
  graduation_year: '',
  mentor_person: '',
  poc_person: '',
  afcf_handshake_status: '',
  afcmf_linked: false,
  nysc_status: '',
  nysc_deployment: '',
  next_checkup_date: '',
  status: '',
  notes: '',
})

watch(
  row,
  (current: StudentDetail | null) => {
    if (!current) return
    form.institution = current.institution ?? ''
    form.campus = current.campus ?? ''
    form.admission_year =
      current.admission_year != null ? String(current.admission_year) : ''
    form.level = current.level ?? ''
    form.graduation_year =
      current.graduation_year != null ? String(current.graduation_year) : ''
    form.mentor_person = current.mentor_person ?? ''
    form.poc_person = current.poc_person ?? ''
    form.afcf_handshake_status = current.afcf_handshake_status ?? ''
    form.afcmf_linked = current.afcmf_linked ?? false
    form.nysc_status = current.nysc_status ?? ''
    form.nysc_deployment = current.nysc_deployment ?? ''
    form.next_checkup_date = current.next_checkup_date ?? ''
    form.status = current.status ?? ''
    form.notes = current.notes ?? ''
  },
  { immediate: true },
)

const optionItems = (values: string[]) => [
  { label: 'No change', value: '' },
  ...values.map((value) => ({ label: value.replace(/_/g, ' '), value })),
]
function withSelected(
  options: Array<{ label: string; value: string }>,
  id: string,
  label?: string | null,
) {
  if (!id || options.some((option) => option.value === id)) return options
  return [{ label: label || 'Selected person', value: id }, ...options]
}
const mentorOptions = computed(() =>
  withSelected(personOptions.value, form.mentor_person, row.value?.mentor_name),
)
const pocOptions = computed(() =>
  withSelected(personOptions.value, form.poc_person, row.value?.poc_name),
)

async function saveChanges() {
  saving.value = true
  formError.value = null
  savedNote.value = null
  try {
    const body: Record<string, unknown> = {}
    body.institution = form.institution || null
    body.campus = form.campus || null
    body.campus_match_status =
      form.institution && form.campus
        ? 'matched'
        : row.value?.campus_match_status === 'needs_call'
          ? 'needs_call'
          : 'unmatched'
    body.admission_year = form.admission_year === '' ? null : Number(form.admission_year)
    if (form.level) body.level = form.level
    if (form.graduation_year !== '') body.graduation_year = Number(form.graduation_year)
    body.mentor_person = form.mentor_person || null
    body.poc_person = form.poc_person || null
    if (form.afcf_handshake_status)
      body.afcf_handshake_status = form.afcf_handshake_status
    body.afcmf_linked = form.afcmf_linked
    if (form.nysc_status) body.nysc_status = form.nysc_status
    if (form.nysc_deployment !== '') body.nysc_deployment = form.nysc_deployment || null
    if (form.next_checkup_date !== '')
      body.next_checkup_date = form.next_checkup_date || null
    if (form.status) body.status = form.status
    if (form.notes !== '') body.notes = form.notes || null
    await api.patch(`/api/campus/students/${id.value}`, body)
    savedNote.value = 'Campus-care record updated.'
    await refresh()
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not update the record'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Student campus-care record"
      description="AFCF handshake, AFCMF link, support total, level progression, check-ups and NYSC deployment (US-C4, US-C5)."
    >
      <template #actions>
        <UButton
          to="/youth/trackers/undergraduate"
          color="neutral"
          variant="outline"
          icon="i-lucide-arrow-left"
          label="Back to higher education"
        />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/undergraduate" />

    <UAlert
      v-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      title="Could not load the student"
      :description="error.message"
    />

    <div v-else-if="pending" class="mt-8 flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="row">
      <UCard class="mt-4">
        <dl class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Course</dt>
            <dd class="mt-1 text-sm">{{ row.course ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Institution</dt>
            <dd class="mt-1 text-sm">
              {{ row.institution_name || row.institution || '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Campus</dt>
            <dd class="mt-1 text-sm">{{ row.campus || '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Level</dt>
            <dd class="mt-1 text-sm">{{ (row.level ?? '—').replace(/_/g, ' ') }}</dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Admission year</dt>
            <dd class="mt-1 text-sm">{{ row.admission_year ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Year on campus</dt>
            <dd class="mt-1 text-sm">{{ yearOnCampus ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Mentor</dt>
            <dd class="mt-1 text-sm">{{ row.mentor_name ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">POC</dt>
            <dd class="mt-1 text-sm">{{ row.poc_name ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">AFCF handshake</dt>
            <dd class="mt-1 text-sm">
              {{ (row.afcf_handshake_status ?? '—').replace(/_/g, ' ') }}
              {{ row.afcmf_linked ? '· AFCMF linked' : '' }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">
              Support total (disbursed)
            </dt>
            <dd class="mt-1 text-sm">
              {{ row.support_total == null ? 'Hidden for your role' : row.support_total }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">NYSC</dt>
            <dd class="mt-1 text-sm">
              {{ (row.nysc_status ?? '—').replace(/_/g, ' ') }}
              {{ row.nysc_deployment ? `· ${row.nysc_deployment}` : '' }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Next check-up</dt>
            <dd class="mt-1 text-sm">{{ row.next_checkup_date ?? '—' }}</dd>
          </div>
        </dl>
      </UCard>

      <PermissionGate :collection="COLLECTIONS.campusStudents" action="update">
        <UCard class="mt-4">
          <form class="grid gap-3 sm:grid-cols-2" @submit.prevent="saveChanges">
            <UFormField label="Institution">
              <USelect
                :model-value="form.institution"
                :items="institutionOptions"
                placeholder="Choose institution…"
                class="w-full"
                @update:model-value="
                  (value: string) => {
                    form.institution = value
                    form.campus = ''
                  }
                "
              />
            </UFormField>
            <UFormField label="Campus">
              <USelect
                v-model="form.campus"
                :items="campusOptions"
                placeholder="Choose campus…"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Admission year">
              <UInput
                v-model="form.admission_year"
                inputmode="numeric"
                placeholder="e.g. 2024"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Year on campus (computed)">
              <UInput
                :model-value="
                  form.admission_year
                    ? (computeYearOnCampus(Number(form.admission_year)) ?? '')
                    : ''
                "
                disabled
                class="w-full"
              />
            </UFormField>
            <UFormField label="Level (never regresses)">
              <USelect
                v-model="form.level"
                :items="
                  optionItems([
                    'freshman',
                    'sophomore',
                    'junior',
                    'senior',
                    'final_year',
                    'graduated',
                    'other',
                  ])
                "
                class="w-full"
              />
            </UFormField>
            <UFormField label="Graduation year">
              <UInput
                v-model="form.graduation_year"
                inputmode="numeric"
                placeholder="e.g. 2027"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Mentor (paired)">
              <EntitySelect
                v-model="form.mentor_person"
                :items="mentorOptions"
                placeholder="Search person…"
                :loading="personPending"
                server-search
                class="w-full"
                aria-label="Mentor pairing"
                @update:search-term="onPersonSearch"
              />
            </UFormField>
            <UFormField label="POC (paired)">
              <EntitySelect
                v-model="form.poc_person"
                :items="pocOptions"
                placeholder="Search person…"
                :loading="personPending"
                server-search
                class="w-full"
                aria-label="POC pairing"
                @update:search-term="onPersonSearch"
              />
            </UFormField>
            <UFormField label="AFCF handshake">
              <USelect
                v-model="form.afcf_handshake_status"
                :items="
                  optionItems([
                    'not_contacted',
                    'contacted',
                    'connected',
                    'active',
                    'declined',
                  ])
                "
                class="w-full"
              />
            </UFormField>
            <UFormField label="NYSC status (graph-validated)">
              <USelect
                v-model="form.nysc_status"
                :items="
                  optionItems([
                    'not_deployed',
                    'waiting_callup',
                    'deployed',
                    'serving',
                    'completed',
                    'exempt',
                  ])
                "
                class="w-full"
              />
            </UFormField>
            <UFormField label="NYSC deployment">
              <UInput
                v-model="form.nysc_deployment"
                placeholder="State / camp / PPA"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Next check-up date">
              <UInput v-model="form.next_checkup_date" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Status">
              <USelect
                v-model="form.status"
                :items="optionItems(['active', 'inactive', 'graduated'])"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Check-up notes" class="sm:col-span-2">
              <UInput v-model="form.notes" class="w-full" />
            </UFormField>
            <div class="flex items-center gap-2 sm:col-span-2">
              <UButton type="submit" label="Save changes" :loading="saving" />
              <UAlert
                v-if="savedNote"
                color="success"
                variant="subtle"
                :title="savedNote"
              />
            </div>
            <UAlert
              v-if="formError"
              class="sm:col-span-2"
              color="error"
              variant="subtle"
              title="Could not update the record"
              :description="formError"
            />
          </form>
        </UCard>
      </PermissionGate>

      <UCard class="mt-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Financial support</h2>
            <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
              proposed → approved → disbursed. Amounts stay hidden outside the coordinator
              read set.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UInput
              v-model="supportSearch"
              size="sm"
              icon="i-lucide-search"
              placeholder="Filter support…"
              aria-label="Filter financial support"
              class="w-48"
            />
            <ColumnVisibilityMenu
              v-model="supportVisibleKeys"
              :columns="supportColumns"
            />
          </div>
        </div>
        <div v-if="filteredSupportRows.length === 0" class="mt-3 text-sm text-gray-500">
          No support records match for this student.
        </div>
        <div v-else class="mt-3 overflow-x-auto">
          <table
            v-table-standard
            class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
          >
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th v-if="supportVisible('date')" class="px-3 py-2 font-medium">Date</th>
                <th v-if="supportVisible('amount')" class="px-3 py-2 font-medium">
                  Amount
                </th>
                <th v-if="supportVisible('term')" class="px-3 py-2 font-medium">Term</th>
                <th v-if="supportVisible('source')" class="px-3 py-2 font-medium">
                  Source
                </th>
                <th v-if="supportVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="item in filteredSupportRows" :key="item.id">
                <td v-if="supportVisible('date')" class="px-3 py-3">
                  {{ item.support_date ?? '—' }}
                </td>
                <td v-if="supportVisible('amount')" class="px-3 py-3">
                  {{ item.amount ?? 'Hidden' }}
                </td>
                <td v-if="supportVisible('term')" class="px-3 py-3">
                  {{ item.term ?? '—' }}
                </td>
                <td v-if="supportVisible('source')" class="px-3 py-3">
                  {{ item.source ?? '—' }}
                </td>
                <td v-if="supportVisible('status')" class="px-3 py-3">
                  {{ item.status }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>
  </div>
</template>
