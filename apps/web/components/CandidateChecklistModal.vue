<script setup lang="ts">
import { checklistProgress, defaultChecklistGroups } from '@afc/shared'
import type { ChecklistGroup } from '@afc/shared'
import type { CandidateChecklistRow } from '~/types/youth-checklist'

const props = defineProps<{
  open: boolean
  row: CandidateChecklistRow | null
}>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  updated: [
    payload: {
      id: string
      checklist: Record<string, boolean>
      checklist_year: number
      progress: CandidateChecklistRow['progress']
    },
  ]
}>()

const api = useApi()
const checklist = ref<Record<string, boolean>>({})
const progress = ref({ done: 0, total: 0, percent: 0 })
const saving = ref(false)
const saveError = ref('')
const rowYear = ref(new Date().getFullYear())
const year = ref(new Date().getFullYear())
const groups = ref<ChecklistGroup[]>(defaultChecklistGroups())
const templateLoading = ref(false)
const templateCustom = ref(false)
const editingTemplate = ref(false)
const draftGroups = ref<ChecklistGroup[]>([])
const templateSaving = ref(false)
const templateError = ref('')
const notice = ref('')

const yearOptions = computed(() => {
  const years = new Set<number>([2025, 2026, 2027, 2028, 2029, 2030, rowYear.value])
  return [...years]
    .sort((a, b) => b - a)
    .map((value) => ({ label: String(value), value }))
})

async function loadTemplate(targetYear: number): Promise<void> {
  templateLoading.value = true
  templateError.value = ''
  try {
    const res = await api.get<{
      data: { year: number; groups: ChecklistGroup[]; custom: boolean }
    }>('/api/youth/trackers/checklists/template', { query: { year: targetYear } })
    groups.value = res.data.groups ?? defaultChecklistGroups()
    templateCustom.value = res.data.custom === true
  } catch (cause) {
    groups.value = defaultChecklistGroups()
    templateCustom.value = false
    templateError.value =
      cause instanceof Error ? cause.message : 'Could not load the checklist template'
  } finally {
    templateLoading.value = false
  }
}

watch(
  () => [props.open, props.row?.id] as const,
  async ([open]: readonly [boolean, string | undefined]) => {
    if (!open || !props.row) return
    checklist.value = { ...(props.row.checklist ?? {}) }
    progress.value = { ...props.row.progress }
    rowYear.value = Number(props.row.checklist_year ?? new Date().getFullYear())
    year.value = rowYear.value
    editingTemplate.value = false
    saveError.value = ''
    templateError.value = ''
    notice.value = ''
    await loadTemplate(rowYear.value)
    progress.value = checklistProgress(checklist.value, groups.value)
  },
  { immediate: true },
)

watch(year, async (value: number, previous: number) => {
  if (!props.open || value === previous) return
  editingTemplate.value = false
  notice.value = ''
  await loadTemplate(value)
  if (value === rowYear.value)
    progress.value = checklistProgress(checklist.value, groups.value)
})

function close(): void {
  emit('update:open', false)
}

async function toggleItem(key: string): Promise<void> {
  const row = props.row
  if (!row) return
  const next: Record<string, boolean> = {}
  for (const [k, value] of Object.entries(checklist.value)) {
    if (k !== key && value === true) next[k] = true
  }
  if (checklist.value[key] !== true) next[key] = true
  checklist.value = next
  progress.value = checklistProgress(next, groups.value)
  saving.value = true
  saveError.value = ''
  try {
    const res = await api.patch<{
      data: { progress: CandidateChecklistRow['progress']; checklist_year: number }
    }>(`/api/youth/trackers/checklists/${row.id}`, { checklist: next })
    progress.value = res.data.progress ?? checklistProgress(next, groups.value)
    emit('updated', {
      id: row.id,
      checklist: next,
      checklist_year: res.data.checklist_year ?? rowYear.value,
      progress: progress.value,
    })
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : 'Could not save checklist'
  } finally {
    saving.value = false
  }
}

async function resetForYear(): Promise<void> {
  const row = props.row
  if (!row) return
  const target = year.value
  if (target === rowYear.value) {
    notice.value = 'Choose a different year to reset the checklist.'
    return
  }
  const message =
    `Reset ${row.person_name ?? 'this candidate'}'s checklist for ${target}? ` +
    `The ${rowYear.value} checklist will be archived and a fresh ${target} checklist started.`
  if (!confirm(message)) return
  saving.value = true
  saveError.value = ''
  notice.value = ''
  try {
    const res = await api.patch<{
      data: {
        progress: CandidateChecklistRow['progress']
        checklist_year: number
        checklist: Record<string, boolean>
      }
    }>(`/api/youth/trackers/checklists/${row.id}`, { year: target, reset: true })
    checklist.value = res.data.checklist ?? {}
    rowYear.value = res.data.checklist_year ?? target
    progress.value = res.data.progress ?? checklistProgress(checklist.value, groups.value)
    notice.value = `Checklist reset for ${rowYear.value}. Previous checklist archived.`
    emit('updated', {
      id: row.id,
      checklist: checklist.value,
      checklist_year: rowYear.value,
      progress: progress.value,
    })
  } catch (cause) {
    saveError.value =
      cause instanceof Error ? cause.message : 'Could not reset the checklist'
  } finally {
    saving.value = false
  }
}

function startTemplateEdit(): void {
  draftGroups.value = JSON.parse(JSON.stringify(groups.value)) as ChecklistGroup[]
  templateError.value = ''
  editingTemplate.value = true
}

function cancelTemplateEdit(): void {
  editingTemplate.value = false
  templateError.value = ''
}

function addGroup(): void {
  const index = draftGroups.value.length + 1
  draftGroups.value.push({
    key: `group_${Date.now()}`,
    title: `New group ${index}`,
    items: [{ key: `item_${Date.now()}`, label: 'New checklist item' }],
  })
}

function removeGroup(index: number): void {
  draftGroups.value.splice(index, 1)
}

function addItem(groupIndex: number): void {
  const group = draftGroups.value[groupIndex]
  if (!group) return
  group.items.push({
    key: `${group.key}.item_${Date.now()}`,
    label: 'New checklist item',
  })
}

function removeItem(groupIndex: number, itemIndex: number): void {
  draftGroups.value[groupIndex]?.items.splice(itemIndex, 1)
}

function moveGroup(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= draftGroups.value.length) return
  const copy = [...draftGroups.value]
  const [entry] = copy.splice(index, 1)
  if (entry) copy.splice(target, 0, entry)
  draftGroups.value = copy
}

function moveItem(groupIndex: number, itemIndex: number, delta: number): void {
  const group = draftGroups.value[groupIndex]
  if (!group) return
  const target = itemIndex + delta
  if (target < 0 || target >= group.items.length) return
  const copy = [...group.items]
  const [entry] = copy.splice(itemIndex, 1)
  if (entry) copy.splice(target, 0, entry)
  group.items = copy
}

async function saveTemplate(): Promise<void> {
  templateSaving.value = true
  templateError.value = ''
  try {
    const res = await api.put<{
      data: { year: number; groups: ChecklistGroup[]; custom: boolean }
    }>('/api/youth/trackers/checklists/template', {
      year: year.value,
      groups: draftGroups.value,
    })
    groups.value = res.data.groups
    templateCustom.value = true
    editingTemplate.value = false
    if (year.value === rowYear.value) {
      progress.value = checklistProgress(checklist.value, groups.value)
      emit('updated', {
        id: props.row?.id ?? '',
        checklist: checklist.value,
        checklist_year: rowYear.value,
        progress: progress.value,
      })
    }
    notice.value = `Checklist template saved for ${year.value}.`
  } catch (cause) {
    templateError.value =
      cause instanceof Error ? cause.message : 'Could not save the template'
  } finally {
    templateSaving.value = false
  }
}
</script>

<template>
  <UModal
    :dismissible="false"
    :open="open"
    :title="`Checklist — ${row?.person_name ?? 'Candidate'}`"
    :description="`${progress.done} of ${progress.total} complete · ${rowYear} checklist`"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form
        id="candidate-checklist-form"
        @submit.prevent="editingTemplate && saveTemplate()"
      >
        <div
          class="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <UFormField label="Checklist year" class="w-32">
            <USelect v-model="year" :items="yearOptions" class="w-full" />
          </UFormField>
          <UButton
            v-if="year !== rowYear"
            size="sm"
            color="warning"
            variant="soft"
            icon="i-lucide-rotate-ccw"
            :label="`Reset for ${year}`"
            :loading="saving"
            @click="resetForYear"
          />
          <UButton
            v-if="!editingTemplate"
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-pencil"
            :label="`Edit template (${year})`"
            :disabled="templateLoading"
            @click="startTemplateEdit"
          />
          <span v-if="year === rowYear" class="pb-1 text-xs text-gray-500">
            Current year · {{ templateCustom ? 'custom template' : 'default template' }}
          </span>
        </div>
        <UAlert
          v-if="notice"
          class="mb-3"
          color="success"
          variant="subtle"
          :title="notice"
        />
        <div
          v-if="templateLoading"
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
        <div
          v-else-if="editingTemplate"
          class="max-h-[60vh] space-y-3 overflow-y-auto pr-1"
        >
          <div
            v-for="(group, gi) in draftGroups"
            :key="`${group.key}-${gi}`"
            class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="mb-2 flex items-center gap-1.5">
              <UInput v-model="group.title" class="flex-1" aria-label="Group title" />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-arrow-up"
                aria-label="Move group up"
                :disabled="gi === 0"
                @click="moveGroup(gi, -1)"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-arrow-down"
                aria-label="Move group down"
                :disabled="gi === draftGroups.length - 1"
                @click="moveGroup(gi, 1)"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                aria-label="Remove group"
                @click="removeGroup(gi)"
              />
            </div>
            <ul class="space-y-2">
              <li
                v-for="(item, ii) in group.items"
                :key="`${item.key}-${ii}`"
                class="flex items-center gap-2"
              >
                <UInput
                  v-model="item.label"
                  class="flex-1"
                  aria-label="Checklist item label"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-arrow-up"
                  aria-label="Move item up"
                  :disabled="ii === 0"
                  @click="moveItem(gi, ii, -1)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-arrow-down"
                  aria-label="Move item down"
                  :disabled="ii === group.items.length - 1"
                  @click="moveItem(gi, ii, 1)"
                />
                <UButton
                  size="xs"
                  color="error"
                  variant="ghost"
                  icon="i-lucide-x"
                  aria-label="Remove item"
                  :disabled="group.items.length <= 1"
                  @click="removeItem(gi, ii)"
                />
              </li>
            </ul>
            <UButton
              class="mt-2"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-plus"
              label="Add item"
              @click="addItem(gi)"
            />
          </div>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            label="Add group"
            @click="addGroup"
          />
          <UAlert
            v-if="templateError"
            color="error"
            variant="subtle"
            title="Could not save template"
            :description="templateError"
          />
        </div>
        <div v-else class="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
          <section
            v-for="group in groups"
            :key="group.key"
            class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <h3 class="mb-2 text-sm font-semibold">{{ group.title }}</h3>
            <ul class="space-y-1.5">
              <li v-for="item in group.items" :key="item.key">
                <label class="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    class="mt-0.5 size-4 accent-primary-600"
                    :checked="checklist[item.key] === true"
                    :disabled="saving || year !== rowYear"
                    @change="toggleItem(item.key)"
                  />
                  <span :class="checklist[item.key] ? 'text-gray-500 line-through' : ''">
                    {{ item.label }}
                  </span>
                </label>
              </li>
            </ul>
          </section>
        </div>
        <UAlert
          v-if="saveError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="saveError"
        />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <template v-if="editingTemplate">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="cancelTemplateEdit"
          />
          <UButton
            type="submit"
            form="candidate-checklist-form"
            icon="i-lucide-save"
            :label="`Save template (${year})`"
            :loading="templateSaving"
          />
        </template>
        <UButton v-else color="neutral" variant="ghost" label="Close" @click="close" />
      </div>
    </template>
  </UModal>
</template>
