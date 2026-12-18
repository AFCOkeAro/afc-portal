<script setup lang="ts">
import type { FeedbackQuestion, FeedbackQuestionType } from '@afc/shared'

const props = withDefaults(
  defineProps<{
    modelValue: FeedbackQuestion[]
    max?: number
  }>(),
  { max: 20 },
)
const emit = defineEmits<{ 'update:modelValue': [value: FeedbackQuestion[]] }>()

const questions = computed(() => props.modelValue)
const typeOptions: Array<{ label: string; value: FeedbackQuestionType }> = [
  { label: 'Short text', value: 'text' },
  { label: 'Long text', value: 'textarea' },
  { label: 'One choice (tap)', value: 'radio' },
  { label: 'Checkboxes (tap)', value: 'checkbox' },
  { label: 'Stars 1–5 (tap)', value: 'stars' },
]

function emitQuestions(next: FeedbackQuestion[]): void {
  emit('update:modelValue', next)
}

function patch(index: number, changes: Partial<FeedbackQuestion>): void {
  emitQuestions(
    questions.value.map((question: FeedbackQuestion, i: number) =>
      i === index ? { ...question, ...changes } : question,
    ),
  )
}

function hasOptions(type: FeedbackQuestionType): boolean {
  return type === 'radio' || type === 'checkbox'
}

function changeType(index: number, type: unknown): void {
  const nextType = String(type) as FeedbackQuestionType
  const question = questions.value[index]
  if (!question) return
  const next = hasOptions(nextType)
    ? question.options && question.options.length > 0
      ? question.options
      : ['Yes', 'No']
    : undefined
  patch(index, { type: nextType, options: next })
}

function addQuestion(): void {
  if (questions.value.length >= props.max) return
  const used = new Set(questions.value.map((q: FeedbackQuestion) => q.key))
  let index = questions.value.length + 1
  while (used.has(`q${index}`)) index += 1
  emitQuestions([
    ...questions.value,
    {
      key: `q${index}`,
      label: '',
      type: 'radio',
      options: ['Yes', 'No'],
      required: false,
    },
  ])
}

function removeQuestion(index: number): void {
  emitQuestions(questions.value.filter((_q: FeedbackQuestion, i: number) => i !== index))
}

function addOption(index: number): void {
  const question = questions.value[index]
  if (!question) return
  const options = [...(question.options ?? []), '']
  patch(index, { options })
}

function updateOption(index: number, optionIndex: number, value: string): void {
  const question = questions.value[index]
  if (!question) return
  const options = [...(question.options ?? [])]
  options[optionIndex] = value
  patch(index, { options })
}

function removeOption(index: number, optionIndex: number): void {
  const question = questions.value[index]
  if (!question) return
  const options = [...(question.options ?? [])]
  options.splice(optionIndex, 1)
  patch(index, { options: options.length > 0 ? options : ['Yes', 'No'] })
}

function applyPreset(kind: 'event' | 'retreat'): void {
  if (kind === 'retreat') {
    emitQuestions([
      {
        key: 'retreat_punctuality',
        label: 'Punctuality of invitees',
        type: 'radio',
        options: ['Timely', 'Slightly late', 'Very late'],
        required: true,
      },
      {
        key: 'retreat_registration',
        label: 'Effectiveness of the registration process',
        type: 'radio',
        options: ['Very effective and orderly', 'A little disorganized', 'Very rowdy'],
        required: true,
      },
      {
        key: 'retreat_accommodation',
        label: 'Accommodation / crowd management',
        type: 'radio',
        options: ['Very smooth', 'Some difficulties', 'Unmanageable'],
        required: true,
      },
      {
        key: 'retreat_class_distribution',
        label: 'Class distribution',
        type: 'radio',
        options: ['Quick and effective', 'Somehow slow', 'Chaotic'],
        required: true,
      },
      {
        key: 'retreat_teaching',
        label: 'Effectiveness of teaching',
        type: 'radio',
        options: ['Generally good', 'Average', 'Generally poor'],
        required: true,
      },
      {
        key: 'retreat_class_response',
        label: 'Class response',
        type: 'radio',
        options: ['Lively', 'Average', 'Dull'],
        required: true,
      },
      {
        key: 'retreat_meals',
        label: 'Meal time management / arrangement',
        type: 'radio',
        options: ['Very smooth', 'Some little hitches', 'Rowdy'],
        required: true,
      },
      {
        key: 'retreat_review_quality',
        label: 'Quality of review',
        type: 'radio',
        options: ['Very good', 'Average', 'Poor'],
        required: true,
      },
      {
        key: 'retreat_altar_call',
        label: 'Altar call response',
        type: 'radio',
        options: ['Very intense', 'Average', 'Rather cold'],
        required: true,
      },
      {
        key: 'retreat_challenges',
        label: 'Challenges / suggested solutions',
        type: 'textarea',
        required: false,
      },
      {
        key: 'retreat_general_remark',
        label: 'General remark / recommendations',
        type: 'textarea',
        required: false,
      },
    ])
    return
  }
  emitQuestions([
    {
      key: 'event_blessings',
      label: 'Blessings received (tap any you received)',
      type: 'checkbox',
      options: [
        'Salvation',
        'Sanctification',
        'Holy Ghost baptism',
        'Healing',
        'Re-anointing',
        'Other',
      ],
      required: false,
    },
    {
      key: 'event_highlight',
      label: 'Which part stood out most?',
      type: 'checkbox',
      options: ['Worship', 'Teaching', 'Fellowship', 'Outreach', 'Other'],
      required: false,
    },
    {
      key: 'event_improve',
      label: 'What could have been better?',
      type: 'textarea',
      required: false,
    },
  ])
}

const presetItems = [
  [
    {
      label: 'Event feedback preset',
      icon: 'i-lucide-calendar-heart',
      onSelect: () => applyPreset('event'),
    },
    {
      label: 'Retreat feedback preset',
      icon: 'i-lucide-list-checks',
      onSelect: () => applyPreset('retreat'),
    },
  ],
]
</script>

<template>
  <div class="space-y-3">
    <div
      v-for="(question, index) in questions"
      :key="`${question.key}-${index}`"
      class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
    >
      <div class="grid gap-2 sm:grid-cols-[1fr_11rem_auto]">
        <UFormField label="Question">
          <UInput
            :model-value="question.label"
            placeholder="e.g. How was the teaching?"
            class="w-full"
            @update:model-value="patch(index, { label: String($event) })"
          />
        </UFormField>
        <UFormField label="Answer type">
          <USelect
            :model-value="question.type"
            :items="typeOptions"
            class="w-full"
            @update:model-value="changeType(index, $event)"
          />
        </UFormField>
        <div class="flex items-end gap-2 pb-1">
          <label class="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              class="size-4 accent-primary-600"
              :checked="question.required === true"
              @change="
                patch(index, { required: ($event.target as HTMLInputElement).checked })
              "
            />
            Required
          </label>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-trash-2"
            :aria-label="`Remove question ${index + 1}`"
            @click="removeQuestion(index)"
          />
        </div>
      </div>

      <div v-if="hasOptions(question.type)" class="mt-3">
        <p class="mb-1.5 text-xs font-medium text-gray-500">
          Tap options — each option becomes a button on the public form
        </p>
        <div class="space-y-1.5">
          <div
            v-for="(option, optionIndex) in question.options ?? []"
            :key="optionIndex"
            class="flex items-center gap-1.5"
          >
            <span class="w-5 text-center text-xs text-gray-400">{{
              optionIndex + 1
            }}</span>
            <UInput
              :model-value="option"
              :placeholder="`Option ${optionIndex + 1}`"
              size="sm"
              class="flex-1"
              @update:model-value="updateOption(index, optionIndex, String($event))"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              :aria-label="`Remove option ${optionIndex + 1}`"
              @click="removeOption(index, optionIndex)"
            />
          </div>
        </div>
        <UButton
          class="mt-2"
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          label="Add option"
          @click="addOption(index)"
        />
      </div>
    </div>

    <p v-if="questions.length === 0" class="text-sm text-gray-500">
      No feedback questions yet. Add tap-friendly questions or load a preset.
    </p>

    <div class="flex flex-wrap gap-2">
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-plus"
        label="Add question"
        :disabled="questions.length >= max"
        @click="addQuestion"
      />
      <UDropdownMenu :items="presetItems" :content="{ align: 'start' }">
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-sparkles"
          label="Load preset"
        />
      </UDropdownMenu>
      <span class="self-center text-xs text-gray-400">
        Presets replace the list below; everything stays editable.
      </span>
    </div>
  </div>
</template>
