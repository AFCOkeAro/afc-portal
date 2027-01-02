<script setup lang="ts">
/** Public branch youth monthly report form (no login, Dec 2026). */
definePageMeta({ layout: 'public' })

const config = useRuntimeConfig()
const api = useApi()

interface BranchOption {
  id: string
  name: string
}
const {
  data: branchesData,
  pending: branchesPending,
  error: branchesError,
} = await useAsyncData('public-youth-monthly-branches', () =>
  api
    .get<{ data: BranchOption[] }>('/api/public/branches')
    .catch(() => ({ data: [] as BranchOption[] })),
)
const branches = computed<BranchOption[]>(() => branchesData.value?.data ?? [])
const branchItems = computed(() =>
  branches.value.map((branch: BranchOption) => ({
    label: branch.name,
    value: branch.id,
  })),
)

function currentMonthValue(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}
function formatMonth(value: string): string {
  if (!/^\d{4}-\d{2}$/.test(value)) return value
  const date = new Date(`${value}-01T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

const form = reactive({
  branch: '',
  month: currentMonthValue(),
  reporter_name: '',
  reporter_phone: '',
  youth_service_held: false,
  youth_services_count: 0,
  youth_attendance_total: 0,
  prayer_meeting_held: false,
  prayer_meetings_count: 0,
  prayer_attendance_total: 0,
  outreach_held: false,
  outreach_count: 0,
  outreach_types: '',
  souls_won: 0,
  follow_ups: 0,
  campuses_covered: '',
  campus_fellowships_count: 0,
  campus_student_attendance: 0,
  major_activities: '',
  revivals_count: 0,
  special_programs: '',
  youth_initiatives: '',
  challenges: '',
  achievements: '',
  next_month_plans: '',
})
const photos = ref<File[]>([])
const photoInput = ref<HTMLInputElement | null>(null)
const photoError = ref('')
function choosePhotos(): void {
  photoInput.value?.click()
}
function onPhotoPick(event: Event): void {
  const input = event.target as HTMLInputElement
  const picked = Array.from(input.files ?? [])
  photoError.value = ''
  if (picked.length === 0) return
  if (photos.value.length + picked.length > 6) {
    photoError.value = 'Attach at most 6 photos.'
    input.value = ''
    return
  }
  for (const file of picked) {
    if (!file.type.startsWith('image/')) {
      photoError.value = 'Photos must be image files.'
      input.value = ''
      return
    }
    if (file.size > 15 * 1024 * 1024) {
      photoError.value = 'Each photo must be 15 MB or smaller.'
      input.value = ''
      return
    }
  }
  photos.value = [...photos.value, ...picked]
  input.value = ''
}
function removePhoto(index: number): void {
  photos.value = photos.value.filter((_file: File, i: number) => i !== index)
}

const submitting = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
const submitted = ref(false)
const submittedMonth = ref('')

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

function numberOrZero(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
}

async function submit(): Promise<void> {
  errorMessage.value = ''
  fieldErrors.value = {}
  if (!form.branch) {
    errorMessage.value = 'Choose your branch.'
    return
  }
  if (!/^\d{4}-\d{2}$/.test(form.month)) {
    errorMessage.value = 'Choose the month.'
    return
  }
  submitting.value = true
  try {
    await executeTurnstile()
    const body = new FormData()
    body.append(
      'payload',
      JSON.stringify({
        branch: form.branch,
        report_month: form.month,
        reporter_name: form.reporter_name.trim() || null,
        reporter_phone: form.reporter_phone.trim() || null,
        youth_service_held: form.youth_service_held,
        youth_services_count: form.youth_service_held
          ? numberOrZero(form.youth_services_count)
          : 0,
        youth_attendance_total: form.youth_service_held
          ? numberOrZero(form.youth_attendance_total)
          : 0,
        prayer_meeting_held: form.prayer_meeting_held,
        prayer_meetings_count: form.prayer_meeting_held
          ? numberOrZero(form.prayer_meetings_count)
          : 0,
        prayer_attendance_total: form.prayer_meeting_held
          ? numberOrZero(form.prayer_attendance_total)
          : 0,
        outreach_held: form.outreach_held,
        outreach_count: form.outreach_held ? numberOrZero(form.outreach_count) : 0,
        outreach_types: form.outreach_types.trim() || null,
        souls_won: numberOrZero(form.souls_won),
        follow_ups: numberOrZero(form.follow_ups),
        campuses_covered: form.campuses_covered.trim() || null,
        campus_fellowships_count: numberOrZero(form.campus_fellowships_count),
        campus_student_attendance: numberOrZero(form.campus_student_attendance),
        major_activities: form.major_activities.trim() || null,
        revivals_count: numberOrZero(form.revivals_count),
        special_programs: form.special_programs.trim() || null,
        youth_initiatives: form.youth_initiatives.trim() || null,
        challenges: form.challenges.trim() || null,
        achievements: form.achievements.trim() || null,
        next_month_plans: form.next_month_plans.trim() || null,
        turnstile_token: turnstileToken.value,
      }),
    )
    for (const file of photos.value) body.append('photos', file)
    await api.post('/api/public/youth-monthly-reports', body)
    submittedMonth.value = form.month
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
  photos.value = []
  photoError.value = ''
  form.reporter_name = ''
  form.reporter_phone = ''
  form.youth_service_held = false
  form.youth_services_count = 0
  form.youth_attendance_total = 0
  form.prayer_meeting_held = false
  form.prayer_meetings_count = 0
  form.prayer_attendance_total = 0
  form.outreach_held = false
  form.outreach_count = 0
  form.outreach_types = ''
  form.souls_won = 0
  form.follow_ups = 0
  form.campuses_covered = ''
  form.campus_fellowships_count = 0
  form.campus_student_attendance = 0
  form.major_activities = ''
  form.revivals_count = 0
  form.special_programs = ''
  form.youth_initiatives = ''
  form.challenges = ''
  form.achievements = ''
  form.next_month_plans = ''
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
    <div class="mb-5">
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">
        Branch youth monthly report
      </h1>
      <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Share your branch's monthly youth return — services, prayer, outreach, campus,
        programmes and reflections. Only branch and month are required; attach up to 6
        photos if you have them.
      </p>
    </div>

    <UAlert
      v-if="branchesError"
      color="warning"
      variant="subtle"
      title="Branch list unavailable"
      description="The branch list could not be loaded right now. Please try again shortly."
      class="mb-4"
    />

    <UCard v-if="submitted">
      <div class="py-4 text-center">
        <UIcon name="i-lucide-check-circle-2" class="mx-auto size-10 text-green-600" />
        <h2 class="mt-2 text-lg font-semibold">Report received</h2>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Thank you — your {{ formatMonth(submittedMonth) }} branch youth monthly report
          has been submitted.
        </p>
        <UButton
          class="mt-4"
          color="neutral"
          variant="outline"
          label="Submit another report"
          @click="submitAnother"
        />
      </div>
    </UCard>

    <UCard v-else>
      <div
        v-if="branchesPending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-8"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <form v-else class="space-y-5" @submit.prevent="submit">
        <UAlert
          v-if="errorMessage"
          color="error"
          variant="subtle"
          title="Could not send the report"
          :description="errorMessage"
        />
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Branch" required :error="fieldErrors.branch">
            <USelect
              v-model="form.branch"
              :items="branchItems"
              placeholder="Choose your branch"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Month" required :error="fieldErrors.report_month">
            <UInput v-model="form.month" type="month" class="w-full" />
          </UFormField>
          <UFormField label="Reporter's full name" :error="fieldErrors.reporter_name">
            <UInput v-model="form.reporter_name" class="w-full" />
          </UFormField>
          <UFormField label="Reporter's phone" :error="fieldErrors.reporter_phone">
            <UInput v-model="form.reporter_phone" type="tel" class="w-full" />
          </UFormField>
        </div>

        <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Services & prayer</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
              <label class="flex items-center gap-2 text-sm font-medium">
                <input
                  v-model="form.youth_service_held"
                  type="checkbox"
                  class="size-4 accent-primary-600"
                />
                Youth service held
              </label>
              <div v-if="form.youth_service_held" class="mt-3 grid grid-cols-2 gap-2">
                <UFormField label="Number of services">
                  <UInput
                    v-model.number="form.youth_services_count"
                    type="number"
                    min="0"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Total attendance">
                  <UInput
                    v-model.number="form.youth_attendance_total"
                    type="number"
                    min="0"
                    class="w-full"
                  />
                </UFormField>
              </div>
            </div>
            <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
              <label class="flex items-center gap-2 text-sm font-medium">
                <input
                  v-model="form.prayer_meeting_held"
                  type="checkbox"
                  class="size-4 accent-primary-600"
                />
                Prayer meeting held
              </label>
              <div v-if="form.prayer_meeting_held" class="mt-3 grid grid-cols-2 gap-2">
                <UFormField label="Number of times held">
                  <UInput
                    v-model.number="form.prayer_meetings_count"
                    type="number"
                    min="0"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Total attendance">
                  <UInput
                    v-model.number="form.prayer_attendance_total"
                    type="number"
                    min="0"
                    class="w-full"
                  />
                </UFormField>
              </div>
            </div>
          </div>
        </section>

        <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Outreach & campus</h2>
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <label class="flex items-center gap-2 text-sm font-medium">
              <input
                v-model="form.outreach_held"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              Evangelism / outreach held
            </label>
            <div v-if="form.outreach_held" class="mt-3 grid gap-3 sm:grid-cols-2">
              <UFormField label="Number of outreaches">
                <UInput
                  v-model.number="form.outreach_count"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Type of outreach">
                <UInput
                  v-model="form.outreach_types"
                  placeholder="Street, Campus, Visitation, Online…"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Souls won">
                <UInput
                  v-model.number="form.souls_won"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Follow-ups">
                <UInput
                  v-model.number="form.follow_ups"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Campuses covered">
              <UInput
                v-model="form.campuses_covered"
                placeholder="Campuses / institutions reached"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Revivals held">
              <UInput
                v-model.number="form.revivals_count"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Campus fellowships">
              <UInput
                v-model.number="form.campus_fellowships_count"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Campus student attendance">
              <UInput
                v-model.number="form.campus_student_attendance"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
          </div>
        </section>

        <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Programmes & reflections</h2>
          <UFormField label="Major activities">
            <UTextarea v-model="form.major_activities" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Special programmes">
            <UTextarea v-model="form.special_programs" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Youth initiatives">
            <UTextarea v-model="form.youth_initiatives" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Challenges">
            <UTextarea v-model="form.challenges" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Achievements">
            <UTextarea v-model="form.achievements" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Next month plans">
            <UTextarea v-model="form.next_month_plans" :rows="2" class="w-full" />
          </UFormField>
        </section>

        <section class="space-y-2 border-t border-gray-100 pt-4 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Photos (optional)</h2>
          <p class="text-xs text-gray-500">
            Attach up to 6 photos of the month's activities — saved in S3 and can be
            synced to the Google Photo Album.
          </p>
          <input
            ref="photoInput"
            type="file"
            accept="image/*"
            multiple
            class="hidden"
            @change="onPhotoPick"
          />
          <UButton
            type="button"
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-images"
            label="Add photos"
            @click="choosePhotos"
          />
          <p v-if="photoError" class="text-xs text-red-600">{{ photoError }}</p>
          <ul
            v-if="photos.length > 0"
            class="space-y-1 text-xs text-gray-600 dark:text-gray-300"
          >
            <li
              v-for="(file, index) in photos"
              :key="`${file.name}-${index}`"
              class="flex items-center gap-2 rounded border border-gray-200 px-2 py-1 dark:border-gray-800"
            >
              <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
              <span class="text-gray-400"
                >{{ Math.max(1, Math.round(file.size / 1024)) }} KB</span
              >
              <UButton
                type="button"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-x"
                :aria-label="`Remove ${file.name}`"
                @click="removePhoto(index)"
              />
            </li>
          </ul>
        </section>

        <div v-if="turnstileSiteKey">
          <div ref="turnstileEl" />
          <p v-if="turnstileFailed" class="text-xs text-red-600">
            Verification failed to load — refresh and try again.
          </p>
        </div>
        <UButton
          type="submit"
          icon="i-lucide-send"
          label="Submit monthly report"
          :loading="submitting"
        />
      </form>
    </UCard>
  </div>
</template>
