<script setup lang="ts">
import { feedbackQuestionTypeHasOptions, type FeedbackQuestion } from '@afc/shared'

const props = defineProps<{
  modelValue: Record<string, unknown>
  questions: FeedbackQuestion[]
}>()
const emit = defineEmits<{ 'update:modelValue': [value: Record<string, unknown>] }>()

interface PublicBranch {
  id: string
  name: string
}
const branches = ref<PublicBranch[]>([])
const branchesLoaded = ref(false)
const needsBranches = computed(() =>
  props.questions.some((question: FeedbackQuestion) => question.type === 'branch'),
)
const branchItems = computed(() =>
  branches.value.map((branch: PublicBranch) => ({
    label: branch.name,
    value: branch.id,
  })),
)
function optionItems(
  options: string[] | undefined,
): Array<{ label: string; value: string }> {
  return (options ?? []).map((option) => ({ label: option, value: option }))
}
async function loadBranches(): Promise<void> {
  if (branchesLoaded.value || !needsBranches.value) return
  branchesLoaded.value = true
  try {
    const response = await fetch('/api/public/branches')
    if (!response.ok) throw new Error('branches unavailable')
    const payload = (await response.json()) as { data?: PublicBranch[] }
    branches.value = Array.isArray(payload.data) ? payload.data : []
  } catch {
    branches.value = []
  }
}
watch(
  needsBranches,
  (needed: boolean) => {
    if (needed) void loadBranches()
  },
  { immediate: true },
)

function answerFor(key: string): unknown {
  return props.modelValue[key]
}
function noteFor(key: string): string {
  return String(props.modelValue[`${key}__note`] ?? '')
}
function setAnswer(key: string, value: unknown): void {
  emit('update:modelValue', { ...props.modelValue, [key]: value })
}
function setNote(key: string, value: string): void {
  emit('update:modelValue', { ...props.modelValue, [`${key}__note`]: value })
}
function toggleMulti(key: string, option: string): void {
  const current = Array.isArray(answerFor(key)) ? [...(answerFor(key) as string[])] : []
  const index = current.indexOf(option)
  if (index >= 0) current.splice(index, 1)
  else current.push(option)
  setAnswer(key, current)
}
function multiSelected(key: string, option: string): boolean {
  const value = answerFor(key)
  return Array.isArray(value) && value.includes(option)
}
function showOptions(question: FeedbackQuestion): boolean {
  return feedbackQuestionTypeHasOptions(question.type)
}
</script>

<template>
  <div class="space-y-5">
    <div v-for="question in questions" :key="question.key">
      <div class="mb-2">
        <p class="text-sm font-medium text-gray-800 dark:text-gray-100">
          {{ question.label }}
          <span v-if="question.required" class="text-red-500">*</span>
        </p>
      </div>
      <UInput
        v-if="question.type === 'text'"
        :model-value="String(answerFor(question.key) ?? '')"
        class="w-full"
        @update:model-value="setAnswer(question.key, String($event))"
      />
      <UTextarea
        v-else-if="question.type === 'textarea'"
        :model-value="String(answerFor(question.key) ?? '')"
        :rows="3"
        class="w-full"
        @update:model-value="setAnswer(question.key, String($event))"
      />
      <UInput
        v-else-if="question.type === 'number'"
        type="number"
        :model-value="String(answerFor(question.key) ?? '')"
        class="w-full"
        @update:model-value="setAnswer(question.key, String($event))"
      />
      <UInput
        v-else-if="question.type === 'date'"
        type="date"
        :model-value="String(answerFor(question.key) ?? '')"
        class="w-full"
        @update:model-value="setAnswer(question.key, String($event))"
      />
      <UInput
        v-else-if="question.type === 'email'"
        type="email"
        :model-value="String(answerFor(question.key) ?? '')"
        class="w-full"
        placeholder="name@example.com"
        @update:model-value="setAnswer(question.key, String($event))"
      />
      <UInput
        v-else-if="question.type === 'phone'"
        type="tel"
        :model-value="String(answerFor(question.key) ?? '')"
        class="w-full"
        placeholder="Phone number"
        @update:model-value="setAnswer(question.key, String($event))"
      />
      <UInput
        v-else-if="question.type === 'url'"
        type="url"
        :model-value="String(answerFor(question.key) ?? '')"
        class="w-full"
        placeholder="https://"
        @update:model-value="setAnswer(question.key, String($event))"
      />
      <div
        v-else-if="question.type === 'stars'"
        class="flex flex-wrap items-center gap-1.5"
        role="radiogroup"
        :aria-label="question.label"
      >
        <button
          v-for="star in [1, 2, 3, 4, 5]"
          :key="star"
          type="button"
          class="rounded-md p-1 text-3xl leading-none transition hover:scale-110"
          :class="
            star <= Number(answerFor(question.key) ?? 0)
              ? 'text-amber-500'
              : 'text-gray-300 dark:text-gray-600'
          "
          :aria-label="`Rate ${star} out of 5`"
          :aria-pressed="Number(answerFor(question.key) ?? 0) === star"
          @click="setAnswer(question.key, star)"
        >
          ★
        </button>
        <span class="ml-1 text-xs text-gray-500">
          {{
            Number(answerFor(question.key) ?? 0) > 0
              ? `${answerFor(question.key)}/5`
              : 'Tap a star'
          }}
        </span>
      </div>
      <div
        v-else-if="question.type === 'radio'"
        class="grid gap-2 sm:grid-cols-2"
        role="radiogroup"
        :aria-label="question.label"
      >
        <button
          v-for="option in question.options ?? []"
          :key="option"
          type="button"
          role="radio"
          :aria-checked="answerFor(question.key) === option"
          class="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition"
          :class="
            answerFor(question.key) === option
              ? 'border-primary-600 bg-primary-50 font-medium text-primary-900 ring-1 ring-primary-500 dark:bg-primary-950/50 dark:text-primary-100'
              : 'border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600'
          "
          @click="setAnswer(question.key, option)"
        >
          <UIcon
            :name="
              answerFor(question.key) === option
                ? 'i-lucide-check-circle-2'
                : 'i-lucide-circle'
            "
            class="size-4 shrink-0"
            :class="
              answerFor(question.key) === option ? 'text-primary-600' : 'text-gray-400'
            "
          />
          <span>{{ option }}</span>
        </button>
      </div>
      <div v-else-if="question.type === 'select'">
        <USelect
          :model-value="String(answerFor(question.key) ?? '')"
          :items="optionItems(question.options)"
          placeholder="Choose an option"
          class="w-full"
          @update:model-value="setAnswer(question.key, String($event))"
        />
      </div>
      <div v-else-if="question.type === 'branch'">
        <USelect
          :model-value="String(answerFor(question.key) ?? '')"
          :items="branchItems"
          placeholder="Choose your branch"
          class="w-full"
          @update:model-value="setAnswer(question.key, String($event))"
        />
        <p
          v-if="branchesLoaded && branchItems.length === 0"
          class="mt-1 text-xs text-gray-500"
        >
          Branch list unavailable right now.
        </p>
      </div>
      <div
        v-else-if="question.type === 'checkbox'"
        class="grid gap-2 sm:grid-cols-2"
        role="group"
        :aria-label="question.label"
      >
        <button
          v-for="option in question.options ?? []"
          :key="option"
          type="button"
          :aria-pressed="multiSelected(question.key, option)"
          class="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition"
          :class="
            multiSelected(question.key, option)
              ? 'border-primary-600 bg-primary-50 font-medium text-primary-900 ring-1 ring-primary-500 dark:bg-primary-950/50 dark:text-primary-100'
              : 'border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600'
          "
          @click="toggleMulti(question.key, option)"
        >
          <UIcon
            :name="
              multiSelected(question.key, option)
                ? 'i-lucide-check-circle-2'
                : 'i-lucide-circle'
            "
            class="size-4 shrink-0"
            :class="
              multiSelected(question.key, option) ? 'text-primary-600' : 'text-gray-400'
            "
          />
          <span>{{ option }}</span>
        </button>
      </div>
      <div v-if="question.allow_note" class="mt-2">
        <UTextarea
          :model-value="noteFor(question.key)"
          :rows="2"
          class="w-full"
          :placeholder="`Add a note about your answer (optional)`"
          :aria-label="`${question.label} note`"
          @update:model-value="setNote(question.key, String($event))"
        />
      </div>
      <p
        v-if="showOptions(question) && (question.options ?? []).length === 0"
        class="text-xs text-gray-500"
      >
        No options configured for this question yet.
      </p>
    </div>
  </div>
</template>
