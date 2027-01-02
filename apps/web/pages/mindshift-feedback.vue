<script setup lang="ts">
/** Public MINDShift feedback form (no login). Response is stored for the selected month. */
import type { FeedbackQuestion } from '@afc/shared'

definePageMeta({ layout: 'public' })

const config = useRuntimeConfig()
const api = useApi()
const route = useRoute()

interface MonthOption {
  id: string
  month: string
  theme: string | null
  status: string
  feedback_questions?: FeedbackQuestion[]
}
const {
  data: monthsData,
  pending,
  error,
} = await useAsyncData('public-mindshift-months', () =>
  api.get<{ data: MonthOption[] }>('/api/public/mindshift-feedback').catch(() => ({
    data: [] as MonthOption[],
  })),
)
const months = computed(() => monthsData.value?.data ?? [])
const monthOptions = computed(() =>
  months.value.map((m: MonthOption) => ({
    label: `${formatMonth(m.month)}${m.theme ? ` — ${m.theme}` : ''}`,
    value: m.id,
  })),
)
function formatMonth(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

const form = reactive({
  month: '',
  respondent_name: '',
  rating: 0,
  comment: '',
  answers: {} as Record<string, unknown>,
})
const selectedMonth = computed(
  () => months.value.find((month: MonthOption) => month.id === form.month) ?? null,
)
const monthQuestions = computed<FeedbackQuestion[]>(
  () => selectedMonth.value?.feedback_questions ?? [],
)
watch(
  () => form.month,
  () => {
    form.answers = {}
  },
)

function answerFilled(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'boolean') return true
  return value !== null && value !== undefined && String(value).trim() !== ''
}
const queryMonth = typeof route.query.month === 'string' ? route.query.month.trim() : ''
watch(
  months,
  (list: MonthOption[]) => {
    if (form.month) return
    if (queryMonth) {
      const found = list.find(
        (m: MonthOption) =>
          m.id === queryMonth || String(m.month).slice(0, 7) === queryMonth,
      )
      if (found) {
        form.month = found.id
        return
      }
    }
    if (list.length > 0) form.month = list[0]!.id
  },
  { immediate: true },
)

const submitting = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
const submitted = ref(false)

// Cloudflare Turnstile (same pattern as /membership).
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
onMounted(() => nextTick(() => ensureTurnstileScript()))

async function submit(): Promise<void> {
  errorMessage.value = ''
  fieldErrors.value = {}
  if (!form.month) {
    errorMessage.value = 'Choose the MINDShift month.'
    return
  }
  if (!form.rating) {
    errorMessage.value = 'Choose a rating from 1 to 5.'
    return
  }
  const missing = monthQuestions.value.filter(
    (question: FeedbackQuestion) =>
      question.required === true && !answerFilled(form.answers[question.key]),
  )
  if (missing.length > 0) {
    errorMessage.value = `Please answer: ${missing.map((question: FeedbackQuestion) => question.label).join(', ')}.`
    return
  }
  submitting.value = true
  try {
    await executeTurnstile()
    await api.post('/api/public/mindshift-feedback', {
      month: form.month,
      respondent_name: form.respondent_name.trim() || null,
      rating: form.rating,
      comment: form.comment.trim() || null,
      answers: Object.keys(form.answers).length > 0 ? form.answers : undefined,
      turnstile_token: turnstileToken.value,
    })
    submitted.value = true
  } catch (cause) {
    const err = cause as {
      fields?: Record<string, string>
      message?: string
    }
    fieldErrors.value = err.fields ?? {}
    errorMessage.value = err.message || 'Could not send feedback — try again shortly.'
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
  form.respondent_name = ''
  form.rating = 0
  form.comment = ''
  form.answers = {}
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
  <div class="mx-auto max-w-xl px-4 py-8">
    <div class="mb-5">
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">
        MINDShift feedback
      </h1>
      <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Thank you for attending MINDShift. Share your rating and comments — it helps us
        plan the next edition.
      </p>
    </div>

    <UAlert
      v-if="error"
      color="warning"
      variant="subtle"
      title="Feedback form unavailable"
      :description="error.message"
      class="mb-4"
    />

    <UCard v-if="submitted">
      <div class="py-4 text-center">
        <UIcon name="i-lucide-check-circle-2" class="mx-auto size-10 text-green-600" />
        <h2 class="mt-2 text-lg font-semibold">Feedback received</h2>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Thank you for helping us improve MINDShift.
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
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-8"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="months.length === 0" class="py-4 text-sm text-gray-500">
        There is no MINDShift feedback window open right now. Please check back after the
        next programme.
      </p>
      <form v-else class="space-y-4" @submit.prevent="submit">
        <UAlert
          v-if="errorMessage"
          color="error"
          variant="subtle"
          title="Could not send feedback"
          :description="errorMessage"
        />
        <UFormField label="MINDShift month" required :error="fieldErrors.month">
          <USelect
            v-model="form.month"
            :items="monthOptions"
            placeholder="Choose month"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Your name (optional)" :error="fieldErrors.respondent_name">
          <UInput v-model="form.respondent_name" class="w-full" />
        </UFormField>
        <UFormField label="Rating" required :error="fieldErrors.rating">
          <div
            class="flex flex-wrap gap-2"
            role="radiogroup"
            aria-label="Rating from 1 to 5"
          >
            <UButton
              v-for="n in 5"
              :key="n"
              type="button"
              :label="`${n}`"
              :icon="form.rating >= n ? 'i-lucide-star' : undefined"
              :variant="form.rating === n ? 'solid' : 'outline'"
              :color="form.rating === n ? 'primary' : 'neutral'"
              :aria-label="`Rate ${n} out of 5`"
              @click="form.rating = n"
            />
            <span v-if="form.rating" class="self-center text-sm text-gray-500">
              {{ form.rating }}/5
            </span>
          </div>
        </UFormField>
        <FeedbackQuestionsInput
          v-if="monthQuestions.length > 0"
          v-model="form.answers"
          :questions="monthQuestions"
        />
        <UFormField
          label="Comments / suggestions (optional)"
          :error="fieldErrors.comment"
        >
          <UTextarea
            v-model="form.comment"
            :rows="4"
            placeholder="What did you enjoy? What can we improve?"
            class="w-full"
          />
        </UFormField>
        <div v-if="turnstileSiteKey">
          <div ref="turnstileEl" />
          <p v-if="turnstileFailed" class="text-xs text-red-600">
            Verification failed to load — refresh and try again.
          </p>
        </div>
        <UButton
          type="submit"
          icon="i-lucide-send"
          label="Send feedback"
          :loading="submitting"
          block
        />
      </form>
    </UCard>
  </div>
</template>
