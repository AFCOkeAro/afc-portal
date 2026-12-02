<script setup lang="ts">
import type { ProfileFieldIssue } from '@afc/shared'
import type { MemberProfile, MemberProfileStatus } from '~/types/member-profile'

const props = defineProps<{
  profile: MemberProfile
  status: MemberProfileStatus
  blocking?: boolean
}>()

const emit = defineEmits<{ saved: [] }>()

const api = useApi()
const saving = ref(false)
const confirming = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
const remaining = ref<ProfileFieldIssue[]>(props.status.missing_fields)
const missingSummary = computed(() =>
  remaining.value.map((field: ProfileFieldIssue) => field.label).join(', '),
)

function text(value: string | null | undefined): string {
  return value ?? ''
}

const form = reactive({
  first_name: text(props.profile.first_name),
  last_name: text(props.profile.last_name),
  other_names: text(props.profile.other_names),
  gender: text(props.profile.gender),
  date_of_birth: text(props.profile.date_of_birth),
  email: text(props.profile.email),
  phone: text(props.profile.phone),
  alternate_phone: text(props.profile.alternate_phone),
  marital_status: text(props.profile.marital_status),
  address_house_number: text(props.profile.address_house_number),
  address_street: text(props.profile.address_street),
  address_bus_stop: text(props.profile.address_bus_stop),
  address_landmark: text(props.profile.address_landmark),
  address_lga: text(props.profile.address_lga),
  address_city: text(props.profile.address_city),
  address_state: text(props.profile.address_state),
  address_country: text(props.profile.address_country) || 'Nigeria',
  address_latitude: props.profile.address_latitude ?? null,
  address_longitude: props.profile.address_longitude ?? null,
})

const genderItems = [
  { label: 'Select…', value: '' },
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
]

const maritalItems = [
  { label: 'Select…', value: '' },
  { label: 'Single', value: 'single' },
  { label: 'Married', value: 'married' },
  { label: 'Widowed', value: 'widowed' },
  { label: 'Divorced', value: 'divorced' },
  { label: 'Separated', value: 'separated' },
]

interface SaveResponse {
  data: {
    complete: boolean
    missing_fields: ProfileFieldIssue[]
    verification_due: boolean
    needs_update: boolean
  }
}

function payload() {
  return {
    ...form,
    address_latitude: form.address_latitude ?? undefined,
    address_longitude: form.address_longitude ?? undefined,
  }
}

async function save(): Promise<void> {
  errorMessage.value = ''
  fieldErrors.value = {}
  saving.value = true
  try {
    const result = await api.patch<SaveResponse>('/api/member/me', payload())
    remaining.value = result.data.missing_fields
    if (result.data.needs_update) {
      errorMessage.value =
        result.data.missing_fields.length > 0
          ? 'Your details were saved, but the highlighted fields are still needed before you can continue.'
          : 'Please confirm your details are still correct.'
      return
    }
    emit('saved')
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    errorMessage.value = error.message ?? 'Your details could not be saved.'
    fieldErrors.value = error.fields ?? {}
  } finally {
    saving.value = false
  }
}

/** "Yes, still correct" — stamps the annual check without an edit. */
async function confirmCurrent(): Promise<void> {
  errorMessage.value = ''
  confirming.value = true
  try {
    const result = await api.patch<SaveResponse>('/api/member/me', {
      confirm_current: true,
    })
    remaining.value = result.data.missing_fields
    if (result.data.needs_update) {
      errorMessage.value =
        'Some required details are still missing. Fill them in below and save.'
      return
    }
    emit('saved')
  } catch (cause) {
    errorMessage.value =
      (cause as { message?: string }).message ?? 'We could not record your confirmation.'
  } finally {
    confirming.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <UAlert
      v-if="blocking && remaining.length > 0"
      color="warning"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Finish your profile to continue"
      :description="`Please add: ${missingSummary}.`"
    />

    <UAlert
      v-else-if="status.verification_due"
      color="primary"
      variant="subtle"
      icon="i-lucide-calendar-check"
      title="Is your information still correct?"
      description="Please confirm once a year. You can edit anything below, or confirm the record as it stands."
    >
      <template #actions>
        <UButton
          size="sm"
          color="primary"
          label="Yes, still correct"
          :loading="confirming"
          @click="confirmCurrent"
        />
      </template>
    </UAlert>

    <UAlert
      v-if="errorMessage"
      color="error"
      variant="subtle"
      :description="errorMessage"
    />

    <form class="space-y-6" novalidate @submit.prevent="save">
      <section class="space-y-3">
        <h3 class="text-sm font-semibold">Personal details</h3>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="First name" required :error="fieldErrors.first_name">
            <UInput v-model="form.first_name" class="w-full" autocomplete="given-name" />
          </UFormField>
          <UFormField label="Last name" required :error="fieldErrors.last_name">
            <UInput v-model="form.last_name" class="w-full" autocomplete="family-name" />
          </UFormField>
          <UFormField label="Other names" :error="fieldErrors.other_names">
            <UInput v-model="form.other_names" class="w-full" />
          </UFormField>
          <UFormField label="Gender" required :error="fieldErrors.gender">
            <USelect v-model="form.gender" :items="genderItems" class="w-full" />
          </UFormField>
          <UFormField label="Date of birth" required :error="fieldErrors.date_of_birth">
            <UInput v-model="form.date_of_birth" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Marital status" :error="fieldErrors.marital_status">
            <USelect v-model="form.marital_status" :items="maritalItems" class="w-full" />
          </UFormField>
        </div>
      </section>

      <section class="space-y-3">
        <h3 class="text-sm font-semibold">Contact</h3>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Email address" required :error="fieldErrors.email">
            <UInput
              v-model="form.email"
              type="email"
              class="w-full"
              autocomplete="email"
            />
          </UFormField>
          <UFormField label="Phone number" required :error="fieldErrors.phone">
            <UInput
              v-model="form.phone"
              type="tel"
              class="w-full"
              autocomplete="tel"
              placeholder="+2348012345678"
            />
          </UFormField>
          <UFormField label="Alternate phone" :error="fieldErrors.alternate_phone">
            <UInput v-model="form.alternate_phone" type="tel" class="w-full" />
          </UFormField>
        </div>
        <p class="text-xs text-gray-500">
          Changing your email changes the address you sign in with.
        </p>
      </section>

      <section class="space-y-3">
        <div>
          <h3 class="text-sm font-semibold">Home address</h3>
          <p class="mt-1 text-xs text-gray-500">
            A complete address is required. Nearest bus stop and landmark are optional.
          </p>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField
            label="House number"
            required
            :error="fieldErrors.address_house_number"
          >
            <UInput v-model="form.address_house_number" class="w-full" />
          </UFormField>
          <UFormField label="Street" required :error="fieldErrors.address_street">
            <UInput v-model="form.address_street" class="w-full" />
          </UFormField>
          <UFormField label="Nearest bus stop" :error="fieldErrors.address_bus_stop">
            <UInput v-model="form.address_bus_stop" class="w-full" />
          </UFormField>
          <UFormField label="Landmark" :error="fieldErrors.address_landmark">
            <UInput v-model="form.address_landmark" class="w-full" />
          </UFormField>
          <UFormField label="LGA" required :error="fieldErrors.address_lga">
            <UInput v-model="form.address_lga" class="w-full" />
          </UFormField>
          <UFormField label="City / town" required :error="fieldErrors.address_city">
            <UInput v-model="form.address_city" class="w-full" />
          </UFormField>
          <UFormField label="State" required :error="fieldErrors.address_state">
            <UInput v-model="form.address_state" class="w-full" />
          </UFormField>
          <UFormField label="Country" required :error="fieldErrors.address_country">
            <UInput v-model="form.address_country" class="w-full" />
          </UFormField>
        </div>
      </section>

      <div class="flex flex-wrap items-center justify-end gap-2">
        <UButton
          type="submit"
          color="primary"
          label="Save details"
          icon="i-lucide-save"
          :loading="saving"
        />
      </div>
    </form>
  </div>
</template>
