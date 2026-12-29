<script setup lang="ts">
import {
  feedbackQuestionTypeHasOptions,
  type FeedbackQuestion,
  type FeedbackQuestionType,
} from '@afc/shared'
import {
  cloneFeedbackQuestions,
  normalizeFeedbackQuestions,
} from '~/utils/feedback-questions'

interface FeedbackTemplate {
  id: string
  name: string
  description: string | null
  questions: FeedbackQuestion[]
  builtin?: boolean
}

const props = withDefaults(
  defineProps<{
    modelValue: FeedbackQuestion[]
    max?: number
  }>(),
  { max: 20 },
)
const emit = defineEmits<{ 'update:modelValue': [value: FeedbackQuestion[]] }>()

const api = useApi()
const questions = computed(() => props.modelValue)
const typeOptions: Array<{ label: string; value: FeedbackQuestionType }> = [
  { label: 'Short text', value: 'text' },
  { label: 'Long text', value: 'textarea' },
  { label: 'Number', value: 'number' },
  { label: 'Date', value: 'date' },
  { label: 'Email', value: 'email' },
  { label: 'Phone', value: 'phone' },
  { label: 'Website / URL', value: 'url' },
  { label: 'One choice (tap)', value: 'radio' },
  { label: 'Dropdown', value: 'select' },
  { label: 'Checkboxes (tap)', value: 'checkbox' },
  { label: 'Stars 1–5 (tap)', value: 'stars' },
  { label: 'Branch selector (tap)', value: 'branch' },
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
  return feedbackQuestionTypeHasOptions(type)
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

const dragIndex = ref<number | null>(null)
const dragOverIndex = ref<number | null>(null)
function startDrag(index: number, event: DragEvent): void {
  dragIndex.value = index
  dragOverIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(index))
  }
}
function dropOn(index: number): void {
  const from = dragIndex.value
  dragIndex.value = null
  dragOverIndex.value = null
  if (from === null || from === index) return
  moveQuestion(from, index)
}
function endDrag(): void {
  dragIndex.value = null
  dragOverIndex.value = null
}
function moveQuestion(from: number, to: number): void {
  if (from === to || from < 0 || to < 0) return
  const list = [...questions.value]
  const item = list[from]
  if (!item) return
  list.splice(from, 1)
  const target = Math.max(0, Math.min(to, list.length))
  list.splice(target, 0, item)
  emitQuestions(list)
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

/** Offline fallback presets; the server seeds editable copies (0202). */
const builtinTemplates: FeedbackTemplate[] = [
  {
    id: 'builtin-event',
    name: 'Event feedback',
    description: 'General event feedback: blessings, highlight and improvement.',
    builtin: true,
    questions: [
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
    ],
  },
  {
    id: 'builtin-retreat',
    name: 'Retreat feedback',
    description:
      'Detailed retreat review: punctuality, registration, accommodation, teaching, meals, review, altar call and remarks.',
    builtin: true,
    questions: [
      {
        key: 'branch',
        label: 'Your branch',
        type: 'branch',
        required: true,
      },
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
    ],
  },
]

const templates = ref<FeedbackTemplate[]>([])
const templatesError = ref('')
const activeTemplate = ref<FeedbackTemplate | null>(null)
const templatePanel = ref<'' | 'new' | 'edit'>('')
const templateForm = reactive({ name: '', description: '' })
const templateSaving = ref(false)
const templateError = ref('')
const templateNotice = ref('')

async function loadTemplates(): Promise<void> {
  templatesError.value = ''
  try {
    const res = await api.get<{ data: FeedbackTemplate[] }>('/api/feedback-templates')
    templates.value = (res.data ?? []).map((template) => ({
      ...template,
      description: template.description ?? null,
      questions: Array.isArray(template.questions) ? template.questions : [],
    }))
  } catch (cause) {
    templatesError.value =
      (cause as { message?: string }).message ??
      'Could not load saved templates — showing built-in presets.'
  }
}
onMounted(() => {
  void loadTemplates()
})

const availableTemplates = computed<FeedbackTemplate[]>(() =>
  templates.value.length > 0 ? templates.value : builtinTemplates,
)

const templateItems = computed(() => {
  const loadItems = availableTemplates.value.map((template: FeedbackTemplate) => ({
    label: template.name,
    icon: 'i-lucide-layout-template',
    onSelect: () => loadTemplate(template),
  }))
  const actions: Array<{
    label: string
    icon: string
    onSelect: () => void
  }> = [
    {
      label: 'Save current as new template…',
      icon: 'i-lucide-plus',
      onSelect: () => openTemplatePanel('new'),
    },
  ]
  if (activeTemplate.value) {
    actions.push({
      label: 'Edit loaded template…',
      icon: 'i-lucide-pencil',
      onSelect: () => openTemplatePanel('edit'),
    })
  }
  return [loadItems, actions]
})

function loadTemplate(template: FeedbackTemplate): void {
  emitQuestions(cloneFeedbackQuestions(template.questions))
  activeTemplate.value = template.builtin ? null : template
  templatePanel.value = ''
  templateError.value = ''
  templateNotice.value = template.builtin
    ? `Loaded built-in template "${template.name}". Use Save as new template to make and edit your own copy.`
    : `Loaded template "${template.name}". Edit the questions, then choose Edit loaded template to save changes.`
}

function closeTemplatePanel(): void {
  templatePanel.value = ''
  templateError.value = ''
}

function openTemplatePanel(mode: 'new' | 'edit'): void {
  if (mode === 'edit' && !activeTemplate.value) return
  templatePanel.value = mode
  templateForm.name = mode === 'edit' ? (activeTemplate.value?.name ?? '') : ''
  templateForm.description =
    mode === 'edit' ? (activeTemplate.value?.description ?? '') : ''
  templateError.value = ''
  templateNotice.value = ''
}

async function saveTemplate(): Promise<void> {
  templateError.value = ''
  templateNotice.value = ''
  const name = templateForm.name.trim()
  if (!name) {
    templateError.value = 'Give the template a name.'
    return
  }
  if (questions.value.length === 0) {
    templateError.value = 'Add at least one question before saving a template.'
    return
  }
  templateSaving.value = true
  try {
    const payload = {
      name,
      description: templateForm.description.trim() || null,
      questions: normalizeFeedbackQuestions(questions.value),
    }
    if (templatePanel.value === 'edit' && activeTemplate.value) {
      const res = await api.patch<{ data: FeedbackTemplate }>(
        `/api/feedback-templates/${activeTemplate.value.id}`,
        payload,
      )
      const saved: FeedbackTemplate = { ...res.data, builtin: false }
      templates.value = templates.value.map((template: FeedbackTemplate) =>
        template.id === saved.id ? saved : template,
      )
      activeTemplate.value = saved
      emitQuestions(cloneFeedbackQuestions(saved.questions))
      templateNotice.value = `Template "${saved.name}" updated.`
    } else {
      const res = await api.post<{ data: FeedbackTemplate }>(
        '/api/feedback-templates',
        payload,
      )
      const saved: FeedbackTemplate = { ...res.data, builtin: false }
      templates.value = [...templates.value, saved].sort((a, b) =>
        a.name.localeCompare(b.name),
      )
      activeTemplate.value = saved
      emitQuestions(cloneFeedbackQuestions(saved.questions))
      templateNotice.value = `Template "${saved.name}" saved.`
    }
    templatePanel.value = ''
  } catch (cause) {
    templateError.value =
      (cause as { message?: string }).message ?? 'Could not save the template.'
  } finally {
    templateSaving.value = false
  }
}

async function deleteActiveTemplate(): Promise<void> {
  const template = activeTemplate.value
  if (!template) return
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Delete the feedback template "${template.name}"?`)
  ) {
    return
  }
  templateSaving.value = true
  templateError.value = ''
  templateNotice.value = ''
  try {
    await api.remove(`/api/feedback-templates/${template.id}`)
    templates.value = templates.value.filter(
      (item: FeedbackTemplate) => item.id !== template.id,
    )
    templateNotice.value = `Template "${template.name}" deleted.`
    activeTemplate.value = null
    templatePanel.value = ''
  } catch (cause) {
    templateError.value =
      (cause as { message?: string }).message ?? 'Could not delete the template.'
  } finally {
    templateSaving.value = false
  }
}
</script>

<template>
  <div class="space-y-3">
    <div
      v-for="(question, index) in questions"
      :key="`${question.key}-${index}`"
      class="rounded-lg border p-3 transition dark:border-gray-800"
      :class="
        dragOverIndex === index && dragIndex !== null && dragIndex !== index
          ? 'border-primary-400 bg-primary-50/40 dark:border-primary-700 dark:bg-primary-950/20'
          : 'border-gray-200'
      "
      @dragover.prevent="dragOverIndex = index"
      @drop.prevent="dropOn(index)"
    >
      <div class="grid gap-2 sm:grid-cols-[auto_1fr_11rem_auto]">
        <div class="flex items-end pb-1">
          <span
            draggable="true"
            class="inline-flex cursor-grab touch-none items-center rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 active:cursor-grabbing dark:hover:bg-gray-800"
            title="Drag to reorder"
            aria-label="Drag to reorder question"
            @dragstart="startDrag(index, $event)"
            @dragend="endDrag"
          >
            <UIcon name="i-lucide-grip-vertical" class="size-4" />
          </span>
        </div>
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
        <div class="flex flex-wrap items-end gap-2 pb-1">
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
          <label class="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              class="size-4 accent-primary-600"
              :checked="question.allow_note === true"
              @change="
                patch(index, { allow_note: ($event.target as HTMLInputElement).checked })
              "
            />
            Allow note
          </label>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-arrow-up"
            :disabled="index === 0"
            :aria-label="`Move question ${index + 1} up`"
            @click="moveQuestion(index, index - 1)"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-arrow-down"
            :disabled="index === questions.length - 1"
            :aria-label="`Move question ${index + 1} down`"
            @click="moveQuestion(index, index + 1)"
          />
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
      No feedback questions yet. Add tap-friendly questions or load a template.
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
      <UDropdownMenu :items="templateItems" :content="{ align: 'start' }">
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-layout-template"
          label="Load template"
        />
      </UDropdownMenu>
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-bookmark-plus"
        label="Save as template"
        @click="openTemplatePanel('new')"
      />
      <UButton
        v-if="activeTemplate"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-pencil"
        label="Edit loaded template"
        @click="openTemplatePanel('edit')"
      />
      <UButton
        v-if="activeTemplate"
        size="sm"
        color="error"
        variant="ghost"
        icon="i-lucide-trash-2"
        label="Delete template"
        @click="deleteActiveTemplate"
      />
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-settings-2"
        label="Template manager"
        to="/events/feedback-templates"
        target="_blank"
      />
    </div>

    <div
      v-if="activeTemplate"
      class="rounded-lg border border-primary-200 bg-primary-50/60 px-3 py-2 text-xs text-primary-900 dark:border-primary-900 dark:bg-primary-950/30 dark:text-primary-100"
    >
      Loaded template: <span class="font-semibold">{{ activeTemplate.name }}</span
      >. Edit the questions above, then use Edit loaded template to save changes to this
      template, or Save as template to create a new one.
    </div>

    <p
      v-if="templatesError"
      class="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
    >
      {{ templatesError }}
    </p>
    <p v-if="templateNotice" class="text-sm text-green-700 dark:text-green-300">
      {{ templateNotice }}
    </p>
    <p v-if="templateError" class="text-sm text-red-600 dark:text-red-400">
      {{ templateError }}
    </p>

    <div
      v-if="templatePanel !== ''"
      class="rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-900/50"
    >
      <p class="text-sm font-semibold">
        {{
          templatePanel === 'edit' ? 'Edit feedback template' : 'New feedback template'
        }}
      </p>
      <p class="mt-0.5 text-xs text-gray-500">
        Saves the current question list with this name and description. You can edit the
        template again later.
      </p>
      <div class="mt-3 grid gap-2 sm:grid-cols-2">
        <UFormField label="Template name" required>
          <UInput
            v-model="templateForm.name"
            placeholder="e.g. Youth camp feedback"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Description (optional)">
          <UInput
            v-model="templateForm.description"
            placeholder="What this template is for"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <UButton
          size="sm"
          icon="i-lucide-save"
          :label="templatePanel === 'edit' ? 'Save template changes' : 'Save template'"
          :loading="templateSaving"
          @click="saveTemplate"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          label="Cancel"
          :disabled="templateSaving"
          @click="closeTemplatePanel"
        />
      </div>
    </div>
  </div>
</template>
