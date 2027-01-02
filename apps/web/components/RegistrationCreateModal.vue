<script setup lang="ts">
import { ageGroupFromDob, registrationFormSchema } from '@afc/shared'
import type { BranchSummary } from '~/types/portal'

/**
 * Staff walk-in / phone registration modal (AFC-470 §1).
 *
 * Client-side validation reuses `registrationFormSchema` for field errors,
 * but the POST route re-validates and stamps the server-owned columns
 * (`source: 'staff'`, status `pending`) — the browser never sends
 * `ticket_code` or `registration_status`. The public allowlist module is
 * imported, never edited.
 */
const props = defineProps<{
  open: boolean
  eventId: string
  branches: BranchSummary[]
  eventBranch?: string | null
  medicalVisible: boolean
  canCheckIn?: boolean
  isResidential?: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: [message?: string]
}>()

const api = useApi()
const saving = ref(false)
const formError = ref('')
const fieldErrors = ref<Record<string, string>>({})

const ageOptions = [
  { label: 'Adult (36+)', value: 'adult' },
  { label: 'Youth (18–35)', value: 'youth' },
  { label: 'Teen (13–17)', value: 'teen' },
  { label: 'Child (under 13)', value: 'child' },
  { label: 'Unknown', value: 'unknown' },
]

const branchOptions = computed(() => [
  { label: 'Use event branch', value: '' },
  ...props.branches.map((branch) => ({ label: branch.name, value: branch.id })),
])

function empty() {
  return {
    registrant_first_name: '',
    registrant_last_name: '',
    gender: '',
    email: '',
    phone: '',
    date_of_birth: '',
    age_group: 'unknown',
    branch: '',
    guardian_name: '',
    guardian_phone: '',
    guardian_email: '',
    guardian_consent: false,
    medical_notes: '',
    allergies: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    check_in_now: false,
    accommodation_needed: false,
  }
}

const form = reactive(empty())
const derivedAgeGroup = computed<string | null>(() =>
  ageGroupFromDob((form as { date_of_birth?: string }).date_of_birth ?? ''),
)
watch(derivedAgeGroup, (derived: string | null) => {
  if (derived) form.age_group = derived
})

watch(
  () => props.open,
  (open: boolean) => {
    if (!open) return
    formError.value = ''
    fieldErrors.value = {}
    Object.assign(form, empty())
  },
  { immediate: true },
)

function close(): void {
  emit('update:open', false)
}

async function submit(): Promise<void> {
  formError.value = ''
  fieldErrors.value = {}
  const candidate = {
    event: props.eventId,
    registrant_first_name: form.registrant_first_name.trim(),
    registrant_last_name: form.registrant_last_name.trim(),
    gender: form.gender || undefined,
    email: form.email.trim() || undefined,
    phone: form.phone.trim() || undefined,
    date_of_birth:
      (form as { date_of_birth?: string }).date_of_birth?.trim() || undefined,
    age_group: form.age_group,
    branch: form.branch || undefined,
    guardian_name: form.guardian_name.trim() || undefined,
    guardian_phone: form.guardian_phone.trim() || undefined,
    guardian_email: form.guardian_email.trim() || undefined,
    guardian_consent: form.guardian_consent,
    medical_notes: form.medical_notes.trim() || undefined,
    allergies: form.allergies.trim() || undefined,
    emergency_contact_name: form.emergency_contact_name.trim() || undefined,
    emergency_contact_phone: form.emergency_contact_phone.trim() || undefined,
  }
  const parsed = registrationFormSchema.safeParse(candidate)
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
    const created = (await api.post(
      `/api/events/${props.eventId}/registrations`,
      parsed.data,
    )) as { data: { id?: string; ticket_code?: string | null } }
    let notice = `${form.registrant_first_name.trim()} registered${
      created.data?.ticket_code ? ` — ticket ${created.data.ticket_code}` : ''
    }.`
    if (form.check_in_now && props.canCheckIn && created.data?.id) {
      try {
        await api.post(`/api/events/${props.eventId}/check-in`, {
          registration_id: created.data.id,
          accommodation_needed: form.accommodation_needed === true,
        })
        await api.post(`/api/events/${props.eventId}/print-jobs`, {
          registration_id: created.data.id,
        })
        notice = `${form.registrant_first_name.trim()} registered, checked in and badge queued.`
      } catch (cause) {
        const reason =
          (cause as { message?: string }).message ?? 'check-in or badge queue failed'
        notice = `${form.registrant_first_name.trim()} registered, but ${reason}. Use Check in on the registration list.`
      }
    }
    emit('saved', notice)
    close()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    formError.value = error.message ?? 'Could not register that person'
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
    title="Register walk-in"
    description="Phone and walk-in registrations are recorded by staff here; email and phone are optional and the ticket is assigned automatically."
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form
        id="registration-create-form"
        class="space-y-4"
        novalidate
        @submit.prevent="submit"
      >
        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          :description="formError"
        />

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            label="First name"
            required
            :error="fieldErrors.registrant_first_name"
          >
            <UInput v-model="form.registrant_first_name" class="w-full" />
          </UFormField>
          <UFormField
            label="Last name"
            required
            :error="fieldErrors.registrant_last_name"
          >
            <UInput v-model="form.registrant_last_name" class="w-full" />
          </UFormField>
          <UFormField label="Gender" required :error="fieldErrors.gender">
            <USelect
              v-model="form.gender"
              :items="[
                { label: 'Male', value: 'male' },
                { label: 'Female', value: 'female' },
              ]"
              placeholder="Choose gender"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Phone" :error="fieldErrors.phone">
            <PhoneInput v-model="form.phone" name="phone" placeholder="803 123 4567" />
          </UFormField>
          <UFormField label="Email (optional)" :error="fieldErrors.email">
            <UInput v-model="form.email" type="email" class="w-full" />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            label="Date of birth"
            hint="Age group is calculated from this date when given."
            :error="fieldErrors.date_of_birth"
          >
            <UInput v-model="form.date_of_birth" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Age group" :error="fieldErrors.age_group">
            <USelect v-model="form.age_group" :items="ageOptions" class="w-full" />
          </UFormField>
          <UFormField label="Branch" :error="fieldErrors.branch">
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              placeholder="Select branch…"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Guardian name" :error="fieldErrors.guardian_name">
            <UInput v-model="form.guardian_name" class="w-full" />
          </UFormField>
          <UFormField label="Guardian phone" :error="fieldErrors.guardian_phone">
            <PhoneInput
              v-model="form.guardian_phone"
              name="guardian_phone"
              placeholder="803 123 4567"
            />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Guardian email" :error="fieldErrors.guardian_email">
            <UInput v-model="form.guardian_email" type="email" class="w-full" />
          </UFormField>
          <UFormField label="Guardian consent" :error="fieldErrors.guardian_consent">
            <UCheckbox v-model="form.guardian_consent" label="Guardian consents" />
          </UFormField>
        </div>

        <div
          v-if="canCheckIn"
          class="rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-900"
        >
          <UCheckbox
            v-model="form.check_in_now"
            label="Check in now and queue badge print"
          />
          <UCheckbox
            v-if="isResidential"
            v-model="form.accommodation_needed"
            class="mt-2"
            label="Needs accommodation (room)"
          />
          <p class="mt-1 text-xs text-gray-500">
            For onsite registration: marks them attended and sends the badge to the print
            agent immediately. Room-needed badges wait until a room is allocated.
          </p>
        </div>

        <template v-if="medicalVisible">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Allergies" :error="fieldErrors.allergies">
              <UInput v-model="form.allergies" class="w-full" />
            </UFormField>
            <UFormField label="Medical notes" :error="fieldErrors.medical_notes">
              <UInput v-model="form.medical_notes" class="w-full" />
            </UFormField>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField
              label="Emergency contact"
              :error="fieldErrors.emergency_contact_name"
            >
              <UInput v-model="form.emergency_contact_name" class="w-full" />
            </UFormField>
            <UFormField
              label="Emergency phone"
              :error="fieldErrors.emergency_contact_phone"
            >
              <PhoneInput
                v-model="form.emergency_contact_phone"
                name="emergency_contact_phone"
                placeholder="803 123 4567"
              />
            </UFormField>
          </div>
        </template>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="close" />
        <UButton
          type="submit"
          form="registration-create-form"
          label="Register"
          :loading="saving"
        />
      </div>
    </template>
  </UModal>
</template>
