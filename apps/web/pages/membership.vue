<script setup lang="ts">
/**
 * Public membership-only registration (Dec 2026).
 * Uses POST /api/public/membership — creates/links a member record and
 * member account without creating an event registration. Event
 * registration stays on /register.
 */
definePageMeta({ layout: 'public' })

const config = useRuntimeConfig()
const api = useApi()

interface PublicBranch {
  id: string
  name: string
  code: string
}
const { data: branchesData } = await useAsyncData('membership-branches', () =>
  api
    .get<{ data: PublicBranch[] }>('/api/public/branches')
    .catch(() => ({ data: [] as PublicBranch[] })),
)
const branchOptions = computed(() =>
  (branchesData.value?.data ?? []).map((row: PublicBranch) => ({
    label: row.name,
    value: row.code,
  })),
)

const blank = () => ({
  first_name: '',
  last_name: '',
  other_names: '',
  gender: '',
  email: '',
  phone: '',
  alternate_phone: '',
  date_of_birth: '',
  marital_status: '',
  member_origin: 'member',
  branch_code: '',
  other_area: '',
  other_branch: '',
  education_level: '',
  primary_level: '',
  secondary_level: '',
  secondary_department: '',
  post_secondary_status: '',
  post_secondary_level: '',
  undergraduate_level: '',
  admission_year: '',
  course_of_study: '',
  institution: '',
  graduation_year: '',
  post_tertiary_status: '',
  employment_status: '',
  occupation: '',
  years_experience: '',
  address_house_number: '',
  address_street: '',
  address_bus_stop: '',
  address_landmark: '',
  address_lga: '',
  address_city: '',
  address_state: '',
  address_country: 'Nigeria',
  password: '',
  consent_data: false,
  consent_media: false,
  consent_whatsapp: false,
  guardian_name: '',
  guardian_phone: '',
  guardian_email: '',
  guardian_consent: false,
})
const form = reactive(blank())

const genderOptions = [
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
]
const maritalOptions = [
  { label: 'Single', value: 'single' },
  { label: 'Married', value: 'married' },
  { label: 'Widowed', value: 'widowed' },
  { label: 'Divorced', value: 'divorced' },
  { label: 'Separated', value: 'separated' },
]
const originOptions = [
  { label: 'Member — I attend an AFC branch', value: 'member' },
  { label: 'Other area — I attend another area/branch', value: 'other_area' },
  { label: 'Visitor', value: 'visitor' },
]
const educationOptions = [
  { label: 'Primary', value: 'primary' },
  { label: 'Secondary', value: 'secondary' },
  { label: 'Post-secondary', value: 'post_secondary' },
  { label: 'Undergraduate', value: 'undergraduate' },
  { label: 'Post-tertiary', value: 'post_tertiary' },
  { label: 'None', value: 'none' },
]
const employmentOptions = [
  { label: 'Unemployed', value: 'unemployed' },
  { label: 'Employed', value: 'employed' },
  { label: 'Self-employed', value: 'self_employed' },
]
const primaryOptions = [
  { label: 'Choose class', value: '' },
  ...[
    'basic_1',
    'basic_2',
    'basic_3',
    'basic_4',
    'basic_5',
    'basic_6',
    'basic_7',
    'basic_8',
    'basic_9',
  ].map((v) => ({ label: `Basic ${v.split('_')[1]}`, value: v })),
]
const secondaryOptions = [
  { label: 'Upper Basic 1', value: 'upper_basic_1' },
  { label: 'Upper Basic 2', value: 'upper_basic_2' },
  { label: 'Upper Basic 3', value: 'upper_basic_3' },
]
const departmentOptions = [
  { label: 'Art', value: 'art' },
  { label: 'Commercial', value: 'commercial' },
  { label: 'Science', value: 'science' },
]
const postSecondaryStatusOptions = [
  { label: 'Awaiting result', value: 'awaiting_result' },
  { label: 'Processing admission', value: 'processing_admission' },
]
const postSecondaryLevelOptions = [
  { label: 'ND 1', value: 'nd_1' },
  { label: 'ND 2', value: 'nd_2' },
  { label: 'HND 1', value: 'hnd_1' },
  { label: 'HND 2', value: 'hnd_2' },
]
const undergradLevelOptions = [
  ...['100', '200', '300', '400', '500', '600'].map((v) => ({
    label: `${v} level`,
    value: v,
  })),
]
const postTertiaryStatusOptions = [
  { label: 'Graduated', value: 'graduated' },
  { label: 'NYSC awaiting', value: 'nysc_awaiting' },
  { label: 'NYSC serving', value: 'nysc_serving' },
  { label: 'Postgraduate', value: 'post_tertiary' },
]
const postTertiaryStatusOptionsFixed = postTertiaryStatusOptions.map((o) =>
  o.value === 'post_tertiary' ? { label: 'Postgraduate', value: 'postgraduate' } : o,
)

const isMinor = computed(() => {
  if (!form.date_of_birth) return false
  const dob = new Date(form.date_of_birth)
  if (Number.isNaN(dob.getTime())) return false
  const now = new Date()
  let age = now.getFullYear() - dob.getFullYear()
  const m = now.getMonth() - dob.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1
  return age < 18
})

const submitting = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
interface MembershipResult {
  person_id: string
  existing: boolean
  account_created: boolean
  account_exists: boolean
  password_link_sent: boolean
  profile_review_pending: boolean
  age_group: string
}
const result = ref<MembershipResult | null>(null)

// Cloudflare Turnstile (required when the deployment configures a site key).
interface TurnstileApi {
  render: (el: string | HTMLElement, options: Record<string, unknown>) => string
  execute: (widgetId?: string) => void
  reset: (widgetId?: string) => void
}
type WindowWithTurnstile = Window & { turnstile?: TurnstileApi }
const turnstileSiteKey = String(config.public.turnstileSiteKey ?? '').trim()
const turnstileEl = ref<HTMLElement | null>(null)
const turnstileWidgetId = ref<string | null>(null)
const turnstileToken = ref('')
const turnstileFailed = ref(false)
let pendingTurnstileResolve: ((token: string) => void) | null = null

function renderTurnstile(): void {
  if (!turnstileSiteKey || !turnstileEl.value || turnstileWidgetId.value) return
  const api = (window as unknown as WindowWithTurnstile).turnstile
  if (!api) return
  try {
    turnstileWidgetId.value = api.render(turnstileEl.value, {
      sitekey: turnstileSiteKey,
      callback: (token: string) => {
        turnstileToken.value = token
        turnstileFailed.value = false
        const resolve = pendingTurnstileResolve
        pendingTurnstileResolve = null
        if (resolve) resolve(token)
      },
      'error-callback': () => {
        turnstileToken.value = ''
        turnstileFailed.value = true
        const resolve = pendingTurnstileResolve
        pendingTurnstileResolve = null
        if (resolve) resolve('')
      },
      'expired-callback': () => {
        turnstileToken.value = ''
      },
    })
  } catch {
    turnstileFailed.value = true
  }
}
function ensureTurnstileScript(): void {
  if (!turnstileSiteKey) return
  if ((window as unknown as WindowWithTurnstile).turnstile) {
    renderTurnstile()
    return
  }
  if (document.querySelector('script[data-afc-turnstile]')) return
  const script = document.createElement('script')
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
  script.async = true
  script.defer = true
  script.dataset.afcTurnstile = '1'
  script.onload = () => renderTurnstile()
  script.onerror = () => {
    turnstileFailed.value = true
  }
  document.head.appendChild(script)
}
function executeTurnstile(): Promise<void> {
  return new Promise((resolve) => {
    const api = (window as unknown as WindowWithTurnstile).turnstile
    if (!turnstileSiteKey || !api || !turnstileWidgetId.value) {
      resolve()
      return
    }
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const done = () => {
      if (!settled) {
        settled = true
        if (timer) clearTimeout(timer)
        resolve()
      }
    }
    pendingTurnstileResolve = () => done()
    timer = setTimeout(done, 30000)
    try {
      api.execute(turnstileWidgetId.value)
    } catch {
      pendingTurnstileResolve = null
      done()
    }
  })
}
onMounted(() => nextTick(() => ensureTurnstileScript()))

async function submit(): Promise<void> {
  errorMessage.value = ''
  fieldErrors.value = {}
  submitting.value = true
  try {
    await executeTurnstile()
    const payload: Record<string, unknown> = { ...form }
    if (!payload.password) delete payload.password
    payload.turnstile_token = turnstileToken.value
    const res = await api.post<{ data: MembershipResult }>(
      '/api/public/membership',
      payload,
    )
    result.value = res.data ?? null
    if (turnstileWidgetId.value) {
      try {
        ;(window as unknown as WindowWithTurnstile).turnstile?.reset(
          turnstileWidgetId.value,
        )
      } catch {
        // ignore
      }
    }
  } catch (cause) {
    const err = cause as {
      fields?: Record<string, string>
      message?: string
      data?: { fields?: Record<string, string> }
    }
    fieldErrors.value = err.fields ?? err.data?.fields ?? {}
    errorMessage.value = err.message || 'Could not submit membership — try again shortly.'
  } finally {
    submitting.value = false
  }
}

function resetForm(): void {
  Object.assign(form, blank())
  result.value = null
  errorMessage.value = ''
  fieldErrors.value = {}
  turnstileToken.value = ''
  if (turnstileWidgetId.value) {
    try {
      ;(window as unknown as WindowWithTurnstile).turnstile?.reset(
        turnstileWidgetId.value,
      )
    } catch {
      // ignore
    }
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 py-8">
    <div class="mb-6">
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">
        Church membership registration
      </h1>
      <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Register your membership details with Apostolic Faith Church. This form creates or
        updates your member record and member account — it does not register you for an
        event. To register for an event, use the
        <NuxtLink to="/register" class="text-primary-600 underline"
          >event registration</NuxtLink
        >
        page.
      </p>
    </div>

    <UAlert
      v-if="result"
      color="success"
      variant="subtle"
      title="Membership received"
      :description="
        result.existing
          ? 'We matched your existing member record and refreshed your membership token.'
          : 'Your member record has been created.'
      "
      class="mb-4"
    >
      <template #actions>
        <div class="flex flex-wrap gap-2">
          <UButton to="/login" size="sm" label="Member login" />
          <UButton
            to="/register"
            size="sm"
            color="neutral"
            variant="outline"
            label="Register for an event"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            label="Submit another"
            @click="resetForm"
          />
        </div>
      </template>
    </UAlert>

    <div
      v-if="result"
      class="rounded-lg border border-gray-200 bg-white p-4 text-sm dark:border-gray-800 dark:bg-gray-900"
    >
      <p class="font-medium">What happens next</p>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-gray-600 dark:text-gray-400">
        <li v-if="result.account_created">
          Your member account was created — check your email for the welcome/login link.
        </li>
        <li v-else-if="result.account_exists">
          You already have a member account — sign in with your existing details.
        </li>
        <li v-if="result.password_link_sent">
          We emailed you a link to set your password.
        </li>
        <li v-if="result.profile_review_pending">
          Some details changed and the church office will review them.
        </li>
        <li v-if="!result.account_created && !result.account_exists">
          Your member record is saved; the office will help you set up login if needed.
        </li>
      </ul>
    </div>

    <UCard v-else>
      <form class="space-y-6" novalidate @submit.prevent="submit">
        <UAlert
          v-if="errorMessage"
          color="error"
          variant="subtle"
          title="Could not submit"
          :description="errorMessage"
        />

        <section>
          <h2 class="mb-3 text-base font-semibold">Personal details</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="First name" required :error="fieldErrors.first_name">
              <UInput v-model="form.first_name" class="w-full" />
            </UFormField>
            <UFormField
              label="Last name / surname"
              required
              :error="fieldErrors.last_name"
            >
              <UInput v-model="form.last_name" class="w-full" />
            </UFormField>
            <UFormField label="Other names" :error="fieldErrors.other_names">
              <UInput v-model="form.other_names" class="w-full" />
            </UFormField>
            <UFormField label="Gender" required :error="fieldErrors.gender">
              <USelect
                v-model="form.gender"
                :items="genderOptions"
                placeholder="Choose gender"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Date of birth" required :error="fieldErrors.date_of_birth">
              <UInput v-model="form.date_of_birth" type="date" class="w-full" />
            </UFormField>
            <UFormField
              label="Marital status"
              required
              :error="fieldErrors.marital_status"
            >
              <USelect
                v-model="form.marital_status"
                :items="maritalOptions"
                class="w-full"
              />
            </UFormField>
          </div>
        </section>

        <section>
          <h2 class="mb-3 text-base font-semibold">Contact details</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Email" required :error="fieldErrors.email">
              <UInput v-model="form.email" type="email" class="w-full" />
            </UFormField>
            <UFormField label="Phone (11 digits)" required :error="fieldErrors.phone">
              <UInput
                v-model="form.phone"
                type="tel"
                placeholder="e.g. 08012345678"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Alternate phone" :error="fieldErrors.alternate_phone">
              <UInput v-model="form.alternate_phone" type="tel" class="w-full" />
            </UFormField>
          </div>
        </section>

        <section>
          <h2 class="mb-3 text-base font-semibold">Church branch</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField
              label="Membership origin"
              class="sm:col-span-2"
              :error="fieldErrors.member_origin"
            >
              <USelect
                v-model="form.member_origin"
                :items="originOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="form.member_origin === 'member'"
              label="Branch"
              required
              :error="fieldErrors.branch_code"
            >
              <USelect
                v-model="form.branch_code"
                :items="branchOptions"
                placeholder="Choose branch"
                class="w-full"
              />
            </UFormField>
            <template v-if="form.member_origin === 'other_area'">
              <UFormField
                label="Area you attend"
                required
                :error="fieldErrors.other_area"
              >
                <UInput v-model="form.other_area" class="w-full" />
              </UFormField>
              <UFormField
                label="Branch you attend"
                required
                :error="fieldErrors.other_branch"
              >
                <UInput v-model="form.other_branch" class="w-full" />
              </UFormField>
            </template>
          </div>
        </section>

        <section>
          <h2 class="mb-3 text-base font-semibold">Education</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField
              label="Education level"
              required
              :error="fieldErrors.education_level"
            >
              <USelect
                v-model="form.education_level"
                :items="educationOptions"
                class="w-full"
              />
            </UFormField>
            <template v-if="form.education_level === 'primary'">
              <UFormField
                label="Primary class"
                required
                :error="fieldErrors.primary_level"
              >
                <USelect
                  v-model="form.primary_level"
                  :items="primaryOptions"
                  class="w-full"
                />
              </UFormField>
            </template>
            <template v-if="form.education_level === 'secondary'">
              <UFormField
                label="Secondary class"
                required
                :error="fieldErrors.secondary_level"
              >
                <USelect
                  v-model="form.secondary_level"
                  :items="secondaryOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Department"
                required
                :error="fieldErrors.secondary_department"
              >
                <USelect
                  v-model="form.secondary_department"
                  :items="departmentOptions"
                  class="w-full"
                />
              </UFormField>
            </template>
            <template v-if="form.education_level === 'post_secondary'">
              <UFormField
                label="Status"
                required
                :error="fieldErrors.post_secondary_status"
              >
                <USelect
                  v-model="form.post_secondary_status"
                  :items="postSecondaryStatusOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Level" :error="fieldErrors.post_secondary_level">
                <USelect
                  v-model="form.post_secondary_level"
                  :items="postSecondaryLevelOptions"
                  class="w-full"
                />
              </UFormField>
            </template>
            <template v-if="form.education_level === 'undergraduate'">
              <UFormField label="Level" required :error="fieldErrors.undergraduate_level">
                <USelect
                  v-model="form.undergraduate_level"
                  :items="undergradLevelOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Admission year"
                required
                :error="fieldErrors.admission_year"
              >
                <UInput
                  v-model="form.admission_year"
                  type="number"
                  min="1950"
                  max="2100"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Course of study"
                required
                :error="fieldErrors.course_of_study"
              >
                <UInput v-model="form.course_of_study" class="w-full" />
              </UFormField>
              <UFormField label="Institution" required :error="fieldErrors.institution">
                <UInput v-model="form.institution" class="w-full" />
              </UFormField>
            </template>
            <template v-if="form.education_level === 'post_tertiary'">
              <UFormField
                label="Graduation year"
                required
                :error="fieldErrors.graduation_year"
              >
                <UInput
                  v-model="form.graduation_year"
                  type="number"
                  min="1950"
                  max="2100"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Status"
                required
                :error="fieldErrors.post_tertiary_status"
              >
                <USelect
                  v-model="form.post_tertiary_status"
                  :items="postTertiaryStatusOptionsFixed"
                  class="w-full"
                />
              </UFormField>
            </template>
          </div>
        </section>

        <section>
          <h2 class="mb-3 text-base font-semibold">Employment</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField
              label="Employment status"
              required
              :error="fieldErrors.employment_status"
            >
              <USelect
                v-model="form.employment_status"
                :items="employmentOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Occupation" :error="fieldErrors.occupation">
              <UInput v-model="form.occupation" class="w-full" />
            </UFormField>
            <UFormField label="Years of experience" :error="fieldErrors.years_experience">
              <UInput
                v-model="form.years_experience"
                type="number"
                min="0"
                max="80"
                class="w-full"
              />
            </UFormField>
          </div>
        </section>

        <section>
          <h2 class="mb-3 text-base font-semibold">Address</h2>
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
            <UFormField label="Bus stop" :error="fieldErrors.address_bus_stop">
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

        <section v-if="isMinor">
          <h2 class="mb-3 text-base font-semibold">Parent / guardian (minor)</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Guardian name" required :error="fieldErrors.guardian_name">
              <UInput v-model="form.guardian_name" class="w-full" />
            </UFormField>
            <UFormField label="Guardian phone" :error="fieldErrors.guardian_phone">
              <UInput v-model="form.guardian_phone" type="tel" class="w-full" />
            </UFormField>
            <UFormField label="Guardian email" :error="fieldErrors.guardian_email">
              <UInput v-model="form.guardian_email" type="email" class="w-full" />
            </UFormField>
            <label class="flex items-center gap-2 pt-6 text-sm">
              <input
                v-model="form.guardian_consent"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              Guardian consents to this membership
            </label>
          </div>
        </section>

        <section>
          <h2 class="mb-3 text-base font-semibold">Account & consent</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField
              label="Password (optional, min 8 characters)"
              :error="fieldErrors.password"
            >
              <UInput
                v-model="form.password"
                type="password"
                class="w-full"
                autocomplete="new-password"
              />
            </UFormField>
          </div>
          <div class="mt-3 space-y-2 text-sm">
            <label class="flex items-start gap-2">
              <input
                v-model="form.consent_data"
                type="checkbox"
                class="mt-0.5 size-4 accent-primary-600"
              />
              <span
                >I consent to my data being stored and used for church membership and
                care.</span
              >
            </label>
            <p v-if="fieldErrors.consent_data" class="text-xs text-red-600">
              {{ fieldErrors.consent_data }}
            </p>
            <label class="flex items-start gap-2">
              <input
                v-model="form.consent_media"
                type="checkbox"
                class="mt-0.5 size-4 accent-primary-600"
              />
              <span>I consent to photos/media of church activities (optional).</span>
            </label>
            <label class="flex items-start gap-2">
              <input
                v-model="form.consent_whatsapp"
                type="checkbox"
                class="mt-0.5 size-4 accent-primary-600"
              />
              <span>I would like to receive church updates on WhatsApp (optional).</span>
            </label>
          </div>
          <div v-if="turnstileSiteKey" class="mt-3">
            <div ref="turnstileEl" />
            <p v-if="turnstileFailed" class="text-xs text-red-600">
              Verification failed to load — refresh and try again.
            </p>
          </div>
        </section>

        <div class="flex flex-wrap items-center gap-3">
          <UButton type="submit" label="Submit membership" :loading="submitting" />
          <UButton
            to="/register"
            color="neutral"
            variant="outline"
            label="I want to register for an event"
          />
        </div>
      </form>
    </UCard>
  </div>
</template>
