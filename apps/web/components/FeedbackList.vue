<script setup lang="ts">
/**
 * Feedback list (AFC-828 phase 2): scoped staff view of fan submissions
 * for one event, newest first. Ratings render as stars; contact details
 * stay in-staff (the public never lists feedback).
 */
import type { FeedbackQuestion } from '@afc/shared'
import { normalizeFeedbackQuestions } from '~/utils/feedback-questions'

interface Props {
  eventId: string
  /** Show the questions editor + public-link sharing (event editors). */
  canManage?: boolean
  /** Use organiser-scoped feedback endpoints instead of staff events routes. */
  organiser?: boolean
}

const props = defineProps<Props>()

const api = useApi()

interface FeedbackRow {
  id: string
  source?: string | null
  branch: string | null
  zone: string | null
  branch_name: string | null
  zone_name: string | null
  name: string | null
  message: string | null
  rating: number | null
  contact: string | null
  answers: Record<string, unknown> | null
  ticket_code: string | null
  registration: string | null
  created_at: string
}

const rows = ref<FeedbackRow[]>([])
const pending = ref(false)
const error = ref('')

function stars(rating: number | null): string {
  if (rating === null) return ''
  return '★'.repeat(rating) + '☆'.repeat(5 - rating)
}

async function loadFeedback(): Promise<void> {
  pending.value = true
  error.value = ''
  try {
    const endpoint = props.organiser
      ? `/api/organiser/events/${props.eventId}/feedback`
      : `/api/events/${props.eventId}/feedback`
    const res = await api.get<{
      data: FeedbackRow[]
      meta?: {
        feedback_questions?: FeedbackQuestion[]
        feedback_whatsapp_mode?: boolean
      }
    }>(endpoint)
    rows.value = res.data ?? []
    if (props.organiser && res.meta) {
      questions.value = Array.isArray(res.meta.feedback_questions)
        ? res.meta.feedback_questions
        : []
      whatsappMode.value = res.meta.feedback_whatsapp_mode === true
    }
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not load feedback'
  } finally {
    pending.value = false
  }
}

const questions = ref<FeedbackQuestion[]>([])
const whatsappMode = ref(false)
const questionsSaving = ref(false)
const questionsError = ref('')
const questionsSaved = ref(false)
const linkCopied = ref(false)
const publicLink = computed(
  () =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${props.eventId}`,
)

async function loadQuestions(): Promise<void> {
  if (props.organiser) return
  try {
    // GET /api/events/:id returns the event object directly (no { data } envelope).
    const res = await api.get<{
      feedback_questions?: FeedbackQuestion[]
      feedback_whatsapp_mode?: boolean
    }>(`/api/events/${props.eventId}`)
    questions.value = Array.isArray(res.feedback_questions) ? res.feedback_questions : []
    whatsappMode.value = res.feedback_whatsapp_mode === true
  } catch {
    questions.value = []
    whatsappMode.value = false
  }
}

async function saveQuestions(): Promise<void> {
  questionsSaving.value = true
  questionsError.value = ''
  questionsSaved.value = false
  try {
    const normalized = normalizeFeedbackQuestions(questions.value)
    await api.patch(`/api/events/${props.eventId}/feedback-questions`, {
      feedback_questions: normalized,
      feedback_whatsapp_mode: whatsappMode.value,
    })
    questions.value = normalized
    questionsSaved.value = true
  } catch (cause) {
    questionsError.value =
      (cause as { message?: string }).message ?? 'Could not save the questions'
  } finally {
    questionsSaving.value = false
  }
}

async function copyPublicLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(publicLink.value)
    linkCopied.value = true
    setTimeout(() => {
      linkCopied.value = false
    }, 2500)
  } catch {
    // Clipboard unavailable — the link stays visible to copy manually.
  }
}

function answerText(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === true) return 'Yes'
  if (value === false) return 'No'
  return String(value ?? '')
}
function questionLabel(key: string): string {
  const isNote = key.endsWith('__note')
  const baseKey = isNote ? key.slice(0, -6) : key
  const label =
    questions.value.find((question: FeedbackQuestion) => question.key === baseKey)
      ?.label ?? baseKey
  return isNote ? `${label} (note)` : label
}

onMounted(() => {
  void loadFeedback()
  void loadQuestions()
})
</script>

<template>
  <div>
    <div
      class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm dark:border-green-900 dark:bg-green-950"
    >
      <span class="flex-1">
        The public feedback form stays available for email, SMS and other channels — share
        this link for those. For WhatsApp, turn on WhatsApp reply collection below;
        replies from registered numbers are saved directly as feedback.
        <span class="mt-1 block truncate font-mono text-xs">{{ publicLink }}</span>
      </span>
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-lucide-copy"
        :label="linkCopied ? 'Copied!' : 'Copy link'"
        @click="copyPublicLink"
      />
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-lucide-external-link"
        label="Open"
        :to="publicLink"
        target="_blank"
      />
    </div>

    <UCard v-if="canManage" class="mb-3">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">Feedback questions</h3>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-layout-template"
            label="Template manager"
            to="/events/feedback-templates"
            target="_blank"
          />
        </div>
      </template>
      <p class="text-xs text-gray-500">
        Tap-friendly extra questions on the public form, in order. The form always asks
        name, overall stars, optional comment and contact; participants can also add their
        ticket code to link their registration. Questions stay editable — save to update
        the public form immediately.
      </p>
      <div class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
        <UCheckbox
          v-model="whatsappMode"
          label="Collect WhatsApp feedback via replies (instead of WhatsApp link form)"
        />
        <p class="mt-1 text-xs text-gray-500">
          When on, inbound WhatsApp replies from this event's registered phone numbers are
          saved as feedback. The link form above stays open for email, SMS and other
          channels.
        </p>
      </div>
      <div class="mt-3">
        <FeedbackQuestionEditor v-model="questions" />
        <p v-if="questionsError !== ''" class="mt-2 text-sm text-red-600">
          {{ questionsError }}
        </p>
        <p v-else-if="questionsSaved" class="mt-2 text-sm text-green-700">
          Feedback settings saved — the public form updates immediately.
        </p>
        <div class="mt-3 flex gap-2">
          <UButton
            size="sm"
            icon="i-lucide-save"
            label="Save feedback settings"
            :loading="questionsSaving"
            @click="saveQuestions"
          />
        </div>
      </div>
    </UCard>

    <UCard v-if="rows.length > 0" class="mb-3">
      <template #header>
        <h3 class="text-sm font-semibold">Feedback analysis</h3>
      </template>
      <FeedbackAnalysis :rows="rows" :questions="questions" />
    </UCard>

    <p v-if="pending" role="status" aria-live="polite" class="text-sm text-gray-500">
      Loading feedback…
    </p>
    <p v-else-if="error !== ''" class="text-sm text-red-600">{{ error }}</p>
    <div v-else-if="rows.length === 0">
      <EmptyState
        title="No feedback yet"
        description="Participant feedback collected for this programme will appear here."
      />
    </div>
    <ul v-else class="space-y-2">
      <li
        v-for="row in rows"
        :key="row.id"
        class="rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">{{ row.name ?? 'Anonymous' }}</span>
          <UBadge
            v-if="row.source === 'whatsapp'"
            color="success"
            variant="subtle"
            size="xs"
          >
            WhatsApp
          </UBadge>
          <span
            v-if="row.rating !== null"
            class="text-amber-500"
            :aria-label="`Rated ${row.rating} of 5`"
          >
            {{ stars(row.rating) }}
          </span>
          <span class="ml-auto text-xs text-gray-500">{{
            row.created_at.slice(0, 10)
          }}</span>
        </div>
        <p v-if="row.message" class="mt-1 text-gray-700 dark:text-gray-300">
          {{ row.message }}
        </p>
        <p v-if="row.branch_name || row.zone_name" class="mt-1 text-xs text-gray-500">
          Branch: {{ row.branch_name ?? 'Unassigned' }}
          <template v-if="row.zone_name"> · Zone: {{ row.zone_name }}</template>
        </p>
        <p v-if="row.contact" class="mt-1 text-xs text-gray-500">
          Contact: {{ row.contact }}
        </p>
        <p v-if="row.registration" class="mt-1 text-xs text-green-700">
          Linked to a registration{{ row.ticket_code ? ` (${row.ticket_code})` : '' }}
        </p>
        <dl
          v-if="row.answers && Object.keys(row.answers).length > 0"
          class="mt-1 space-y-0.5 text-xs text-gray-600 dark:text-gray-300"
        >
          <div v-for="(value, key) in row.answers" :key="key" class="flex gap-1">
            <dt class="font-medium">{{ questionLabel(String(key)) }}:</dt>
            <dd>{{ answerText(value) }}</dd>
          </div>
        </dl>
      </li>
    </ul>
  </div>
</template>
