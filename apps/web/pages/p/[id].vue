<script setup lang="ts">
/**
 * Public event landing page (AFC-828 phase 1).
 *
 * One public page per event: details + a register call-to-action that
 * lands on the existing public registration form with the event
 * preselected. Reads the session-free /api/public/events/:id feed, so the
 * only rows that ever render are visibility=public AND status=published.
 *
 * Later phases (recorded on AFC-828, not built here): resources download,
 * feedback form, registration code + QR display, blessings.
 */
definePageMeta({ layout: 'public' })

interface PublicEvent {
  id: string
  title: string
  summary: string | null
  event_type: string
  start_at: string | null
  end_at: string | null
  branch_name: string | null
  schedule: Array<{
    id: string
    session_name: string
    session_date: string
    start_time: string | null
    end_time: string | null
    venue: string | null
    speaker: string | null
    join_url: string | null
  }> | null
  event_mode?: string | null
  meeting_link?: string | null
  feedback_questions?: Array<{
    key: string
    label: string
    type: 'text' | 'textarea' | 'radio' | 'checkbox' | 'stars'
    options?: string[]
    required?: boolean
  }> | null
}

const route = useRoute()
const id = String(route.params.id ?? '')

const data = ref<{ data: PublicEvent } | null>(null)
const pending = ref(true)
const error = ref<Error | null>(null)
try {
  const response = await fetch(new URL(`/api/public/events/${id}`, useRequestURL()))
  if (!response.ok) throw new Error('That event is not available.')
  data.value = (await response.json()) as { data: PublicEvent }
} catch (cause) {
  error.value = cause instanceof Error ? cause : new Error('That event is not available.')
} finally {
  pending.value = false
}

const event = computed(() => data.value?.data ?? null)

type PublicScheduleSession = NonNullable<PublicEvent['schedule']>[number]

const hasSessionLinks = computed(() =>
  (event.value?.schedule ?? []).some((session: PublicScheduleSession) =>
    Boolean(session.join_url),
  ),
)

const scheduleDays = computed(() => {
  const sessions = event.value?.schedule ?? []
  const days = [
    ...new Set(sessions.map((session: PublicScheduleSession) => session.session_date)),
  ]
  return days.sort()
})
const scheduleDay = ref('')
watch(
  scheduleDays,
  (days: string[]) => {
    if (days.length > 0 && !days.includes(scheduleDay.value)) {
      scheduleDay.value = days[0] ?? ''
    }
  },
  { immediate: true },
)
const visibleSchedule = computed(() =>
  (event.value?.schedule ?? []).filter(
    (session: PublicScheduleSession) => session.session_date === scheduleDay.value,
  ),
)

function dayLabel(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}

function timeLabel(value: string | null): string {
  return value ? value.slice(0, 5) : ''
}

/* Fan feedback (AFC-828 phase 2): session-free submit through the
 * public proxy route. The server re-checks visibility + published
 * status; nothing renders publicly — staff read it on the event
 * Reports > Feedback tab. */
const feedback = ref({
  name: '',
  message: '',
  rating: 0,
  contact: '',
  ticket_code: '',
})
const feedbackAnswers = ref<Record<string, unknown>>({})
const feedbackQuestions = computed(() => event.value?.feedback_questions ?? [])

function toggleMulti(key: string, option: string): void {
  const current = Array.isArray(feedbackAnswers.value[key])
    ? (feedbackAnswers.value[key] as string[])
    : []
  feedbackAnswers.value[key] = current.includes(option)
    ? current.filter((o) => o !== option)
    : [...current, option]
}
const feedbackSaving = ref(false)
const feedbackError = ref('')
const feedbackDone = ref(false)
const testimony = ref({ name: '', message: '', contact: '' })
const testimonySaving = ref(false)
const testimonyError = ref('')
const testimonyDone = ref(false)

async function submitTestimony(): Promise<void> {
  if (testimony.value.message.trim() === '') {
    testimonyError.value = 'Share what happened in a sentence or two.'
    return
  }
  testimonySaving.value = true
  testimonyError.value = ''
  try {
    const response = await fetch(`/api/public/events/${id}/testimonies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(testimony.value.name.trim() === ''
          ? {}
          : { name: testimony.value.name.trim() }),
        message: testimony.value.message.trim(),
        ...(testimony.value.contact.trim() === ''
          ? {}
          : { contact: testimony.value.contact.trim() }),
      }),
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        message?: string
      }
      throw Object.assign(new Error(body.message ?? 'Could not send your testimony'), {
        data: body,
      })
    }
    testimonyDone.value = true
  } catch (cause) {
    testimonyError.value =
      (cause as { data?: { message?: string }; message?: string }).data?.message ??
      (cause as { message?: string }).message ??
      'Could not share your testimony'
  } finally {
    testimonySaving.value = false
  }
}

async function submitFeedback(): Promise<void> {
  if (feedback.value.message.trim() === '') {
    feedbackError.value = 'Tell us what stood out before sending.'
    return
  }
  feedbackSaving.value = true
  feedbackError.value = ''
  try {
    const response = await fetch(`/api/public/events/${id}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(feedback.value.name.trim() === ''
          ? {}
          : { name: feedback.value.name.trim() }),
        message: feedback.value.message.trim(),
        ...(feedback.value.rating === 0 ? {} : { rating: feedback.value.rating }),
        ...(feedback.value.contact.trim() === ''
          ? {}
          : { contact: feedback.value.contact.trim() }),
        ...(feedback.value.ticket_code.trim() === ''
          ? {}
          : { ticket_code: feedback.value.ticket_code.trim() }),
        ...(Object.keys(feedbackAnswers.value).length === 0
          ? {}
          : { answers: feedbackAnswers.value }),
      }),
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        message?: string
      }
      throw Object.assign(new Error(body.message ?? 'Could not send your feedback'), {
        data: body,
      })
    }
    feedbackDone.value = true
  } catch (cause) {
    feedbackError.value =
      (cause as { data?: { message?: string }; message?: string }).data?.message ??
      (cause as { message?: string }).message ??
      'Could not send your feedback'
  } finally {
    feedbackSaving.value = false
  }
}

/* Downloadable resources (AFC-828 phase 3): approved items only, with
 * file downloads proxied through the event route (never a bare
 * Directus URL). Drafts and rejections never reach this feed. */
interface PublicResource {
  id: string
  title: string
  kind: string
  source_type: string
  url: string | null
  file_id: string | null
}

const KIND_LABELS: Record<string, string> = {
  document: 'Document',
  spreadsheet: 'Spreadsheet',
  pdf: 'PDF',
  image: 'Image',
  video: 'Video',
  archive: 'Zip',
  other: 'Other',
}

const resourcesData = ref<{ data: PublicResource[] }>({ data: [] })
try {
  const response = await fetch(
    new URL(`/api/public/events/${id}/resources`, useRequestURL()),
  )
  if (response.ok) {
    resourcesData.value = (await response.json()) as { data: PublicResource[] }
  }
} catch {
  resourcesData.value = { data: [] }
}

const resources = computed(() => resourcesData.value?.data ?? [])

function resourceHref(item: PublicResource): string {
  if (item.source_type === 'link' && item.url) return item.url
  if (item.source_type === 'upload' && item.file_id)
    return `/api/public/events/${id}/resources/file?file=${item.file_id}`
  return '#'
}

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

function formatDate(value: string | null): string {
  if (!value) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value.slice(0, 10)
  return parsed.toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}
</script>

<template>
  <div class="mx-auto max-w-2xl px-4 py-10">
    <p v-if="pending" class="text-sm text-gray-500">Loading event…</p>
    <p v-else-if="error || !event" class="text-sm text-gray-500">
      That event was not found, or registration is not open for it.
    </p>
    <article v-else>
      <p class="text-xs font-medium uppercase tracking-wide text-gray-500">
        {{ event.event_type }}{{ event.branch_name ? ` · ${event.branch_name}` : '' }}
      </p>
      <h1 class="mt-2 text-3xl font-bold">{{ event.title }}</h1>
      <p v-if="event.start_at" class="mt-2 text-sm text-gray-600">
        {{ formatDate(event.start_at) }}
        <span
          v-if="event.end_at && event.end_at.slice(0, 10) !== event.start_at.slice(0, 10)"
        >
          — {{ formatDate(event.end_at) }}
        </span>
      </p>
      <p v-if="event.summary" class="mt-4 whitespace-pre-line text-gray-700">
        {{ event.summary }}
      </p>
      <section
        v-if="scheduleDays.length > 0"
        aria-label="Programme schedule"
        class="mt-8"
      >
        <h2 class="text-lg font-semibold">Programme schedule</h2>
        <div
          class="mt-3 flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
          role="tablist"
          aria-label="Schedule days"
        >
          <button
            v-for="day in scheduleDays"
            :key="day"
            type="button"
            role="tab"
            :aria-selected="scheduleDay === day"
            class="shrink-0 rounded-lg px-3 py-2 text-sm"
            :class="
              scheduleDay === day
                ? 'bg-gray-900 font-medium text-white dark:bg-gray-100 dark:text-gray-900'
                : 'text-gray-600 dark:text-gray-300'
            "
            @click="scheduleDay = day"
          >
            {{ dayLabel(day) }}
          </button>
        </div>
        <ul class="mt-3 space-y-2">
          <li
            v-for="session in visibleSchedule"
            :key="session.id"
            class="rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-xs text-gray-500">
                {{ timeLabel(session.start_time)
                }}<template v-if="session.end_time">
                  –{{ timeLabel(session.end_time) }}</template
                >
              </span>
              <span class="font-medium">{{ session.session_name }}</span>
              <span v-if="session.venue" class="text-xs text-gray-500">
                · {{ session.venue }}
              </span>
              <a
                v-if="session.join_url"
                :href="session.join_url"
                target="_blank"
                rel="noopener"
                class="ml-auto text-xs font-medium text-primary-600 hover:underline"
              >
                Join this session
              </a>
            </div>
          </li>
        </ul>
        <p v-if="event.meeting_link && !hasSessionLinks" class="mt-3 text-sm">
          <a
            :href="event.meeting_link"
            target="_blank"
            rel="noopener"
            class="font-medium text-primary-600 hover:underline"
          >
            Join online
          </a>
        </p>
      </section>

      <section
        aria-label="Share your feedback"
        class="mt-10 rounded-xl border border-gray-200 p-5 dark:border-gray-800"
      >
        <h2 class="text-lg font-semibold">Share your feedback</h2>
        <p v-if="feedbackDone" class="mt-2 text-sm text-green-700">
          Thank you — your words have been shared with the organisers.
        </p>
        <div v-else class="mt-3 space-y-3">
          <UFormField label="Your name (optional)">
            <UInput v-model="feedback.name" placeholder="e.g. Adaeze" class="w-full" />
          </UFormField>
          <UFormField label="What stood out?" required>
            <UTextarea
              v-model="feedback.message"
              placeholder="The choir lifted the whole hall…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Rating (optional)">
            <div class="flex gap-1" role="radiogroup" aria-label="Rating">
              <button
                v-for="star in [1, 2, 3, 4, 5]"
                :key="star"
                type="button"
                class="text-2xl"
                :class="
                  star <= feedback.rating
                    ? 'text-amber-500'
                    : 'text-gray-300 dark:text-gray-600'
                "
                :aria-label="`Rate ${star} of 5`"
                :aria-pressed="feedback.rating === star"
                @click="feedback.rating = star"
              >
                ★
              </button>
            </div>
          </UFormField>
          <div v-for="question in feedbackQuestions" :key="question.key">
            <UFormField :label="question.label" :required="question.required === true">
              <UInput
                v-if="question.type === 'text'"
                :model-value="String(feedbackAnswers[question.key] ?? '')"
                class="w-full"
                @update:model-value="feedbackAnswers[question.key] = String($event)"
              />
              <UTextarea
                v-else-if="question.type === 'textarea'"
                :model-value="String(feedbackAnswers[question.key] ?? '')"
                class="w-full"
                @update:model-value="feedbackAnswers[question.key] = String($event)"
              />
              <div
                v-else-if="question.type === 'stars'"
                class="flex gap-1"
                role="radiogroup"
                :aria-label="question.label"
              >
                <button
                  v-for="star in [1, 2, 3, 4, 5]"
                  :key="star"
                  type="button"
                  class="text-2xl"
                  :class="
                    star <= Number(feedbackAnswers[question.key] ?? 0)
                      ? 'text-amber-500'
                      : 'text-gray-300 dark:text-gray-600'
                  "
                  :aria-label="`Rate ${star} of 5`"
                  :aria-pressed="Number(feedbackAnswers[question.key] ?? 0) === star"
                  @click="feedbackAnswers[question.key] = star"
                >
                  ★
                </button>
              </div>
              <div v-else-if="question.type === 'radio'" class="space-y-1">
                <label
                  v-for="option in question.options ?? []"
                  :key="option"
                  class="flex items-center gap-2 text-sm"
                >
                  <input
                    type="radio"
                    :name="`fb-${question.key}`"
                    :checked="feedbackAnswers[question.key] === option"
                    @change="feedbackAnswers[question.key] = option"
                  />
                  {{ option }}
                </label>
              </div>
              <div v-else-if="question.type === 'checkbox'" class="space-y-1">
                <label
                  v-for="option in question.options ?? []"
                  :key="option"
                  class="flex items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    :checked="
                      Array.isArray(feedbackAnswers[question.key]) &&
                      (feedbackAnswers[question.key] as string[]).includes(option)
                    "
                    @change="toggleMulti(question.key, option)"
                  />
                  {{ option }}
                </label>
              </div>
            </UFormField>
          </div>
          <UFormField
            label="Ticket code (optional)"
            hint="Add your ticket code if you would like your feedback linked to your registration."
          >
            <UInput
              v-model="feedback.ticket_code"
              placeholder="e.g. YSTC26-XXXXXX"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Contact for follow-up (optional)">
            <UInput
              v-model="feedback.contact"
              placeholder="Phone or email"
              class="w-full"
            />
          </UFormField>
          <UButton
            label="Send feedback"
            icon="i-lucide-send"
            :loading="feedbackSaving"
            @click="submitFeedback"
          />
          <p v-if="feedbackError !== ''" class="text-sm text-red-600">
            {{ feedbackError }}
          </p>
        </div>
      </section>
      <section v-if="resources.length > 0" aria-label="Event resources" class="mt-8">
        <h2 class="text-lg font-semibold">Resources</h2>
        <ul class="mt-3 space-y-2">
          <li
            v-for="item in resources"
            :key="item.id"
            class="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
          >
            <UBadge color="neutral" variant="subtle">{{ kindLabel(item.kind) }}</UBadge>
            <span class="min-w-0 flex-1 truncate font-medium">{{ item.title }}</span>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              label="Open"
              :to="resourceHref(item)"
              :target="item.source_type === 'link' ? '_blank' : undefined"
            />
          </li>
        </ul>
      </section>
      <section
        aria-label="Share your testimony"
        class="mt-10 rounded-xl border border-gray-200 p-5 dark:border-gray-800"
      >
        <h2 class="text-lg font-semibold">Share your testimony</h2>
        <p v-if="testimonyDone" class="mt-2 text-sm text-green-700">
          Thank you — your testimony has been shared with the organisers.
        </p>
        <div v-else class="mt-3 space-y-3">
          <UFormField label="Your name (optional)">
            <UInput v-model="testimony.name" placeholder="e.g. Emeka" class="w-full" />
          </UFormField>
          <UFormField label="What happened? *" required>
            <UTextarea
              v-model="testimony.message"
              placeholder="I walked in bound and walked out free…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Contact for follow-up (optional)">
            <UInput
              v-model="testimony.contact"
              placeholder="Phone or email"
              class="w-full"
            />
          </UFormField>
          <UButton
            label="Share testimony"
            icon="i-lucide-sparkles"
            :loading="testimonySaving"
            @click="submitTestimony"
          />
          <p v-if="testimonyError !== ''" class="text-sm text-red-600">
            {{ testimonyError }}
          </p>
        </div>
      </section>
      <div class="mt-8 flex flex-wrap gap-3">
        <UButton
          :to="`/register?event=${event.id}`"
          label="Register for this event"
          icon="i-lucide-user-plus"
          size="lg"
        />
        <UButton
          to="/calendar/public"
          label="All public events"
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-days"
          size="lg"
        />
      </div>
    </article>
  </div>
</template>
