<script setup lang="ts">
import type { PersonDetail } from '~/types/portal'

interface CampusStudentInitial {
  person?: string | null
  person_name?: string | null
  branch?: string | null
  course?: string | null
  level?: string | null
  admission_year?: number | string | null
  graduation_year?: number | string | null
  status?: string | null
  nysc_status?: string | null
}

const props = withDefaults(
  defineProps<{
    open: boolean
    initial?: CampusStudentInitial | null
    lockPerson?: boolean
  }>(),
  { initial: null, lockPerson: false },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: []
}>()

const api = useApi()
const { branchOptions, branchesPending } = useBranchOptions()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

const showForm = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
})

const saving = ref(false)
const formError = ref('')
const personLabel = ref('')
const personLoading = ref(false)

const form = ref({
  person: '',
  branch: '',
  course: '',
  level: 'freshman',
  admission_year: '',
  graduation_year: '',
  status: 'active',
  nysc_status: 'not_deployed',
  notes: '',
})

const levelOptions = [
  { label: 'Freshman (100L)', value: 'freshman' },
  { label: 'Sophomore (200L)', value: 'sophomore' },
  { label: 'Junior (300L)', value: 'junior' },
  { label: 'Senior (400L)', value: 'senior' },
  { label: 'Final year', value: 'final_year' },
  { label: 'Graduated', value: 'graduated' },
  { label: 'Other', value: 'other' },
]
const statusOptions = [
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
  { label: 'Graduated', value: 'graduated' },
]
const nyscOptions = [
  { label: 'Not deployed', value: 'not_deployed' },
  { label: 'Awaiting NYSC call-up', value: 'waiting_callup' },
  { label: 'Deployed', value: 'deployed' },
  { label: 'Serving the nation', value: 'serving' },
  { label: 'Completed one-year service', value: 'completed' },
  { label: 'Exempt', value: 'exempt' },
]
const allowedNysc = new Set(nyscOptions.map((o) => o.value))

const personLocked = computed(() => props.lockPerson || Boolean(props.initial?.person))

function normalizeNysc(value: unknown): string {
  const raw = String(value ?? '')
  return allowedNysc.has(raw) ? raw : 'not_deployed'
}

function levelFromPerson(value: unknown): string {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase()
  if (raw === '100' || raw === 'freshman') return 'freshman'
  if (raw === '200' || raw === 'sophomore') return 'sophomore'
  if (raw === '300' || raw === 'junior') return 'junior'
  if (raw === '400' || raw === 'senior') return 'senior'
  if (raw === '500' || raw === '600' || raw === 'final_year' || raw === 'final year')
    return 'final_year'
  return 'other'
}

function nyscFromPerson(value: unknown): string {
  switch (String(value ?? '').trim()) {
    case 'nysc_awaiting':
      return 'waiting_callup'
    case 'nysc_serving':
      return 'serving'
    case 'graduated':
      return 'not_deployed'
    default:
      return 'not_deployed'
  }
}

function seed(): void {
  const initial = props.initial
  formError.value = ''
  personLabel.value = initial?.person_name ?? ''
  form.value = {
    person: initial?.person ?? '',
    branch: initial?.branch ?? '',
    course: initial?.course ?? '',
    level: initial?.level ?? 'freshman',
    admission_year:
      initial?.admission_year != null && initial.admission_year !== ''
        ? String(initial.admission_year)
        : '',
    graduation_year:
      initial?.graduation_year != null && initial.graduation_year !== ''
        ? String(initial.graduation_year)
        : '',
    status: initial?.status ?? 'active',
    nysc_status: normalizeNysc(initial?.nysc_status ?? 'not_deployed'),
    notes: '',
  }
  if (initial?.person && !initial?.branch) void loadPerson(initial.person)
}

function onPersonPicked(value: string | string[] | undefined): void {
  if (typeof value === 'string' && value) void loadPerson(value)
}

async function loadPerson(personId: string): Promise<void> {
  if (!personId) return
  personLoading.value = true
  try {
    const detail = await api.get<PersonDetail>(`/api/people/${personId}`)
    personLabel.value =
      detail.preferred_name ||
      [detail.first_name, detail.last_name].filter(Boolean).join(' ') ||
      personId
    if (detail.branch) form.value.branch = String(detail.branch)
    if (!form.value.course && detail.course_of_study)
      form.value.course = detail.course_of_study
    if (detail.education_level === 'post_tertiary') {
      form.value.level = 'graduated'
      form.value.status = 'graduated'
      form.value.nysc_status = nyscFromPerson(detail.post_tertiary_status)
      if (detail.graduation_year != null && !form.value.graduation_year)
        form.value.graduation_year = String(detail.graduation_year)
    } else if (detail.education_level === 'undergraduate') {
      form.value.level = levelFromPerson(detail.undergraduate_level)
      if (detail.admission_year != null && !form.value.admission_year)
        form.value.admission_year = String(detail.admission_year)
      if (detail.graduation_year != null && !form.value.graduation_year)
        form.value.graduation_year = String(detail.graduation_year)
    }
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not load that person'
  } finally {
    personLoading.value = false
  }
}

watch(
  () => props.open,
  (open: boolean) => {
    if (open) seed()
  },
  { immediate: true },
)

async function save(): Promise<void> {
  formError.value = ''
  if (!form.value.person) {
    formError.value = 'Choose the person for this campus-care record.'
    return
  }
  if (!form.value.branch) {
    formError.value = 'Choose a branch — a student with no branch has no scope.'
    return
  }
  if (
    form.value.admission_year &&
    form.value.graduation_year &&
    Number(form.value.admission_year) > Number(form.value.graduation_year)
  ) {
    formError.value = 'Graduation year cannot precede admission year.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/campus/students', {
      person: form.value.person,
      branch: form.value.branch,
      course: form.value.course.trim() || null,
      level: form.value.level,
      admission_year: form.value.admission_year
        ? Number(form.value.admission_year)
        : null,
      graduation_year: form.value.graduation_year
        ? Number(form.value.graduation_year)
        : null,
      status: form.value.status,
      nysc_status: normalizeNysc(form.value.nysc_status),
      notes: form.value.notes.trim() || null,
    })
    emit('saved')
    emit('update:open', false)
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not create the campus-care record'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="showForm"
    title="Create campus-care record"
    description="This creates a campus_students record linked to the selected person. It is what makes check-ins, contact logs, AFCMF/NYSC updates and progression available."
    :dismissible="false"
  >
    <template #body>
      <form id="campus-student-form" class="space-y-4" @submit.prevent="save">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Person" class="sm:col-span-2" required>
            <UInput
              v-if="personLocked"
              :model-value="personLabel || form.person"
              disabled
              class="w-full"
            />
            <EntitySelect
              v-else
              v-model="form.person"
              :items="personOptions"
              placeholder="Type a name to search…"
              :loading="personPending || personLoading"
              server-search
              class="w-full"
              @update:search-term="onPersonSearch"
              @update:model-value="onPersonPicked"
            />
          </UFormField>
          <UFormField label="Branch" required>
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              placeholder="Select branch…"
              :loading="branchesPending"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Level">
            <USelect v-model="form.level" :items="levelOptions" class="w-full" />
          </UFormField>
          <UFormField label="Course">
            <UInput v-model="form.course" class="w-full" />
          </UFormField>
          <UFormField label="Status">
            <USelect v-model="form.status" :items="statusOptions" class="w-full" />
          </UFormField>
          <UFormField label="Admission year">
            <UInput v-model="form.admission_year" type="number" class="w-full" />
          </UFormField>
          <UFormField label="Graduation year">
            <UInput v-model="form.graduation_year" type="number" class="w-full" />
          </UFormField>
          <UFormField label="NYSC stage">
            <USelect v-model="form.nysc_status" :items="nyscOptions" class="w-full" />
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2">
            <UInput v-model="form.notes" class="w-full" />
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
          form="campus-student-form"
          icon="i-lucide-save"
          label="Create record"
          :loading="saving"
          :disabled="!form.person || personLoading"
        />
      </div>
    </template>
  </UModal>
</template>
