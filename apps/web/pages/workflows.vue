<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import {
  COLLECTIONS,
  TASK_TEMPLATES,
  expandTaskTemplate,
  type TaskTemplate,
} from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const { branchOptions } = useBranchOptions()
const canCreate = computed(() => permissions.can(COLLECTIONS.tasks, 'create'))
const canEdit = computed(() => permissions.can(COLLECTIONS.tasks, 'update'))
const templates = ref<TaskTemplate[]>(
  TASK_TEMPLATES.map((template) => ({
    ...template,
    steps: template.steps.map((step) => ({ ...step })),
  })),
)
const openTemplate = ref<string | null>(null)
const applyForm = ref<Record<string, { branch: string; baseDate: string }>>({})
const applying = ref(false)
const applyError = ref('')
const applyDone = ref('')
const editId = ref<string | null>(null)
const editForm = ref({
  label: '',
  description: '',
  steps: [] as Array<{
    title: string
    priority: 'low' | 'normal' | 'high' | 'urgent'
    dueOffsetDays: number | null
  }>,
})
const savingTemplate = ref(false)
const editError = ref('')

const priorityOptions = [
  { label: 'Low', value: 'low' },
  { label: 'Normal', value: 'normal' },
  { label: 'High', value: 'high' },
  { label: 'Urgent', value: 'urgent' },
]

async function loadTemplates(): Promise<void> {
  try {
    const response = await fetch('/api/tasks/templates', {
      headers: { accept: 'application/json' },
    })
    if (!response.ok) return
    const res = (await response.json()) as { data: TaskTemplate[] }
    if (Array.isArray(res?.data) && res.data.length > 0) templates.value = res.data
  } catch {
    // fall back to the built-in templates
  }
}

function templateFor(id: string): TaskTemplate | undefined {
  return templates.value.find((template: TaskTemplate) => template.id === id)
}

function draftFor(id: string): { branch: string; baseDate: string } {
  const found = applyForm.value[id]
  if (found) return found
  const draft = { branch: '', baseDate: '' }
  applyForm.value = { ...applyForm.value, [id]: draft }
  return draft
}

function stepsOf(id: string) {
  const template = templateFor(id)
  if (!template) return []
  return expandTaskTemplate(template, null)
}

async function applyTemplate(id: string): Promise<void> {
  const draft = draftFor(id)
  if (draft.branch === '') {
    applyError.value = 'Choose the branch the tasks belong to.'
    return
  }
  applying.value = true
  applyError.value = ''
  applyDone.value = ''
  try {
    const res = await api.post<{ data: { created: number } }>(
      '/api/tasks/from-template',
      {
        template: id,
        branch: draft.branch,
        base_date: draft.baseDate === '' ? null : draft.baseDate,
      },
    )
    applyDone.value = `Created ${res.data.created} tasks.`
  } catch (cause) {
    applyError.value =
      (cause as { message?: string }).message ?? 'Could not apply the template'
  } finally {
    applying.value = false
  }
}

function closeEdit(open: boolean): void {
  if (!open) editId.value = null
}

function startEdit(template: TaskTemplate): void {
  editId.value = template.id
  editError.value = ''
  editForm.value = {
    label: template.label,
    description: template.description,
    steps: template.steps.map((step) => ({
      title: step.title,
      priority: step.priority,
      dueOffsetDays: step.dueOffsetDays ?? null,
    })),
  }
}

function addStep(): void {
  editForm.value.steps.push({ title: '', priority: 'normal', dueOffsetDays: null })
}

function removeStep(index: number): void {
  editForm.value.steps.splice(index, 1)
}

function moveStep(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= editForm.value.steps.length) return
  const rows = [...editForm.value.steps]
  const [row] = rows.splice(index, 1)
  if (row) rows.splice(target, 0, row)
  editForm.value.steps = rows
}

async function saveTemplate(): Promise<void> {
  if (!editId.value) return
  editError.value = ''
  if (editForm.value.label.trim() === '') {
    editError.value = 'Name the checklist.'
    return
  }
  if (editForm.value.steps.some((step: { title: string }) => step.title.trim() === '')) {
    editError.value = 'Every step needs a title.'
    return
  }
  savingTemplate.value = true
  try {
    await api.patch(`/api/tasks/templates/${editId.value}`, {
      label: editForm.value.label.trim(),
      description: editForm.value.description.trim() || editForm.value.label.trim(),
      steps: editForm.value.steps.map(
        (step: {
          title: string
          priority: 'low' | 'normal' | 'high' | 'urgent'
          dueOffsetDays: number | null
        }) => ({
          title: step.title.trim(),
          priority: step.priority,
          dueOffsetDays:
            step.dueOffsetDays === null || Number.isNaN(Number(step.dueOffsetDays))
              ? null
              : Number(step.dueOffsetDays),
        }),
      ),
    })
    editId.value = null
    await loadTemplates()
  } catch (cause) {
    editError.value =
      (cause as { message?: string }).message ?? 'Could not save the template'
  } finally {
    savingTemplate.value = false
  }
}

onMounted(() => {
  void loadTemplates()
})
</script>

<template>
  <div>
    <PageHeader
      title="Workflows"
      description="Reusable checklists that fan out into tasks — edit the templates here, work the tasks on the Tasks page."
    />
    <SectionHubTabs group="office" active="/workflows" />

    <section aria-label="Workflows" class="mt-4">
      <div class="grid gap-3 lg:grid-cols-2">
        <UCard v-for="template in templates" :key="template.id">
          <template #header>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="flex min-w-0 flex-1 items-center gap-2 text-left"
                @click="openTemplate = openTemplate === template.id ? null : template.id"
              >
                <span class="truncate font-semibold">{{ template.label }}</span>
                <UBadge color="neutral" variant="subtle" class="ml-auto">
                  {{ template.steps.length }} steps
                </UBadge>
                <UIcon
                  :name="
                    openTemplate === template.id
                      ? 'i-lucide-chevron-up'
                      : 'i-lucide-chevron-down'
                  "
                  class="size-4 text-gray-400"
                />
              </button>
              <UButton
                v-if="canEdit"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-pencil"
                label="Edit"
                @click="startEdit(template)"
              />
            </div>
          </template>
          <p class="text-sm text-gray-500">{{ template.description }}</p>
          <ol v-if="openTemplate === template.id" class="mt-3 space-y-1.5">
            <li
              v-for="(step, index) in stepsOf(template.id)"
              :key="index"
              class="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 text-sm dark:bg-gray-900"
            >
              <span class="font-mono text-xs text-gray-500">{{ index + 1 }}</span>
              <span class="min-w-0 flex-1 truncate">{{ step.title }}</span>
              <UBadge color="neutral" variant="subtle" size="xs">{{
                step.priority
              }}</UBadge>
              <span v-if="step.dueOffsetDays !== null" class="text-xs text-gray-500">
                {{
                  step.dueOffsetDays >= 0 ? `+${step.dueOffsetDays}` : step.dueOffsetDays
                }}d
              </span>
            </li>
          </ol>
          <div v-if="canCreate" class="mt-3 flex flex-wrap items-end gap-2">
            <UFormField label="Branch" class="min-w-40 flex-1">
              <USelect
                v-model="draftFor(template.id).branch"
                :items="branchOptions"
                placeholder="Choose a branch…"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Base date" class="w-40">
              <UInput
                v-model="draftFor(template.id).baseDate"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UButton
              label="Use template"
              icon="i-lucide-play"
              :loading="applying"
              @click="applyTemplate(template.id)"
            />
          </div>
        </UCard>
      </div>
      <p v-if="applyDone !== ''" class="mt-3 text-sm text-green-700">{{ applyDone }}</p>
      <p v-if="applyError !== ''" class="mt-3 text-sm text-red-600">{{ applyError }}</p>
    </section>

    <UModal
      :dismissible="false"
      :open="editId !== null"
      title="Edit workflow template"
      description="Changes apply to future template uses; existing tasks keep their titles and dates."
      @update:open="closeEdit"
    >
      <template #body>
        <div v-if="editId" class="space-y-3">
          <UFormField label="Checklist name">
            <UInput v-model="editForm.label" class="w-full" />
          </UFormField>
          <UFormField label="Description">
            <UTextarea v-model="editForm.description" :rows="2" class="w-full" />
          </UFormField>
          <div>
            <div class="mb-2 flex items-center justify-between">
              <span class="text-sm font-medium">Steps</span>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-plus"
                label="Add step"
                @click="addStep"
              />
            </div>
            <div class="space-y-2">
              <div
                v-for="(step, index) in editForm.steps"
                :key="index"
                class="grid gap-2 rounded-lg border border-gray-200 p-2 sm:grid-cols-[1fr_110px_90px_auto] dark:border-gray-800"
              >
                <UInput
                  v-model="step.title"
                  placeholder="Step title"
                  class="w-full"
                  :aria-label="`Step ${index + 1} title`"
                />
                <USelect
                  v-model="step.priority"
                  :items="priorityOptions"
                  class="w-full"
                  :aria-label="`Step ${index + 1} priority`"
                />
                <UInput
                  v-model.number="step.dueOffsetDays"
                  type="number"
                  placeholder="Days"
                  class="w-full"
                  :aria-label="`Step ${index + 1} due offset days`"
                />
                <div class="flex items-center gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-arrow-up"
                    :disabled="index === 0"
                    aria-label="Move step up"
                    @click="moveStep(index, -1)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-arrow-down"
                    :disabled="index === editForm.steps.length - 1"
                    aria-label="Move step down"
                    @click="moveStep(index, 1)"
                  />
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-x"
                    :disabled="editForm.steps.length <= 1"
                    aria-label="Remove step"
                    @click="removeStep(index)"
                  />
                </div>
              </div>
            </div>
          </div>
          <UAlert
            v-if="editError"
            color="error"
            variant="subtle"
            title="Could not save the template"
            :description="editError"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="editId = null"
          />
          <UButton
            label="Save template"
            icon="i-lucide-check"
            :loading="savingTemplate"
            @click="saveTemplate"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
