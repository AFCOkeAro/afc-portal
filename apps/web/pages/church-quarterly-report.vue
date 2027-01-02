<script setup lang="ts">
/** Public branch churches quarterly report form (no login, Dec 2026). */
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
} = await useAsyncData('public-quarterly-branches', () =>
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

function currentQuarterValue(): string {
  const now = new Date()
  return `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`
}
function quarterLabel(value: string): string {
  if (!/^\d{4}-Q[1-4]$/.test(value)) return value
  return `Q${value.slice(-1)} ${value.slice(0, 4)}`
}
const quarterOptions = computed(() => {
  const now = new Date()
  const year = now.getFullYear()
  const base = [year, year - 1].flatMap((y) => [1, 2, 3, 4].map((q) => `${y}-Q${q}`))
  return [...new Set([currentQuarterValue(), ...base])]
    .sort((a, b) => b.localeCompare(a))
    .map((quarter) => ({ label: quarterLabel(quarter), value: quarter }))
})

const form = reactive({
  branch: '',
  quarter: currentQuarterValue(),
  worship_activities: '',
  special_programs: '',
  outreach_evangelism: '',
  welfare_followup: '',
  member_care: '',
  infrastructure_status: '',
  ongoing_projects: '',
  recent_projects: '',
  challenges: '',
  next_quarter_plan: '',
  testimony: '',
  other_notes: '',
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
const submittedQuarter = ref('')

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

async function submit(): Promise<void> {
  errorMessage.value = ''
  fieldErrors.value = {}
  if (!form.branch) {
    errorMessage.value = 'Choose your branch.'
    return
  }
  if (!/^\d{4}-Q[1-4]$/.test(form.quarter)) {
    errorMessage.value = 'Choose the quarter.'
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
        quarter: form.quarter,
        worship_activities: form.worship_activities.trim() || null,
        special_programs: form.special_programs.trim() || null,
        outreach_evangelism: form.outreach_evangelism.trim() || null,
        welfare_followup: form.welfare_followup.trim() || null,
        member_care: form.member_care.trim() || null,
        infrastructure_status: form.infrastructure_status.trim() || null,
        ongoing_projects: form.ongoing_projects.trim() || null,
        recent_projects: form.recent_projects.trim() || null,
        challenges: form.challenges.trim() || null,
        next_quarter_plan: form.next_quarter_plan.trim() || null,
        testimony: form.testimony.trim() || null,
        other_notes: form.other_notes.trim() || null,
        turnstile_token: turnstileToken.value,
      }),
    )
    for (const file of photos.value) body.append('photos', file)
    await api.post('/api/public/church-quarterly-reports', body)
    submittedQuarter.value = form.quarter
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
  form.worship_activities = ''
  form.special_programs = ''
  form.outreach_evangelism = ''
  form.welfare_followup = ''
  form.member_care = ''
  form.infrastructure_status = ''
  form.ongoing_projects = ''
  form.recent_projects = ''
  form.challenges = ''
  form.next_quarter_plan = ''
  form.testimony = ''
  form.other_notes = ''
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
        Branch churches quarterly report
      </h1>
      <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Share your branch's quarterly return — worship and special programmes, outreach,
        welfare, infrastructure, challenges, next-quarter plan and testimony. All report
        fields are optional; only branch and quarter are required.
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
          Thank you — your {{ quarterLabel(submittedQuarter) }} branch quarterly report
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
        <UAlert
          color="info"
          variant="subtle"
          title="All report fields are optional"
          description="Only the branch and quarter identify this return. Fill what you have and submit."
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
          <UFormField label="Quarter" required :error="fieldErrors.quarter">
            <USelect v-model="form.quarter" :items="quarterOptions" class="w-full" />
          </UFormField>
        </div>

        <section class="space-y-3">
          <h2 class="text-sm font-semibold">Worship activities & special programmes</h2>
          <UFormField label="Worship activities and special programmes held">
            <UTextarea
              v-model="form.worship_activities"
              :rows="3"
              class="w-full"
              placeholder="Services, worship programmes, special programmes…"
            />
          </UFormField>
          <UFormField label="Special programmes (details, attendance, highlights)">
            <UTextarea
              v-model="form.special_programs"
              :rows="3"
              class="w-full"
              placeholder="Conventions, revivals, outreaches, special events…"
            />
          </UFormField>
        </section>

        <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Outreach — evangelism efforts</h2>
          <UFormField label="Evangelism efforts, souls won, follow-up outside the church">
            <UTextarea
              v-model="form.outreach_evangelism"
              :rows="3"
              class="w-full"
              placeholder="Street evangelism, house-to-house, crusades, souls won…"
            />
          </UFormField>
        </section>

        <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Welfare — follow-up & member care</h2>
          <UFormField label="Follow-up of new converts, visitors and members">
            <UTextarea
              v-model="form.welfare_followup"
              :rows="3"
              class="w-full"
              placeholder="Visitation, calls, converts followed up…"
            />
          </UFormField>
          <UFormField label="Member care / welfare support">
            <UTextarea
              v-model="form.member_care"
              :rows="3"
              class="w-full"
              placeholder="Care for the sick, bereaved, needy, celebrations…"
            />
          </UFormField>
        </section>

        <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Infrastructure — project status</h2>
          <UFormField label="Current project status / general infrastructure condition">
            <UTextarea
              v-model="form.infrastructure_status"
              :rows="2"
              class="w-full"
              placeholder="Auditorium, land, utilities, equipment, maintenance…"
            />
          </UFormField>
          <UFormField label="Ongoing projects">
            <UTextarea
              v-model="form.ongoing_projects"
              :rows="2"
              class="w-full"
              placeholder="Current building or renovation projects and progress…"
            />
          </UFormField>
          <UFormField label="Recent projects completed">
            <UTextarea
              v-model="form.recent_projects"
              :rows="2"
              class="w-full"
              placeholder="Projects completed recently…"
            />
          </UFormField>
        </section>

        <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Challenges, next quarter & testimony</h2>
          <UFormField label="Challenges / needs">
            <UTextarea
              v-model="form.challenges"
              :rows="2"
              class="w-full"
              placeholder="Challenges faced during the quarter…"
            />
          </UFormField>
          <UFormField label="Next quarterly plan">
            <UTextarea
              v-model="form.next_quarter_plan"
              :rows="3"
              class="w-full"
              placeholder="Plans, targets and activities for next quarter…"
            />
          </UFormField>
          <UFormField label="Testimony / notable encouragement">
            <UTextarea
              v-model="form.testimony"
              :rows="2"
              class="w-full"
              placeholder="Testimonies and encouragements from the quarter…"
            />
          </UFormField>
          <UFormField label="Any other notes">
            <UTextarea v-model="form.other_notes" :rows="2" class="w-full" />
          </UFormField>
        </section>

        <section class="space-y-2 border-t border-gray-100 pt-4 dark:border-gray-800">
          <h2 class="text-sm font-semibold">Photos (optional)</h2>
          <p class="text-xs text-gray-500">
            Attach up to 6 photos of the quarter's activities — saved in S3 and can be
            synced to the branch Google Photo Album.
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
          label="Submit quarterly report"
          :loading="submitting"
          block
        />
      </form>
    </UCard>
  </div>
</template>
