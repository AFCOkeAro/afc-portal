<script setup lang="ts">
import type { FeedbackQuestion } from '@afc/shared'
import {
  cloneFeedbackQuestions,
  normalizeFeedbackQuestions,
} from '~/utils/feedback-questions'

/**
 * Event feedback form template manager: create, edit, delete and order
 * reusable question templates. Questions can be dragged (or moved with the
 * arrow buttons) to any position in the form.
 */
definePageMeta({ middleware: 'staff' })

interface FeedbackTemplate {
  id: string
  name: string
  description: string | null
  questions: FeedbackQuestion[]
  updated_at?: string | null
}

const api = useApi()
const templates = ref<FeedbackTemplate[]>([])
const loading = ref(true)
const loadError = ref('')
const selectedId = ref<string | null>(null)
const creatingNew = ref(false)
const name = ref('')
const description = ref('')
const questions = ref<FeedbackQuestion[]>([])
const saving = ref(false)
const saveError = ref('')
const notice = ref('')

function resetDraft(): void {
  creatingNew.value = true
  selectedId.value = null
  name.value = ''
  description.value = ''
  questions.value = []
  saveError.value = ''
  notice.value = ''
}

function selectTemplate(template: FeedbackTemplate): void {
  creatingNew.value = false
  selectedId.value = template.id
  name.value = template.name
  description.value = template.description ?? ''
  questions.value = cloneFeedbackQuestions(template.questions)
  saveError.value = ''
  notice.value = ''
}

async function loadTemplates(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const res = await api.get<{ data: FeedbackTemplate[] }>('/api/feedback-templates')
    templates.value = (res.data ?? []).map((template) => ({
      ...template,
      description: template.description ?? null,
      questions: Array.isArray(template.questions) ? template.questions : [],
    }))
  } catch (cause) {
    loadError.value =
      (cause as { message?: string }).message ?? 'Could not load feedback templates'
  } finally {
    loading.value = false
  }
}

async function saveAsNew(): Promise<void> {
  saveError.value = ''
  notice.value = ''
  const trimmed = name.value.trim()
  if (!trimmed) {
    saveError.value = 'Give the template a name.'
    return
  }
  if (questions.value.length === 0) {
    saveError.value = 'Add at least one question before saving a template.'
    return
  }
  saving.value = true
  try {
    const res = await api.post<{ data: FeedbackTemplate }>('/api/feedback-templates', {
      name: trimmed,
      description: description.value.trim() || null,
      questions: normalizeFeedbackQuestions(questions.value),
    })
    const saved = {
      ...res.data,
      description: res.data.description ?? null,
      questions: Array.isArray(res.data.questions) ? res.data.questions : [],
    }
    templates.value = [...templates.value, saved].sort(
      (a: FeedbackTemplate, b: FeedbackTemplate) => a.name.localeCompare(b.name),
    )
    selectTemplate(saved)
    notice.value = `Template "${saved.name}" created.`
  } catch (cause) {
    saveError.value =
      (cause as { message?: string }).message ?? 'Could not save the template.'
  } finally {
    saving.value = false
  }
}

async function saveChanges(): Promise<void> {
  if (!selectedId.value) return
  saveError.value = ''
  notice.value = ''
  const trimmed = name.value.trim()
  if (!trimmed) {
    saveError.value = 'Give the template a name.'
    return
  }
  if (questions.value.length === 0) {
    saveError.value = 'Add at least one question before saving a template.'
    return
  }
  saving.value = true
  try {
    const res = await api.patch<{ data: FeedbackTemplate }>(
      `/api/feedback-templates/${selectedId.value}`,
      {
        name: trimmed,
        description: description.value.trim() || null,
        questions: normalizeFeedbackQuestions(questions.value),
      },
    )
    const saved = {
      ...res.data,
      description: res.data.description ?? null,
      questions: Array.isArray(res.data.questions) ? res.data.questions : [],
    }
    templates.value = templates.value
      .map((template: FeedbackTemplate) => (template.id === saved.id ? saved : template))
      .sort((a: FeedbackTemplate, b: FeedbackTemplate) => a.name.localeCompare(b.name))
    selectTemplate(saved)
    notice.value = `Template "${saved.name}" updated.`
  } catch (cause) {
    saveError.value =
      (cause as { message?: string }).message ?? 'Could not save the template changes.'
  } finally {
    saving.value = false
  }
}

async function deleteTemplate(): Promise<void> {
  if (!selectedId.value) return
  const target = templates.value.find(
    (template: FeedbackTemplate) => template.id === selectedId.value,
  )
  if (!target) return
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Delete the feedback template "${target.name}"?`)
  ) {
    return
  }
  saving.value = true
  saveError.value = ''
  try {
    await api.remove(`/api/feedback-templates/${target.id}`)
    templates.value = templates.value.filter(
      (template: FeedbackTemplate) => template.id !== target.id,
    )
    resetDraft()
    notice.value = `Template "${target.name}" deleted.`
  } catch (cause) {
    saveError.value =
      (cause as { message?: string }).message ?? 'Could not delete the template.'
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await loadTemplates()
  if (!selectedId.value && templates.value[0]) selectTemplate(templates.value[0]!)
})
</script>

<template>
  <div>
    <PageHeader
      title="Event feedback template manager"
      description="Create reusable feedback forms, drag questions into any order, and configure answer types."
    >
      <template #actions>
        <UButton
          to="/events"
          color="neutral"
          variant="ghost"
          icon="i-lucide-arrow-left"
          label="Programmes"
        />
      </template>
    </PageHeader>

    <UAlert
      v-if="loadError"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load templates"
      :description="loadError"
    />

    <div class="grid gap-4 lg:grid-cols-[20rem_1fr]">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">Templates</h2>
            <UButton size="xs" icon="i-lucide-plus" label="New" @click="resetDraft" />
          </div>
        </template>
        <div
          v-if="loading"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-6"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-5 animate-spin text-gray-400"
          />
        </div>
        <p v-else-if="templates.length === 0" class="text-sm text-gray-500">
          No templates yet. Create one to reuse across events.
        </p>
        <div v-else class="space-y-2">
          <button
            v-for="template in templates"
            :key="template.id"
            type="button"
            class="w-full rounded-lg border px-3 py-2 text-left text-sm transition"
            :class="
              selectedId === template.id
                ? 'border-primary-500 bg-primary-50 dark:border-primary-700 dark:bg-primary-950/30'
                : 'border-gray-200 hover:border-gray-300 dark:border-gray-800 dark:hover:border-gray-700'
            "
            @click="selectTemplate(template)"
          >
            <span class="block font-medium">{{ template.name }}</span>
            <span class="mt-0.5 block text-xs text-gray-500">
              {{ template.questions.length }} question{{
                template.questions.length === 1 ? '' : 's'
              }}
              <template v-if="template.description">
                · {{ template.description }}
              </template>
            </span>
          </button>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">
                {{ creatingNew ? 'New feedback template' : name || 'Template editor' }}
              </h2>
              <p class="text-xs text-gray-500">
                Drag the grip handle to move a question, use the arrows on mobile, or add
                a new question below.
              </p>
            </div>
          </div>
        </template>

        <div class="space-y-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Template name" required>
              <UInput
                v-model="name"
                class="w-full"
                placeholder="e.g. Youth camp feedback"
              />
            </UFormField>
            <UFormField label="Description (optional)">
              <UInput
                v-model="description"
                class="w-full"
                placeholder="What this template is for"
              />
            </UFormField>
          </div>

          <FeedbackQuestionEditor v-model="questions" />

          <UAlert
            v-if="saveError"
            color="error"
            variant="subtle"
            title="Could not save the template"
            :description="saveError"
          />
          <UAlert v-if="notice" color="success" variant="subtle" :title="notice" />

          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="creatingNew || !selectedId"
              icon="i-lucide-save"
              label="Create template"
              :loading="saving"
              @click="saveAsNew"
            />
            <template v-else>
              <UButton
                icon="i-lucide-save"
                label="Save changes"
                :loading="saving"
                @click="saveChanges"
              />
              <UButton
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                label="Delete template"
                :disabled="saving"
                @click="deleteTemplate"
              />
            </template>
          </div>
        </div>
      </UCard>
    </div>
  </div>
</template>
