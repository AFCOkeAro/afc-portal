<script setup lang="ts">
import type { RegistrationForm, RegistrationFormInput } from '@afc/shared'
import {
  ageGroupFromDob,
  registrationFormSchema,
  toRegistrationPayload,
} from '@afc/shared'

/**
 * Public event registration.
 *
 * The one page that is genuinely wired end to end: the form validates against
 * `registrationFormSchema` in the browser, and `/api/register` validates it again
 * on the server, projects it onto the public allowlist and writes it with a
 * public-scoped token. The double validation is not redundancy for its own sake —
 * the server is the one that can be attacked directly, and the browser copy exists
 * so a registrant is told what is wrong before they submit.
 *
 * Medical and emergency fields are hidden until the registrant states an age
 * group. That mirrors the server rule and it avoids asking a parent to type a
 * child's allergies before we know the form is for a child.
 *
 * AFC-871 slice 2: 7-step stepper parity with the YDD register screenshots.
 * Steps — 1 Event, 2 Name, 3 Contact, 4 Age, 5 Guardian, 6 Health & emergency,
 * 7 Review & submit. The stepper is presentation-only: the schema validates
 * the whole form on submit, and the server re-validates. Step order is a
 * stated choice (spec is silent on field-to-step mapping); guardian consent
 * stays mandatory for minors at submit regardless of which step it was shown
 * on. Progress survives per-field edits because all steps share one `form`.
 */
definePageMeta({ layout: 'public' })

/**
 * The form's own shape is the schema's *input* shape: every field is a string or
 * a checkbox, because that is what the DOM produces. `registrationFormSchema`
 * turns it into `RegistrationForm`, which is what the server accepts.
 */
const blankForm = (): RegistrationFormInput => ({
  event: '',
  registrant_first_name: '',
  registrant_last_name: '',
  gender: '' as RegistrationFormInput['gender'],
  email: '',
  phone: '',
  date_of_birth: '',
  age_group: 'unknown',
  branch: '',
  guardian_name: '',
  guardian_phone: '',
  guardian_email: '',
  guardian_consent: false,
  consent_whatsapp: false,
  medical_notes: '',
  allergies: '',
  emergency_contact_name: '',
  emergency_contact_phone: '',
})

const form = reactive<RegistrationFormInput>(blankForm())

// AFC-1283: the public landing path is a single-event registration. When the
// landing page (or deploy config) names the event, the registrant is not asked
// to choose one: the page locks that event and starts on the name step. An
// unknown or non-public id still falls back to the picker — never a stuck
// invalid selection.
const route = useRoute()
const config = useRuntimeConfig()
const queryEvent = typeof route.query.event === 'string' ? route.query.event.trim() : ''
const configuredEvent = String(config.public.registrationEventId ?? '').trim()
const preferredEvents = [queryEvent, configuredEvent].filter(Boolean)
const eventLocked = ref(false)

// Public event picker (AFC-631): same session-free /api/calendar/public feed
// the public calendar page renders. Options are the public rows only.
interface PublicEventFeed {
  data: Array<{ id: string; title: string; date: string }>
}

const publicEvents = ref<PublicEventFeed | null>(null)
const eventsPending = ref(false)
try {
  const response = await fetch(new URL('/api/calendar/public', useRequestURL()))
  if (!response.ok) throw new Error('public event feed unavailable')
  publicEvents.value = (await response.json()) as PublicEventFeed
} catch {
  publicEvents.value = { data: [] }
}
const eventOptions = computed(() => [
  { label: 'Choose an event', value: '' },
  ...(publicEvents.value?.data ?? []).map(
    (row: { id: string; title: string; date: string }) => ({
      label: `${row.title} · ${row.date}`,
      value: row.id,
    }),
  ),
])

interface ReviewIssue {
  field: string
  message: string
}

const reviewIssues = computed<ReviewIssue[]>(() => {
  if (step.value !== 7) return []
  const parsed = registrationFormSchema.safeParse(form)
  if (parsed.success) return []
  return Object.entries(collectFieldErrors(parsed.error)).map(([field, message]) => ({
    field,
    message: String(message),
  }))
})

const submitting = ref(false)
const submitted = ref<{
  ticket_code: string | null
  registration_status: string
  confirmation?: 'sent' | 'failed' | 'skipped'
  identity?: {
    status: string
    login_email_sent: boolean
    welcome_email_sent: boolean
    account_exists: boolean
    message: string
  } | null
} | null>(null)

/** Next-step panel copy for the identity outcome behind the registration. */
const identityTitle = computed(() => {
  const status = submitted.value?.identity?.status
  if (status === 'linked') return 'We found your record'
  if (status === 'created') return 'Membership created'
  if (status === 'member-claim') return 'Membership linked'
  return 'Registration received'
})
const identityColor = computed(() => {
  const outcome = submitted.value?.identity
  if (!outcome) return 'neutral' as const
  if (
    outcome.status === 'linked' ||
    outcome.status === 'created' ||
    outcome.status === 'member-claim'
  ) {
    return outcome.login_email_sent ||
      outcome.welcome_email_sent ||
      outcome.account_exists
      ? ('success' as const)
      : ('warning' as const)
  }
  return 'neutral' as const
})
const errorMessage = ref<string | null>(null)
const fieldErrors = ref<Record<string, string>>({})

const derivedAgeGroup = computed<string | null>(() => ageGroupFromDob(form.date_of_birth))
const ageGroup = computed({
  get: () => derivedAgeGroup.value ?? form.age_group,
  set: (value: RegistrationFormInput['age_group']) => {
    if (!derivedAgeGroup.value) form.age_group = value
  },
})
watch(derivedAgeGroup, (derived: string | null) => {
  if (derived) form.age_group = derived
})

const isMinor = computed(() => ageGroup.value === 'child' || ageGroup.value === 'teen')
const showChildFields = computed(() => ageGroup.value !== 'unknown')

/* AFC-871 slice 2 stepper: 1 Event · 2 Name · 3 Contact · 4 Age · 5 Guardian · 6 Health · 7 Review. */
const STEPS = [
  { id: 1, label: 'Event' },
  { id: 2, label: 'Name' },
  { id: 3, label: 'Contact' },
  { id: 4, label: 'Age' },
  { id: 5, label: 'Guardian' },
  { id: 6, label: 'Health' },
  { id: 7, label: 'Review' },
] as const
const step = ref(1)
const stepError = ref('')

/**
 * Human verification (Cloudflare Turnstile, explicit render like the
 * WordPress form). The server requires `turnstile_token` whenever the
 * deploy sets the secret, so a submit without a solved challenge is a
 * guaranteed 400. The widget renders when the review step opens; the token
 * is minted fresh per submit attempt because tokens are one-time.
 */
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

function renderTurnstile() {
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

function ensureTurnstileScript() {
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

function resetTurnstile() {
  turnstileToken.value = ''
  try {
    const api = (window as unknown as WindowWithTurnstile).turnstile
    if (api && turnstileWidgetId.value) api.reset(turnstileWidgetId.value)
  } catch {
    // A failed reset just means the next execute mints a new token anyway.
  }
}

/** Solve the challenge now (tokens are minted at submit, not at page load). */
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

watch(step, (value: number) => {
  if (value === 7) {
    turnstileToken.value = ''
    nextTick(() => ensureTurnstileScript())
  } else {
    // Leaving review discards the one-time token: a token minted for a
    // previous visit must never silently ride a later submit.
    turnstileToken.value = ''
  }
})

const lockedEventLabel = computed(() => {
  const row = (publicEvents.value?.data ?? []).find(
    (entry: { id: string; title: string; date: string }) => entry.id === form.event,
  )
  return row ? `${row.title} · ${row.date}` : 'Selected event'
})

watch(
  publicEvents,
  (
    feed: { data: Array<{ id: string; title: string; date: string }> } | null | undefined,
  ) => {
    if (form.event) return
    const rows = feed?.data ?? []
    for (const candidate of preferredEvents) {
      if (rows.some((row) => row.id === candidate)) {
        form.event = candidate
        eventLocked.value = true
        if (step.value === 1) step.value = 2
        return
      }
    }
  },
  { immediate: true },
)

function stepValid(next: number): boolean {
  if (next === 2 && !form.event) {
    stepError.value = 'Choose an event to continue.'
    return false
  }
  if (
    next === 3 &&
    (!form.registrant_first_name.trim() || !form.registrant_last_name.trim())
  ) {
    stepError.value = 'Enter the first and last name to continue.'
    return false
  }
  if (next === 3 && form.gender !== 'male' && form.gender !== 'female') {
    stepError.value = 'Choose male or female to continue.'
    return false
  }
  if (
    next === 5 &&
    form.age_group === 'unknown' &&
    !String(form.date_of_birth ?? '').trim()
  ) {
    stepError.value = 'State the age group or date of birth to continue.'
    return false
  }
  stepError.value = ''
  return true
}

function goStep(next: number): void {
  const clamped = Math.min(7, Math.max(1, next))
  if (clamped > step.value && !stepValid(clamped)) return
  stepError.value = ''
  step.value = clamped
}

/** Step that owns a field: mirrors the section each input renders in. */
function stepOfField(field: string): number {
  if (field === 'event') return 1
  if (
    field === 'registrant_first_name' ||
    field === 'registrant_last_name' ||
    field === 'gender'
  )
    return 2
  if (field === 'email' || field === 'phone' || field === 'consent_whatsapp') return 3
  if (field === 'age_group' || field === 'date_of_birth') return 4
  if (field.startsWith('guardian_')) return 5
  if (
    field === 'medical_notes' ||
    field === 'allergies' ||
    field === 'emergency_contact_name' ||
    field === 'emergency_contact_phone'
  )
    return 6
  return 7
}

/** Move to the step holding the first errored field. */
function jumpToFirstError(fields: Record<string, string>): void {
  let target = 7
  for (const key of Object.keys(fields)) target = Math.min(target, stepOfField(key))
  step.value = target
}

async function submit() {
  submitting.value = true
  errorMessage.value = null
  fieldErrors.value = {}

  const parsed = registrationFormSchema.safeParse(form)
  if (!parsed.success) {
    fieldErrors.value = collectFieldErrors(parsed.error)
    jumpToFirstError(fieldErrors.value)
    const names = Object.keys(fieldErrors.value).join(', ')
    errorMessage.value = `Check the highlighted fields and submit again: ${names}.`
    submitting.value = false
    return
  }

  if (turnstileSiteKey && !turnstileToken.value) {
    await executeTurnstile()
    if (!turnstileToken.value) {
      errorMessage.value = 'Complete the human verification and submit again.'
      submitting.value = false
      return
    }
  }

  try {
    // `toRegistrationPayload` shapes the browser copy for audit; the server
    // route projects its own copy through `toWriterPayload` onto the writer
    // allowlist. Running the shared projector here means the payload shape a
    // registrant produces is visible in the browser for anyone auditing the
    // allowlist.
    const payload: Record<string, unknown> = {
      ...toRegistrationPayload(parsed.data as RegistrationForm),
      ...(turnstileToken.value ? { turnstile_token: turnstileToken.value } : {}),
    }
    const body = await postRegistration(payload)
    if (!body.ok) {
      fieldErrors.value = body.data?.fields ?? {}
      const lead =
        body.statusMessage || body.message || 'The registration could not be submitted.'
      const names = Object.keys(fieldErrors.value).join(', ')
      if (Object.keys(fieldErrors.value).length > 0) {
        jumpToFirstError(fieldErrors.value)
        errorMessage.value = `${lead} Check: ${names}.`
      } else {
        errorMessage.value = lead
      }
      return
    }
    submitted.value = {
      ticket_code: body.ticket_code ?? null,
      registration_status: body.registration_status ?? 'pending',
      confirmation: body.confirmation,
      identity: body.identity ?? null,
    }
  } catch {
    errorMessage.value = 'The registration could not be submitted.'
  } finally {
    submitting.value = false
    // Tokens are one-time: clear so any resubmit mints a fresh one.
    resetTurnstile()
  }
}

function collectFieldErrors(error: {
  issues: Array<{ path: PropertyKey[]; message: string }>
}) {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.')
    if (key && !fields[key]) fields[key] = issue.message
  }
  return fields
}

interface RegistrationPostResult {
  ok: boolean
  ticket_code?: string | null
  registration_status?: string
  confirmation?: 'sent' | 'failed' | 'skipped'
  identity?: {
    status: string
    login_email_sent: boolean
    welcome_email_sent: boolean
    account_exists: boolean
    message: string
  } | null
  statusMessage?: string
  message?: string
  data?: { fields?: Record<string, string> }
}

/**
 * POST with a deadline and one automatic retry on transport failure only (a
 * dropped or stalled connection on a slow network): HTTP answers — even
 * errors — are meaningful and are never retried. The retry mints a fresh
 * one-time Turnstile token, and the server replays the existing ticket for a
 * duplicate contact+event instead of double booking.
 */
async function postRegistration(
  payload: Record<string, unknown>,
  attempt = 1,
): Promise<RegistrationPostResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    const response = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    const body = (await response.json().catch(() => ({}))) as Omit<
      RegistrationPostResult,
      'ok'
    >
    return { ...body, ok: response.ok }
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError'
    if (attempt < 2 && (error instanceof TypeError || aborted)) {
      turnstileToken.value = ''
      resetTurnstile()
      await executeTurnstile()
      const retryPayload: Record<string, unknown> = {
        ...payload,
        ...(turnstileToken.value ? { turnstile_token: turnstileToken.value } : {}),
      }
      return await postRegistration(retryPayload, attempt + 1)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Event registration"
      description="No account needed. A guardian must consent to the registration of anyone under 18."
    />

    <UCard v-if="submitted">
      <div class="text-center">
        <UIcon name="i-lucide-circle-check" class="mx-auto size-10 text-green-600" />
        <h2 class="mt-3 text-lg font-semibold">Registration received</h2>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Status: <strong>{{ submitted.registration_status }}</strong>
        </p>
        <p v-if="submitted.ticket_code" class="mt-3">
          <span class="text-sm text-gray-500 dark:text-gray-400">Ticket code</span>
          <span class="ml-2 font-mono text-lg">{{ submitted.ticket_code }}</span>
        </p>
        <TicketQr
          v-if="submitted.ticket_code"
          :value="submitted.ticket_code"
          class="mt-3"
        />
        <p v-else class="mt-3 text-sm text-gray-500 dark:text-gray-400">
          The ticket code is generated by a server Flow that is not deployed yet.
        </p>
        <p
          v-if="submitted.confirmation === 'sent'"
          class="mt-2 text-sm text-gray-500 dark:text-gray-400"
        >
          A confirmation email has been sent — check your inbox for the ticket code.
        </p>
        <UAlert
          v-if="submitted.identity"
          class="mt-3 text-left"
          :color="identityColor"
          variant="subtle"
          :title="identityTitle"
          :description="submitted.identity.message"
        />
      </div>
    </UCard>

    <UCard v-else>
      <!-- AFC-871 slice 2 stepper -->
      <ol aria-label="Registration steps" class="mb-5 flex flex-wrap gap-1.5">
        <li v-for="entry in STEPS" :key="entry.id">
          <button
            type="button"
            :aria-current="step === entry.id ? 'step' : undefined"
            :class="[
              'rounded-full px-3 py-1 text-xs font-medium',
              step === entry.id
                ? 'bg-primary-950 text-white'
                : entry.id < step
                  ? 'bg-green-100 text-green-900 dark:bg-green-900 dark:text-green-100'
                  : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
            ]"
            @click="goStep(entry.id)"
          >
            {{ entry.id }} · {{ entry.label }}
          </button>
        </li>
      </ol>

      <form class="space-y-5" novalidate @submit.prevent="submit">
        <!-- Step 1: event (locked when the landing page names the event) -->
        <div v-if="step === 1">
          <div
            v-if="eventLocked && form.event"
            class="rounded-lg border border-gray-200 bg-gray-50 p-4"
          >
            <p class="text-sm text-gray-600">You are registering for</p>
            <p class="mt-1 font-semibold">{{ lockedEventLabel }}</p>
          </div>
          <UFormField
            v-else
            label="Event"
            name="event"
            required
            :error="fieldErrors.event"
          >
            <EntitySelect
              v-model="form.event"
              name="event"
              :items="eventOptions"
              placeholder="Type to find your event…"
              :loading="eventsPending"
              class="w-full"
            />
          </UFormField>
        </div>

        <!-- Step 2: name -->
        <div v-if="step === 2" class="grid gap-4 sm:grid-cols-2">
          <UFormField
            label="First name"
            name="registrant_first_name"
            required
            :error="fieldErrors.registrant_first_name"
          >
            <UInput v-model="form.registrant_first_name" class="w-full" />
          </UFormField>
          <UFormField
            label="Last name"
            name="registrant_last_name"
            required
            :error="fieldErrors.registrant_last_name"
          >
            <UInput v-model="form.registrant_last_name" class="w-full" />
          </UFormField>
          <UFormField
            label="Gender"
            name="gender"
            required
            :error="fieldErrors.gender"
            class="sm:col-span-2"
          >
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

        <!-- Step 3: contact -->
        <div v-if="step === 3" class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Email (optional)" name="email" :error="fieldErrors.email">
            <UInput v-model="form.email" type="email" class="w-full" />
          </UFormField>
          <UFormField label="Phone" name="phone" :error="fieldErrors.phone">
            <PhoneInput v-model="form.phone" name="phone" placeholder="803 123 4567" />
          </UFormField>
          <div class="sm:col-span-2">
            <UCheckbox
              v-model="form.consent_whatsapp"
              name="consent_whatsapp"
              label="Send my ticket and event updates to this WhatsApp number (optional)."
            />
            <p class="mt-1 text-xs text-gray-500">
              For a minor, this uses the guardian phone and the guardian's consent.
            </p>
          </div>
        </div>

        <!-- Step 4: age -->
        <div v-if="step === 4" class="grid gap-4 sm:grid-cols-2">
          <UFormField
            label="Age group"
            name="age_group"
            required
            :error="fieldErrors.age_group"
          >
            <USelect
              v-model="ageGroup"
              :items="[
                { label: 'Adult (36+)', value: 'adult' },
                { label: 'Youth (18–35)', value: 'youth' },
                { label: 'Teen (13–17)', value: 'teen' },
                { label: 'Child (under 13)', value: 'child' },
              ]"
              :disabled="derivedAgeGroup !== null"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Date of birth"
            name="date_of_birth"
            hint="Age group is calculated from this date; it also decides guardian consent."
            :error="fieldErrors.date_of_birth"
          >
            <UInput v-model="form.date_of_birth" type="date" class="w-full" />
          </UFormField>
        </div>

        <!-- Step 5: guardian -->
        <div v-if="step === 5">
          <template v-if="isMinor || ageGroup === 'unknown'">
            <USeparator label="Guardian consent" />
            <p class="text-sm text-gray-500 dark:text-gray-400">
              The registrant is under 18 (or the age is unstated), so a guardian has to
              consent and be reachable.
            </p>

            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField
                label="Guardian name"
                name="guardian_name"
                required
                :error="fieldErrors.guardian_name"
              >
                <UInput v-model="form.guardian_name" class="w-full" />
              </UFormField>
              <UFormField
                label="Guardian phone"
                name="guardian_phone"
                :error="fieldErrors.guardian_phone"
              >
                <PhoneInput
                  v-model="form.guardian_phone"
                  name="guardian_phone"
                  placeholder="803 123 4567"
                />
              </UFormField>
            </div>

            <UFormField
              label="Guardian email"
              name="guardian_email"
              :error="fieldErrors.guardian_email"
            >
              <UInput v-model="form.guardian_email" type="email" class="w-full" />
            </UFormField>

            <UCheckbox
              v-model="form.guardian_consent"
              name="guardian_consent"
              :error="fieldErrors.guardian_consent"
              label="I am the parent or guardian and I consent to this registration and to the church storing these details."
            />
          </template>
          <UAlert
            v-else
            color="success"
            variant="subtle"
            title="No guardian needed"
            description="The registrant is an adult, so this step is informational. Continue to health details."
          />
        </div>

        <!-- Step 6: health & emergency -->
        <div v-if="step === 6">
          <template v-if="showChildFields">
            <USeparator label="Optional" />

            <UFormField label="Allergies" name="allergies" :error="fieldErrors.allergies">
              <UTextarea v-model="form.allergies" :rows="2" class="w-full" />
            </UFormField>

            <UFormField
              label="Medical notes"
              name="medical_notes"
              hint="Only church staff permitted to see this field will read it."
              :error="fieldErrors.medical_notes"
            >
              <UTextarea v-model="form.medical_notes" :rows="3" class="w-full" />
            </UFormField>

            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField
                label="Emergency contact"
                name="emergency_contact_name"
                :error="fieldErrors.emergency_contact_name"
              >
                <UInput v-model="form.emergency_contact_name" class="w-full" />
              </UFormField>
              <UFormField
                label="Emergency phone"
                name="emergency_contact_phone"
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
          <UAlert
            v-else
            color="neutral"
            variant="subtle"
            title="Nothing to add here"
            description="State the age group on step 4 before giving medical or emergency details."
          />
        </div>

        <!-- Step 7: review -->
        <div v-if="step === 7">
          <USeparator label="Review" />
          <UAlert
            v-if="reviewIssues.length > 0"
            class="mb-3"
            color="warning"
            variant="subtle"
            title="Almost there — these still need attention"
          >
            <template #description>
              <ul class="list-disc pl-5">
                <li v-for="issue in reviewIssues" :key="issue.field">
                  <button
                    type="button"
                    class="underline hover:text-primary-600"
                    @click="jumpToFirstError({ [issue.field]: issue.message })"
                  >
                    {{ issue.message }}
                  </button>
                </li>
              </ul>
            </template>
          </UAlert>
          <dl class="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt class="text-gray-500">Event</dt>
              <dd>{{ form.event || '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Name</dt>
              <dd>{{ form.registrant_first_name }} {{ form.registrant_last_name }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Gender</dt>
              <dd>
                {{
                  form.gender === 'male'
                    ? 'Male'
                    : form.gender === 'female'
                      ? 'Female'
                      : '—'
                }}
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Email</dt>
              <dd>{{ form.email || '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Phone</dt>
              <dd>{{ form.phone || '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Age group</dt>
              <dd>{{ ageGroup }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Guardian consent</dt>
              <dd>{{ form.guardian_consent ? 'Yes' : 'No' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">WhatsApp updates</dt>
              <dd>{{ form.consent_whatsapp ? 'Yes' : 'No' }}</dd>
            </div>
          </dl>
          <UAlert
            class="mt-4"
            color="info"
            variant="subtle"
            title="What happens next"
            description="We check these details against church records. If we find you, this registration links to your record and we email you a sign-in link; otherwise we create your membership record. Either way your event place is booked right away — nothing waits on verification."
          />
        </div>

        <UAlert
          v-if="errorMessage"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :description="errorMessage"
          role="alert"
        />
        <div v-if="turnstileSiteKey" class="mt-3">
          <p class="text-sm font-medium text-gray-700 dark:text-gray-200">
            Human verification
          </p>
          <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            One quick check that you are human, solved here on this final step — nothing
            to do on steps 1–6.
          </p>
          <div ref="turnstileEl" class="mt-2" />
          <p v-if="turnstileFailed" class="mt-1 text-xs text-gray-500">
            Verification could not load. Check your connection, then submit — you can
            retry once automatically.
          </p>
        </div>
        <UAlert
          v-if="stepError"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :description="stepError"
          role="alert"
        />

        <div class="flex gap-2">
          <UButton
            v-if="step > 1"
            color="neutral"
            variant="outline"
            label="Back"
            icon="i-lucide-arrow-left"
            @click="goStep(step - 1)"
          />
          <UButton
            v-if="step < 7"
            block
            label="Continue"
            trailing-icon="i-lucide-arrow-right"
            @click="goStep(step + 1)"
          />
          <UButton
            v-else
            type="submit"
            block
            :loading="submitting"
            label="Submit registration"
            trailing-icon="i-lucide-arrow-right"
          />
        </div>
      </form>
    </UCard>
  </div>
</template>
