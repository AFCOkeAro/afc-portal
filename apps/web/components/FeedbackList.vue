<script setup lang="ts">
/**
 * Feedback list (AFC-828 phase 2): scoped staff view of fan submissions
 * for one event, newest first. Ratings render as stars; contact details
 * stay in-staff (the public never lists feedback).
 */
interface Props {
  eventId: string
  /** Show the questions editor + public-link sharing (event editors). */
  canManage?: boolean
}

interface FeedbackQuestion {
  key: string
  label: string
  type: 'text' | 'textarea' | 'radio' | 'checkbox' | 'stars'
  options?: string[]
  required?: boolean
}

const props = defineProps<Props>()

const api = useApi()

interface FeedbackRow {
  id: string
  name: string | null
  message: string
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
    const res = await api.get<{ data: FeedbackRow[] }>(
      `/api/events/${props.eventId}/feedback`,
    )
    rows.value = res.data ?? []
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not load feedback'
  } finally {
    pending.value = false
  }
}

const questions = ref<FeedbackQuestion[]>([])
const questionsSaving = ref(false)
const questionsError = ref('')
const questionsSaved = ref(false)
const linkCopied = ref(false)
const publicLink = computed(
  () =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${props.eventId}`,
)

async function loadQuestions(): Promise<void> {
  try {
    const res = await api.get<{ data: { feedback_questions?: FeedbackQuestion[] } }>(
      `/api/events/${props.eventId}`,
    )
    questions.value = Array.isArray(res.data?.feedback_questions)
      ? res.data.feedback_questions
      : []
  } catch {
    questions.value = []
  }
}

function addQuestion(): void {
  questions.value.push({
    key: `q${questions.value.length + 1}`,
    label: '',
    type: 'text',
    required: false,
  })
}

function removeQuestion(index: number): void {
  questions.value.splice(index, 1)
}

async function saveQuestions(): Promise<void> {
  questionsSaving.value = true
  questionsError.value = ''
  questionsSaved.value = false
  try {
    await api.patch(`/api/events/${props.eventId}/feedback-questions`, {
      feedback_questions: questions.value.map((q: FeedbackQuestion, i: number) => ({
        ...q,
        key: q.key.trim() || `q${i + 1}`,
        options:
          q.type === 'radio'
            ? (q.options ?? []).filter((o: string) => o.trim() !== '')
            : undefined,
      })),
    })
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

onMounted(() => {
  void loadFeedback()
  if (props.canManage) void loadQuestions()
})
</script>

<template>
  <div>
    <div
      class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm dark:border-green-900 dark:bg-green-950"
    >
      <span class="flex-1">
        People can send feedback on the public event page — share this link to ask for it.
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
        <h3 class="text-sm font-semibold">Feedback questions</h3>
      </template>
      <p class="text-xs text-gray-500">
        Extra questions on the public form, in order. Name, message, star rating and
        contact are always asked; participants can also add their ticket code to link
        their registration.
      </p>
      <div class="mt-3 space-y-3">
        <div
          v-for="(question, index) in questions"
          :key="index"
          class="grid gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]"
        >
          <UFormField label="Question">
            <UInput
              v-model="question.label"
              placeholder="e.g. How was the teaching?"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Type">
            <USelect
              v-model="question.type"
              :items="[
                { label: 'Short text', value: 'text' },
                { label: 'Long text', value: 'textarea' },
                { label: 'One choice', value: 'radio' },
                { label: 'Checkboxes', value: 'checkbox' },
                { label: 'Stars 1–5', value: 'stars' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="question.type === 'radio' || question.type === 'checkbox'"
            label="Options (comma-separated)"
          >
            <UInput
              :model-value="(question.options ?? []).join(', ')"
              placeholder="Yes, No, Maybe"
              class="w-full"
              @update:model-value="
                question.options = String($event)
                  .split(',')
                  .map((o) => o.trim())
              "
            />
          </UFormField>
          <div v-else class="text-xs text-gray-400 self-end pb-2">—</div>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-trash-2"
            :aria-label="`Remove question ${index + 1}`"
            @click="removeQuestion(index)"
          />
        </div>
        <p v-if="questions.length === 0" class="text-sm text-gray-500">
          No extra questions — the public form asks name, message, rating and contact
          only.
        </p>
        <p v-if="questionsError !== ''" class="text-sm text-red-600">
          {{ questionsError }}
        </p>
        <p v-else-if="questionsSaved" class="text-sm text-green-700">
          Questions saved — the public form updates immediately.
        </p>
        <div class="flex gap-2">
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            label="Add a question"
            @click="addQuestion"
          />
          <UButton
            size="sm"
            icon="i-lucide-save"
            label="Save questions"
            :loading="questionsSaving"
            @click="saveQuestions"
          />
        </div>
      </div>
    </UCard>

    <p v-if="pending" class="text-sm text-gray-500">Loading feedback…</p>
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
        <p class="mt-1 text-gray-700 dark:text-gray-300">{{ row.message }}</p>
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
            <dt class="font-medium">{{ key }}:</dt>
            <dd>{{ answerText(value) }}</dd>
          </div>
        </dl>
      </li>
    </ul>
  </div>
</template>
