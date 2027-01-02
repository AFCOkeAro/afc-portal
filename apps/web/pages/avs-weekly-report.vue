<script setup lang="ts">
/** Public AVS secretary weekly school visitation report (no login). */
import { outreachWeekStartKey } from '@afc/shared'

definePageMeta({ layout: 'public' })

const config = useRuntimeConfig()

interface LocationOption {
  id: string
  name: string
  branch_name: string | null
  category: string | null
}
const locations = ref<LocationOption[]>([])
const locationsPending = ref(true)
const locationsError = ref('')

function currentWeekStart(): string {
  return outreachWeekStartKey(new Date())
}

const form = reactive({
  location: '',
  week_start: currentWeekStart(),
  secretary_name: '',
  visited: true,
  nothing_to_report: false,
  challenges: '',
  victories: '',
  notes: '',
})
interface SecretarySuggestion {
  id: string
  name: string
  role_label: string
  branch_name: string | null
}
const secretarySuggestions = ref<SecretarySuggestion[]>([])
const secretarySearchOpen = ref(false)
const secretarySearchPending = ref(false)
const secretarySearchDone = ref(false)
let secretaryTimer: ReturnType<typeof setTimeout> | undefined
let secretaryRequestId = 0

async function searchSecretaries(query: string): Promise<void> {
  const requestId = ++secretaryRequestId
  secretarySearchPending.value = true
  try {
    const response = await fetch(
      `/api/public/avs-secretary-search?q=${encodeURIComponent(query)}`,
    )
    if (!response.ok) throw new Error('search unavailable')
    const payload = (await response.json()) as { data?: SecretarySuggestion[] }
    if (requestId !== secretaryRequestId) return
    secretarySuggestions.value = Array.isArray(payload.data) ? payload.data : []
    secretarySearchDone.value = true
  } catch {
    if (requestId === secretaryRequestId) {
      secretarySuggestions.value = []
      secretarySearchDone.value = true
    }
  } finally {
    if (requestId === secretaryRequestId) secretarySearchPending.value = false
  }
}

function onSecretaryInput(value: unknown): void {
  const text = String(value ?? '')
  form.secretary_name = text
  secretarySearchOpen.value = true
  if (secretaryTimer) clearTimeout(secretaryTimer)
  const query = text.trim()
  if (query.length < 2) {
    secretarySuggestions.value = []
    secretarySearchDone.value = false
    secretarySearchPending.value = false
    return
  }
  secretarySearchPending.value = true
  secretaryTimer = setTimeout(() => void searchSecretaries(query), 250)
}

function pickSecretary(suggestion: SecretarySuggestion): void {
  if (secretaryTimer) clearTimeout(secretaryTimer)
  secretaryRequestId += 1
  form.secretary_name = suggestion.name
  secretarySuggestions.value = []
  secretarySearchDone.value = false
  secretarySearchPending.value = false
  secretarySearchOpen.value = false
}

function onSecretaryFocus(): void {
  secretarySearchOpen.value = true
  if (form.secretary_name.trim().length >= 2) onSecretaryInput(form.secretary_name)
}

const locationItems = computed<Array<{ label: string; value: string }>>(() =>
  locations.value.map((row: LocationOption) => ({
    label: row.branch_name ? `${row.name} — ${row.branch_name}` : row.name,
    value: row.id,
  })),
)

async function loadLocations(): Promise<void> {
  locationsPending.value = true
  locationsError.value = ''
  try {
    const response = await fetch('/api/public/outreach-locations')
    if (!response.ok) throw new Error('locations unavailable')
    const res = (await response.json()) as { data?: LocationOption[] }
    locations.value = Array.isArray(res.data) ? res.data : []
    if (!form.location && locations.value[0]) form.location = locations.value[0].id
  } catch {
    locationsError.value = 'Could not load the school list. Please try again shortly.'
  } finally {
    locationsPending.value = false
  }
}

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
  const apiTurnstile = (window as unknown as WindowWithTurnstile).turnstile
  if (!apiTurnstile) return
  try {
    turnstileWidgetId.value = apiTurnstile.render(turnstileEl.value, {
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
    const apiTurnstile = (window as unknown as WindowWithTurnstile).turnstile
    if (!turnstileSiteKey || !apiTurnstile || !turnstileWidgetId.value) {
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
      apiTurnstile.execute(turnstileWidgetId.value)
    } catch {
      pendingTurnstileResolve = null
      done()
    }
  })
}
onMounted(() => {
  void loadLocations()
  void nextTick(() => ensureTurnstileScript())
})

const submitting = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
const submitted = ref(false)
const submittedSchool = ref('')
const submittedWeek = ref('')

async function submit(): Promise<void> {
  errorMessage.value = ''
  fieldErrors.value = {}
  if (!form.location) {
    errorMessage.value = 'Choose the school / outreach location.'
    return
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.week_start)) {
    errorMessage.value = 'Choose the week starting date.'
    return
  }
  if (
    form.visited &&
    !form.nothing_to_report &&
    !form.challenges.trim() &&
    !form.victories.trim() &&
    !form.notes.trim()
  ) {
    errorMessage.value =
      'Add a challenge or victory, or tick “Visited — nothing to report”.'
    return
  }
  submitting.value = true
  try {
    await executeTurnstile()
    const response = await fetch('/api/public/outreach-weekly-reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        location: form.location,
        week_start: form.week_start,
        secretary_name: form.secretary_name.trim() || null,
        visited: form.visited,
        nothing_to_report: form.nothing_to_report,
        challenges: form.challenges.trim() || null,
        victories: form.victories.trim() || null,
        notes: form.notes.trim() || null,
        turnstile_token: turnstileToken.value,
      }),
    })
    const payload = (await response.json().catch(() => ({}))) as {
      data?: { week_start?: string }
      message?: string
      fields?: Record<string, string>
    }
    if (!response.ok) {
      throw {
        fields: payload.fields,
        data: payload,
        message: payload.message,
      }
    }
    submittedSchool.value =
      locations.value.find((row: LocationOption) => row.id === form.location)?.name ??
      'School'
    submittedWeek.value = payload.data?.week_start ?? form.week_start
    submitted.value = true
  } catch (cause) {
    const err = cause as {
      fields?: Record<string, string>
      message?: string
      data?: { fields?: Record<string, string>; message?: string }
    }
    fieldErrors.value = err.fields ?? err.data?.fields ?? {}
    errorMessage.value =
      err.message || err.data?.message || 'Could not send the report — try again shortly.'
    if (turnstileWidgetId.value) {
      try {
        ;(window as unknown as WindowWithTurnstile).turnstile?.reset(
          turnstileWidgetId.value,
        )
      } catch {
        // ignore
      }
    }
  } finally {
    submitting.value = false
  }
}

function submitAnother(): void {
  submitted.value = false
  form.challenges = ''
  form.victories = ''
  form.notes = ''
  form.nothing_to_report = false
  form.visited = true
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
  <div class="mx-auto max-w-2xl px-4 py-8">
    <div class="mb-5">
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">
        AVS weekly report
      </h1>
      <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Secretaries can log the weekly school visitation report here — no portal login
        needed. Choose the school, week starting Monday, then record challenges and
        victories or mark visited with nothing to report.
      </p>
    </div>

    <UAlert
      v-if="locationsError"
      color="warning"
      variant="subtle"
      title="School list unavailable"
      :description="locationsError"
      class="mb-4"
    />

    <UCard v-if="submitted">
      <div class="py-4 text-center">
        <UIcon name="i-lucide-check-circle-2" class="mx-auto size-10 text-green-600" />
        <h2 class="mt-2 text-lg font-semibold">Weekly report received</h2>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
          {{ submittedSchool }} · week starting {{ submittedWeek }}
        </p>
        <UButton
          class="mt-4"
          color="neutral"
          variant="outline"
          label="Submit another"
          @click="submitAnother"
        />
      </div>
    </UCard>

    <UCard v-else>
      <div
        v-if="locationsPending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-8"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="locations.length === 0" class="py-4 text-sm text-gray-500">
        No active outreach schools are configured yet. Ask the AVS coordinator to add one.
      </p>
      <form v-else class="space-y-4" @submit.prevent="submit">
        <UAlert
          v-if="errorMessage"
          color="error"
          variant="subtle"
          title="Could not send the report"
          :description="errorMessage"
        />
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField
            label="School / outreach location"
            required
            :error="fieldErrors.location"
          >
            <USelect
              v-model="form.location"
              :items="locationItems"
              placeholder="Choose a school"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Week starting (Monday)"
            required
            :error="fieldErrors.week_start"
          >
            <UInput v-model="form.week_start" type="date" class="w-full" />
          </UFormField>
        </div>
        <UFormField label="Secretary name (optional)" :error="fieldErrors.secretary_name">
          <div class="relative">
            <UInput
              :model-value="form.secretary_name"
              class="w-full"
              placeholder="Type at least 2 letters of your name"
              autocomplete="off"
              aria-label="Secretary name"
              @update:model-value="onSecretaryInput"
              @focus="onSecretaryFocus"
              @blur="secretarySearchOpen = false"
            />
            <div
              v-if="
                secretarySearchOpen &&
                form.secretary_name.trim().length >= 2 &&
                (secretarySearchPending ||
                  secretarySearchDone ||
                  secretarySuggestions.length > 0)
              "
              class="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900"
            >
              <p v-if="secretarySearchPending" class="px-3 py-2 text-xs text-gray-500">
                Searching…
              </p>
              <p
                v-else-if="secretarySuggestions.length === 0"
                class="px-3 py-2 text-xs text-gray-500"
              >
                No matching secretary, teacher, minister or pastor.
              </p>
              <ul v-else class="max-h-64 overflow-y-auto">
                <li v-for="suggestion in secretarySuggestions" :key="suggestion.id">
                  <button
                    type="button"
                    class="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
                    @mousedown.prevent="pickSecretary(suggestion)"
                  >
                    <span class="font-medium">{{ suggestion.name }}</span>
                    <span class="text-xs text-gray-500">
                      {{ suggestion.role_label
                      }}<template v-if="suggestion.branch_name">
                        · {{ suggestion.branch_name }}</template
                      >
                    </span>
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </UFormField>
        <div class="grid gap-2 sm:grid-cols-2">
          <label class="flex items-center gap-2 text-sm">
            <UCheckbox v-model="form.visited" aria-label="School visited" />
            School visited this week
          </label>
          <label class="flex items-center gap-2 text-sm">
            <UCheckbox
              v-model="form.nothing_to_report"
              :disabled="!form.visited"
              aria-label="Visited but nothing to report"
            />
            Visited — nothing to report
          </label>
        </div>
        <UFormField label="Challenges" :error="fieldErrors.challenges">
          <UTextarea
            v-model="form.challenges"
            :rows="3"
            class="w-full"
            :disabled="form.nothing_to_report || !form.visited"
            placeholder="What challenges came up during visitation?"
          />
        </UFormField>
        <UFormField label="Victories / testimonies">
          <UTextarea
            v-model="form.victories"
            :rows="3"
            class="w-full"
            :disabled="form.nothing_to_report || !form.visited"
            placeholder="What victories or testimonies came from the visit?"
          />
        </UFormField>
        <UFormField label="Additional notes">
          <UInput v-model="form.notes" class="w-full" placeholder="Optional note" />
        </UFormField>
        <div v-if="turnstileSiteKey">
          <div ref="turnstileEl" />
          <p v-if="turnstileFailed" class="text-xs text-red-600">
            Verification failed to load — refresh and try again.
          </p>
        </div>
        <UButton
          type="submit"
          icon="i-lucide-save"
          label="Save weekly report"
          :loading="submitting"
          block
        />
      </form>
    </UCard>
  </div>
</template>
