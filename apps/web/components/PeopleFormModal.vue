<script setup lang="ts">
import {
  EDUCATION_LEVELS,
  EDUCATION_LEVEL_LABELS,
  LIFE_STATUSES,
  LIFE_STATUS_LABELS,
  MARITAL_STATUSES,
  MARITAL_STATUS_LABELS,
  MEMBER_ORIGINS,
  MEMBER_ORIGIN_LABELS,
  NIGERIAN_INSTITUTIONS,
  POST_SECONDARY_LEVELS,
  POST_SECONDARY_LEVEL_LABELS,
  POST_SECONDARY_STATUSES,
  POST_SECONDARY_STATUS_LABELS,
  POST_TERTIARY_STATUSES,
  POST_TERTIARY_STATUS_LABELS,
  PRIMARY_LEVELS,
  PRIMARY_LEVEL_LABELS,
  SECONDARY_DEPARTMENTS,
  SECONDARY_LEVELS,
  SECONDARY_LEVEL_LABELS,
  SECONDARY_DEPARTMENT_LABELS,
  UNDERGRADUATE_LEVELS,
  personFormSchema,
  type PersonFormInput,
} from '@afc/shared'
import type { BranchSummary, PersonRow } from '~/types/portal'

const props = defineProps<{
  open: boolean
  person?: PersonRow | null
  branches: BranchSummary[]
  showDob?: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: []
}>()

const api = useApi()
const saving = ref(false)
const formError = ref('')
const savedNotice = ref('')
const fieldErrors = ref<Record<string, string>>({})
const {
  personOptions: guardianOptions,
  personPending: guardianPending,
  onPersonSearch: onGuardianSearch,
} = usePersonSearch({ query: { eligible_guardian: '1' } })
const currentGuardianOption = ref<{ label: string; value: string } | null>(null)
const guardianItems = computed(() => {
  const items = guardianOptions.value.filter(
    (option) => option.value !== props.person?.id,
  )
  if (
    currentGuardianOption.value &&
    !items.some((option) => option.value === currentGuardianOption.value?.value)
  ) {
    items.unshift(currentGuardianOption.value)
  }
  return items
})
async function loadGuardianOption(id: string): Promise<void> {
  if (!id) {
    currentGuardianOption.value = null
    return
  }
  if (currentGuardianOption.value?.value === id) return
  try {
    const person = await api.get<PersonRow>(`/api/people/${id}`)
    const name =
      [person.last_name, person.preferred_name || person.first_name]
        .filter(Boolean)
        .join(' ') || 'Guardian'
    const suffix = [person.branch_name, person.phone].filter(Boolean).join(' · ')
    currentGuardianOption.value = {
      label: suffix ? `${name} — ${suffix}` : name,
      value: id,
    }
  } catch {
    currentGuardianOption.value = { label: `Guardian ${id}`, value: id }
  }
}

const empty = (): PersonFormInput & { music_profile: Record<string, string> } => ({
  title: '',
  suffix: '',
  first_name: '',
  last_name: '',
  weca_id: '',
  life_status: 'active',
  christian_experience: '',
  salvation_when: '',
  sanctification_when: '',
  holy_ghost_baptism_when: '',
  water_baptism_when: '',
  water_baptism_date: '',
  water_baptism_note: '',
  music_profile: {},
  preferred_name: '',
  other_names: '',
  gender: undefined,
  date_of_birth: '',
  phone: '',
  email: '',
  address: '',
  // Never pre-select a branch: a blank record must stay blank so saving
  // cannot silently assign the first branch in the list.
  branch: '',
  membership_status: 'member',
  member_since: '',
  guardian: '',
  consent_data: false,
  consent_media: false,
  marital_status: undefined,
  occupation: '',
  years_experience: undefined,
  education_level: undefined,
  primary_level: undefined,
  secondary_level: undefined,
  secondary_department: undefined,
  post_secondary_status: undefined,
  post_secondary_level: undefined,
  undergraduate_level: undefined,
  admission_year: undefined,
  course_of_study: '',
  institution: '',
  graduation_year: undefined,
  post_tertiary_status: undefined,
  alternate_phone: '',
  address_house_number: '',
  address_street: '',
  address_bus_stop: '',
  address_landmark: '',
  address_lga: '',
  address_city: '',
  address_state: '',
  address_country: 'Nigeria',
  address_latitude: undefined,
  address_longitude: undefined,
  member_origin: 'member',
  other_area: '',
  other_branch: '',
})

const form = reactive<PersonFormInput>(empty())

// Apostolic Faith Church collects two genders only. No "Unspecified" / "Prefer not to say".
const genderOptions = [
  { label: 'Female', value: 'female' },
  { label: 'Male', value: 'male' },
]
const lifeStatusOptions = LIFE_STATUSES.map((value) => ({
  label: LIFE_STATUS_LABELS[value],
  value,
}))

const maritalOptions = MARITAL_STATUSES.map((value) => ({
  label: MARITAL_STATUS_LABELS[value],
  value,
}))
const educationOptions = EDUCATION_LEVELS.map((value) => ({
  label: EDUCATION_LEVEL_LABELS[value],
  value,
}))
const memberOriginOptions = MEMBER_ORIGINS.map((value) => ({
  label: MEMBER_ORIGIN_LABELS[value],
  value,
}))
const primaryLevelOptions = PRIMARY_LEVELS.map((value) => ({
  label: PRIMARY_LEVEL_LABELS[value],
  value,
}))
const secondaryLevelOptions = SECONDARY_LEVELS.map((value) => ({
  label: SECONDARY_LEVEL_LABELS[value],
  value,
}))
const secondaryDepartmentOptions = SECONDARY_DEPARTMENTS.map((value) => ({
  label: SECONDARY_DEPARTMENT_LABELS[value],
  value,
}))
const postSecondaryOptions = POST_SECONDARY_STATUSES.map((value) => ({
  label: POST_SECONDARY_STATUS_LABELS[value],
  value,
}))
const postSecondaryLevelOptions = POST_SECONDARY_LEVELS.map((value) => ({
  label: POST_SECONDARY_LEVEL_LABELS[value],
  value,
}))
const postTertiaryOptions = POST_TERTIARY_STATUSES.map((value) => ({
  label: POST_TERTIARY_STATUS_LABELS[value],
  value,
}))
const undergraduateOptions = UNDERGRADUATE_LEVELS.map((value) => ({
  label: `Level ${value}`,
  value,
}))
const institutionOptions = NIGERIAN_INSTITUTIONS.map((value) => ({
  label: value,
  value,
}))

const membershipOptions = [
  { label: 'Member', value: 'member' },
  { label: 'Regular attendee', value: 'regular_attendee' },
  { label: 'Visitor', value: 'visitor' },
  { label: 'Youth', value: 'youth' },
  { label: 'Child', value: 'child' },
  { label: 'Staff', value: 'staff' },
  { label: 'Inactive', value: 'inactive' },
]

const branchOptions = computed(() =>
  props.branches.map((branch) => ({ label: branch.name, value: branch.id })),
)

const isChorister = computed(() => {
  const person = props.person as
    | (PersonRow & {
        departments?: Array<{ name?: string | null }>
        department_names?: string[]
      })
    | null
    | undefined
  if (!person) return false
  const names = [
    ...(person.departments ?? []).map((dept) => String(dept.name ?? '')),
    ...(person.department_names ?? []).map((name) => String(name ?? '')),
  ]
  return names.some((name) => /chorister/i.test(name))
})
const isMinor = computed(() => {
  if (!form.date_of_birth) return false
  const born = new Date(`${form.date_of_birth}T00:00:00Z`)
  if (Number.isNaN(born.getTime())) return false
  const now = new Date()
  const cutoff = new Date(
    Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()),
  )
  return born > cutoff
})
const hasSpiritualHistory = computed(() =>
  Boolean(
    form.salvation_when ||
    form.sanctification_when ||
    form.holy_ghost_baptism_when ||
    form.water_baptism_when ||
    form.christian_experience,
  ),
)
const hasEmploymentEducation = computed(() =>
  Boolean(
    form.occupation ||
    form.education_level ||
    form.years_experience ||
    form.course_of_study ||
    form.institution,
  ),
)
const hasAddressDetails = computed(() =>
  Boolean(
    form.address_house_number ||
    form.address_street ||
    form.address_bus_stop ||
    form.address_landmark ||
    form.address_lga ||
    form.address_city ||
    form.address_state,
  ),
)

watch(
  () => props.open,
  (open: boolean) => {
    if (!open) return
    formError.value = ''
    savedNotice.value = ''
    fieldErrors.value = {}
    Object.assign(form, empty())
    const person = props.person
    if (person) {
      Object.assign(form, {
        title: person.title ?? '',
        suffix: person.suffix ?? '',
        weca_id: person.weca_id ?? '',
        life_status: (person.life_status ?? 'active') as never,
        christian_experience: person.christian_experience ?? '',
        salvation_when: person.salvation_when ?? '',
        sanctification_when: person.sanctification_when ?? '',
        holy_ghost_baptism_when: person.holy_ghost_baptism_when ?? '',
        water_baptism_when: person.water_baptism_when ?? person.water_baptism_date ?? '',
        water_baptism_date: person.water_baptism_date ?? '',
        water_baptism_note: person.water_baptism_note ?? '',
        music_profile: Object.fromEntries(
          Object.entries(person.music_profile ?? {}).map(([key, value]) => [
            key,
            value == null ? '' : String(value),
          ]),
        ),
        first_name: person.first_name,
        last_name: person.last_name,
        preferred_name: person.preferred_name ?? '',
        other_names: person.other_names ?? '',
        // Legacy rows can carry `unspecified`; surface an empty choice rather
        // than a value the form no longer offers.
        gender: person.gender === 'unspecified' ? undefined : person.gender,
        date_of_birth: person.date_of_birth ?? '',
        phone: person.phone ?? '',
        email: person.email ?? '',
        address: person.address ?? '',
        // Never pre-select a branch on edit either: a blank branch must
        // render the "Select branch…" placeholder, not the first option.
        branch: person.branch ?? '',
        membership_status: person.membership_status,
        member_since: person.member_since ?? '',
        guardian: person.guardian ?? '',
        consent_data: person.consent_data,
        consent_media: person.consent_media,
        marital_status: (person.marital_status ?? undefined) as never,
        occupation: person.occupation ?? '',
        years_experience: person.years_experience ?? undefined,
        education_level: (person.education_level ?? undefined) as never,
        primary_level: (person.primary_level ?? undefined) as never,
        secondary_level: (person.secondary_level ?? undefined) as never,
        secondary_department: (person.secondary_department ?? undefined) as never,
        post_secondary_status: (person.post_secondary_status ?? undefined) as never,
        post_secondary_level: (person.post_secondary_level ?? undefined) as never,
        undergraduate_level: (person.undergraduate_level ?? undefined) as never,
        admission_year: person.admission_year ?? undefined,
        course_of_study: person.course_of_study ?? '',
        institution: person.institution ?? '',
        graduation_year: person.graduation_year ?? undefined,
        post_tertiary_status: (person.post_tertiary_status ?? undefined) as never,
        alternate_phone: person.alternate_phone ?? '',
        address_house_number: person.address_house_number ?? '',
        address_street: person.address_street ?? '',
        address_bus_stop: person.address_bus_stop ?? '',
        address_landmark: person.address_landmark ?? '',
        address_lga: person.address_lga ?? '',
        address_city: person.address_city ?? '',
        address_state: person.address_state ?? '',
        address_country: person.address_country ?? 'Nigeria',
        address_latitude: person.address_latitude
          ? Number(person.address_latitude)
          : undefined,
        address_longitude: person.address_longitude
          ? Number(person.address_longitude)
          : undefined,
        member_origin: (person.member_origin ?? 'member') as never,
        other_area: person.other_area ?? '',
        other_branch: person.other_branch ?? '',
      })
    }
  },
  { immediate: true },
)

watch(
  () => [props.open, form.guardian] as const,
  ([open, guardian]: readonly [boolean, string | undefined]) => {
    if (!open) return
    if (guardian) void loadGuardianOption(String(guardian))
    else currentGuardianOption.value = null
  },
  { immediate: true },
)

function close(): void {
  emit('update:open', false)
}

function clearForNextPerson(): void {
  const context = {
    branch: form.branch,
    membership_status: form.membership_status,
    consent_data: form.consent_data,
    consent_media: form.consent_media,
  }
  Object.assign(form, { ...empty(), ...context })
}

async function submit(keepOpen = false): Promise<void> {
  formError.value = ''
  fieldErrors.value = {}
  if (!props.showDob) form.date_of_birth = ''
  if (!isChorister.value) form.music_profile = {}
  const parsed = personFormSchema.safeParse(form)
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join('.')
      if (key && !errors[key]) errors[key] = issue.message
    }
    fieldErrors.value = errors
    return
  }

  saving.value = true
  try {
    if (props.person) {
      await api.patch(`/api/people/${props.person.id}`, parsed.data)
    } else {
      await api.post('/api/people', parsed.data)
      if (keepOpen) {
        emit('saved')
        fieldErrors.value = {}
        savedNotice.value =
          'Person saved. Add another with the same branch, membership and consent settings.'
        clearForNextPerson()
        return
      }
    }
    emit('saved')
    close()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    formError.value = error.message ?? 'Could not save that person'
    fieldErrors.value = error.fields ?? {}
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :dismissible="false"
    :open="open"
    :title="person ? 'Edit person' : 'Add person'"
    description="The branch controls who can see this record."
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form id="people-form" class="space-y-4" novalidate @submit.prevent="submit">
        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <UAlert
          v-if="savedNotice"
          color="success"
          variant="subtle"
          :title="savedNotice"
        />

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="First name" required :error="fieldErrors.first_name">
            <UInput v-model="form.first_name" class="w-full" />
          </UFormField>
          <UFormField label="Last name" required :error="fieldErrors.last_name">
            <UInput v-model="form.last_name" class="w-full" />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <UFormField label="Title" :error="fieldErrors.title">
            <UInput v-model="form.title" class="w-full" placeholder="Mr / Mrs / Pastor" />
          </UFormField>
          <UFormField label="Suffix" :error="fieldErrors.suffix">
            <UInput v-model="form.suffix" class="w-full" placeholder="Jnr / Snr" />
          </UFormField>
          <UFormField label="WECA ID" :error="fieldErrors.weca_id">
            <UInput v-model="form.weca_id" class="w-full" />
          </UFormField>
          <UFormField label="Life status" :error="fieldErrors.life_status">
            <USelect
              v-model="form.life_status"
              :items="lifeStatusOptions"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Preferred name" :error="fieldErrors.preferred_name">
            <UInput v-model="form.preferred_name" class="w-full" />
          </UFormField>
          <UFormField label="Other names" :error="fieldErrors.other_names">
            <UInput v-model="form.other_names" class="w-full" />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Gender" :error="fieldErrors.gender">
            <USelect
              v-model="form.gender"
              :items="genderOptions"
              placeholder="Select gender"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Membership" :error="fieldErrors.membership_status">
            <USelect
              v-model="form.membership_status"
              :items="membershipOptions"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Branch" :error="fieldErrors.branch">
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              placeholder="Select branch…"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Membership date (optional)"
            :error="fieldErrors.member_since"
          >
            <UInput v-model="form.member_since" type="date" class="w-full" />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Phone" :error="fieldErrors.phone">
            <PhoneInput v-model="form.phone" name="phone" placeholder="803 123 4567" />
          </UFormField>
          <UFormField label="Email" :error="fieldErrors.email">
            <UInput v-model="form.email" type="email" class="w-full" />
          </UFormField>
        </div>

        <UFormField label="Alternate phone" :error="fieldErrors.alternate_phone">
          <UInput
            v-model="form.alternate_phone"
            type="tel"
            class="w-full"
            placeholder="Second number (optional)"
          />
        </UFormField>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Marital status" :error="fieldErrors.marital_status">
            <USelect
              v-model="form.marital_status"
              :items="maritalOptions"
              placeholder="Select marital status"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Membership origin" :error="fieldErrors.member_origin">
            <USelect
              v-model="form.member_origin"
              :items="memberOriginOptions"
              class="w-full"
            />
          </UFormField>
        </div>

        <div v-if="form.member_origin === 'other_area'" class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Area" :error="fieldErrors.other_area">
            <UInput v-model="form.other_area" class="w-full" />
          </UFormField>
          <UFormField label="Branch" :error="fieldErrors.other_branch">
            <UInput v-model="form.other_branch" class="w-full" />
          </UFormField>
        </div>

        <details
          class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          :open="hasEmploymentEducation"
        >
          <summary class="cursor-pointer text-sm font-semibold">
            Employment &amp; education (optional)
          </summary>
          <div class="mt-3 space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Profession / Industry" :error="fieldErrors.occupation">
                <UInput v-model="form.occupation" class="w-full" />
              </UFormField>
              <UFormField
                label="Years of experience"
                :error="fieldErrors.years_experience"
              >
                <UInput
                  v-model="form.years_experience"
                  type="number"
                  min="0"
                  max="80"
                  class="w-full"
                />
              </UFormField>
            </div>

            <UFormField label="Education level" :error="fieldErrors.education_level">
              <USelect
                v-model="form.education_level"
                :items="educationOptions"
                placeholder="Select education level"
                class="w-full"
              />
            </UFormField>

            <div
              v-if="form.education_level === 'primary'"
              class="grid gap-4 sm:grid-cols-2"
            >
              <UFormField label="Primary class" :error="fieldErrors.primary_level">
                <USelect
                  v-model="form.primary_level"
                  :items="primaryLevelOptions"
                  placeholder="Select class"
                  class="w-full"
                />
              </UFormField>
            </div>

            <div
              v-if="form.education_level === 'secondary'"
              class="grid gap-4 sm:grid-cols-2"
            >
              <UFormField label="Secondary class" :error="fieldErrors.secondary_level">
                <USelect
                  v-model="form.secondary_level"
                  :items="secondaryLevelOptions"
                  placeholder="Select class"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Secondary department"
                :error="fieldErrors.secondary_department"
              >
                <USelect
                  v-model="form.secondary_department"
                  :items="secondaryDepartmentOptions"
                  class="w-full"
                />
              </UFormField>
            </div>

            <div
              v-if="form.education_level === 'post_secondary'"
              class="grid gap-4 sm:grid-cols-2"
            >
              <UFormField
                label="Post-secondary status"
                :error="fieldErrors.post_secondary_status"
              >
                <USelect
                  v-model="form.post_secondary_status"
                  :items="postSecondaryOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="ND / HND class"
                :error="fieldErrors.post_secondary_level"
              >
                <USelect
                  v-model="form.post_secondary_level"
                  :items="postSecondaryLevelOptions"
                  placeholder="Select ND/HND class"
                  class="w-full"
                />
              </UFormField>
            </div>

            <div
              v-if="form.education_level === 'undergraduate'"
              class="grid gap-4 sm:grid-cols-2"
            >
              <UFormField label="Level" :error="fieldErrors.undergraduate_level">
                <USelect
                  v-model="form.undergraduate_level"
                  :items="undergraduateOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Admission year" :error="fieldErrors.admission_year">
                <UInput
                  v-model="form.admission_year"
                  type="number"
                  min="1950"
                  max="2100"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Course of study" :error="fieldErrors.course_of_study">
                <UInput v-model="form.course_of_study" class="w-full" />
              </UFormField>
              <UFormField label="Institution" :error="fieldErrors.institution">
                <USelect
                  v-model="form.institution"
                  :items="institutionOptions"
                  placeholder="Select institution"
                  class="w-full"
                />
              </UFormField>
            </div>

            <div
              v-if="form.education_level === 'post_tertiary'"
              class="grid gap-4 sm:grid-cols-2"
            >
              <UFormField label="Graduation year" :error="fieldErrors.graduation_year">
                <UInput
                  v-model="form.graduation_year"
                  type="number"
                  min="1950"
                  max="2100"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Post-tertiary status"
                :error="fieldErrors.post_tertiary_status"
              >
                <USelect
                  v-model="form.post_tertiary_status"
                  :items="postTertiaryOptions"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
        </details>

        <details
          class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          :open="hasAddressDetails"
        >
          <summary class="cursor-pointer text-sm font-semibold">
            Address details (optional)
          </summary>
          <div class="mt-3">
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="House number" :error="fieldErrors.address_house_number">
                <UInput v-model="form.address_house_number" class="w-full" />
              </UFormField>
              <UFormField label="Street" :error="fieldErrors.address_street">
                <UInput v-model="form.address_street" class="w-full" />
              </UFormField>
              <UFormField label="Nearest bus stop" :error="fieldErrors.address_bus_stop">
                <UInput v-model="form.address_bus_stop" class="w-full" />
              </UFormField>
              <UFormField label="Landmark" :error="fieldErrors.address_landmark">
                <UInput v-model="form.address_landmark" class="w-full" />
              </UFormField>
              <UFormField label="LGA" :error="fieldErrors.address_lga">
                <UInput v-model="form.address_lga" class="w-full" />
              </UFormField>
              <UFormField label="City" :error="fieldErrors.address_city">
                <UInput v-model="form.address_city" class="w-full" />
              </UFormField>
              <UFormField label="State" :error="fieldErrors.address_state">
                <UInput v-model="form.address_state" class="w-full" />
              </UFormField>
              <UFormField label="Country" :error="fieldErrors.address_country">
                <UInput v-model="form.address_country" class="w-full" />
              </UFormField>
            </div>
          </div>
        </details>

        <UFormField
          v-if="showDob"
          label="Date of birth"
          hint="Restricted field. Used to derive the minor flag and guardian requirement."
          :error="fieldErrors.date_of_birth"
        >
          <UInput v-model="form.date_of_birth" type="date" class="w-full" />
        </UFormField>

        <UFormField
          v-if="isMinor || form.guardian"
          label="Guardian"
          hint="Required for a person under 18. Choose an active adult (18+) person record — not this person or another minor. A household is created/linked automatically."
          :error="fieldErrors.guardian"
        >
          <EntitySelect
            v-model="form.guardian"
            :items="guardianItems"
            server-search
            :loading="guardianPending"
            placeholder="Search by name or phone…"
            class="w-full"
            @update:search-term="onGuardianSearch"
          />
        </UFormField>

        <UFormField label="Address" :error="fieldErrors.address">
          <UTextarea v-model="form.address" :rows="2" class="w-full" />
        </UFormField>

        <details
          class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          :open="hasSpiritualHistory"
        >
          <summary class="cursor-pointer text-sm font-semibold">
            Spiritual history (optional)
          </summary>
          <p class="mb-3 mt-3 text-xs text-gray-500">
            Enter either a date (YYYY-MM-DD) or a year (e.g. 2018) for each experience.
          </p>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Salvation" hint="Date or year">
              <UInput
                v-model="form.salvation_when"
                class="w-full"
                placeholder="e.g. 2018 or 2018-06-12"
              />
            </UFormField>
            <UFormField label="Sanctification" hint="Date or year">
              <UInput
                v-model="form.sanctification_when"
                class="w-full"
                placeholder="e.g. 2018 or 2018-06-12"
              />
            </UFormField>
            <UFormField label="Baptism of the Holy Ghost" hint="Date or year">
              <UInput
                v-model="form.holy_ghost_baptism_when"
                class="w-full"
                placeholder="e.g. 2018 or 2018-06-12"
              />
            </UFormField>
            <UFormField label="Water baptism" hint="Date or year">
              <UInput
                v-model="form.water_baptism_when"
                class="w-full"
                placeholder="e.g. 2018 or 2018-06-12"
              />
            </UFormField>
            <UFormField label="Other Christian experiences" class="sm:col-span-2">
              <UTextarea v-model="form.christian_experience" :rows="2" class="w-full" />
            </UFormField>
          </div>
        </details>

        <UCard v-if="isChorister">
          <template #header>
            <h3 class="text-sm font-semibold">Music profile (Choristers)</h3>
          </template>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <UFormField label="Rudiment passed">
              <UInput
                v-model="form.music_profile.rudiment_date"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Sight Reading passed">
              <UInput
                v-model="form.music_profile.sight_reading_date"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Art of Singing passed">
              <UInput
                v-model="form.music_profile.art_of_singing_date"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Junior Chorister passed">
              <UInput
                v-model="form.music_profile.junior_chorister_date"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Senior Chorister passed">
              <UInput
                v-model="form.music_profile.senior_chorister_date"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Other music notes" class="sm:col-span-2 lg:col-span-5">
              <UInput v-model="form.music_profile.other" class="w-full" />
            </UFormField>
          </div>
        </UCard>

        <div class="grid gap-3 sm:grid-cols-2">
          <UCheckbox v-model="form.consent_data" label="Data consent given" />
          <UCheckbox v-model="form.consent_media" label="Media consent given" />
        </div>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="close" />
        <UButton
          v-if="!person"
          color="neutral"
          variant="outline"
          label="Save & add another"
          :loading="saving"
          :disabled="saving"
          @click="submit(true)"
        />
        <UButton
          type="submit"
          form="people-form"
          :label="person ? 'Save changes' : 'Add person'"
          :loading="saving"
          :disabled="saving"
        />
      </div>
    </template>
  </UModal>
</template>
