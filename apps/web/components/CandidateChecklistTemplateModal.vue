<script setup lang="ts">
import { defaultChecklistGroups } from '@afc/shared'
import type { ChecklistGroup } from '@afc/shared'

/**
 * Global candidate/school-leaver checklist template editor (batch 78).
 * Year 0 = the all-years default template; a year-specific row overrides it.
 * Items and groups can be moved up/down; order is the saved order.
 */
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: [payload: { year: number; groups: ChecklistGroup[] }]
}>()

const api = useApi()
const scopeYear = ref(0)
const yearOptions = computed(() => {
  const current = new Date().getFullYear()
  return [
    { label: 'All years (default template)', value: 0 },
    ...[0, 1, 2, 3, 4, 5].map((offset) => {
      const year = current + offset
      return { label: String(year), value: year }
    }),
  ]
})
const groups = ref<ChecklistGroup[]>(defaultChecklistGroups())
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const custom = ref(false)

async function loadTemplate(): Promise<void> {
  loading.value = true
  error.value = ''
  notice.value = ''
  try {
    const res = await api.get<{
      data: { year: number; groups: ChecklistGroup[]; custom: boolean }
    }>('/api/youth/trackers/checklists/template', {
      query: { year: scopeYear.value },
    })
    groups.value = JSON.parse(
      JSON.stringify(res.data.groups ?? defaultChecklistGroups()),
    ) as ChecklistGroup[]
    custom.value = res.data.custom === true
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Could not load the checklist template'
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.open, scopeYear.value] as const,
  async (state: readonly [boolean, number]) => {
    if (!state[0]) return
    await loadTemplate()
  },
  { immediate: true },
)

function addGroup(): void {
  const suffix = Date.now()
  groups.value.push({
    key: `group_${suffix}`,
    title: `New group ${groups.value.length + 1}`,
    items: [{ key: `group_${suffix}.item_${suffix}`, label: 'New checklist item' }],
  })
}
function removeGroup(index: number): void {
  groups.value.splice(index, 1)
}
function moveGroup(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= groups.value.length) return
  const copy = [...groups.value]
  const [entry] = copy.splice(index, 1)
  if (entry) copy.splice(target, 0, entry)
  groups.value = copy
}
function addItem(groupIndex: number): void {
  const group = groups.value[groupIndex]
  if (!group) return
  const suffix = Date.now()
  group.items.push({
    key: `${group.key}.item_${suffix}_${group.items.length}`,
    label: 'New checklist item',
  })
}
function removeItem(groupIndex: number, itemIndex: number): void {
  groups.value[groupIndex]?.items.splice(itemIndex, 1)
}
function moveItem(groupIndex: number, itemIndex: number, delta: number): void {
  const group = groups.value[groupIndex]
  if (!group) return
  const target = itemIndex + delta
  if (target < 0 || target >= group.items.length) return
  const copy = [...group.items]
  const [entry] = copy.splice(itemIndex, 1)
  if (entry) copy.splice(target, 0, entry)
  group.items = copy
}

async function save(): Promise<void> {
  error.value = ''
  notice.value = ''
  if (groups.value.length === 0) {
    error.value = 'Keep at least one checklist group.'
    return
  }
  for (const group of groups.value) {
    if (group.title.trim() === '') {
      error.value = 'Every group needs a title.'
      return
    }
    if (group.items.length === 0) {
      error.value = 'Every group needs at least one item.'
      return
    }
    if (group.items.some((item: { label: string }) => item.label.trim() === '')) {
      error.value = 'Every checklist item needs a label.'
      return
    }
  }
  saving.value = true
  try {
    const res = await api.put<{
      data: { year: number; groups: ChecklistGroup[]; custom: boolean }
    }>('/api/youth/trackers/checklists/template', {
      year: scopeYear.value,
      groups: groups.value,
    })
    groups.value = res.data.groups
    custom.value = true
    notice.value =
      scopeYear.value === 0
        ? 'Default checklist template saved for all years.'
        : `Checklist template saved for ${scopeYear.value}.`
    emit('saved', { year: res.data.year, groups: res.data.groups })
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Could not save the checklist template'
  } finally {
    saving.value = false
  }
}

function close(): void {
  emit('update:open', false)
}
</script>

<template>
  <UModal
    :open="open"
    title="Edit school leaver checklist"
    description="Edit the checklist template for all candidates. Move groups and items up or down to change their order."
    :dismissible="false"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form id="checklist-template-form" @submit.prevent="save">
        <div
          class="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <UFormField label="Template scope" class="w-72">
            <USelect
              v-model="scopeYear"
              :items="yearOptions"
              class="w-full"
              aria-label="Checklist template year"
            />
          </UFormField>
          <span class="pb-2 text-xs text-gray-500">
            {{
              scopeYear === 0
                ? 'Applies to every candidate/year unless a year-specific template exists.'
                : `Applies to every candidate on the ${scopeYear} checklist.`
            }}
            {{ custom ? 'Custom template' : 'Default template' }}
          </span>
        </div>
        <UAlert
          v-if="notice"
          class="mb-3"
          color="success"
          variant="subtle"
          :title="notice"
        />
        <UAlert
          v-if="error"
          class="mb-3"
          color="error"
          variant="subtle"
          title="Could not save checklist template"
          :description="error"
        />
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
        <div v-else class="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          <div
            v-for="(group, gi) in groups"
            :key="`${group.key}-${gi}`"
            class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="mb-2 flex items-center gap-1.5">
              <UInput v-model="group.title" class="flex-1" aria-label="Group title" />
              <UTooltip text="Move group up">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-arrow-up"
                  aria-label="Move group up"
                  :disabled="gi === 0"
                  @click="moveGroup(gi, -1)"
                />
              </UTooltip>
              <UTooltip text="Move group down">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-arrow-down"
                  aria-label="Move group down"
                  :disabled="gi === groups.length - 1"
                  @click="moveGroup(gi, 1)"
                />
              </UTooltip>
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                aria-label="Remove group"
                :disabled="groups.length <= 1"
                @click="removeGroup(gi)"
              />
            </div>
            <ul class="space-y-2">
              <li
                v-for="(item, ii) in group.items"
                :key="`${item.key}-${ii}`"
                class="flex items-center gap-1.5"
              >
                <UInput
                  v-model="item.label"
                  class="flex-1"
                  aria-label="Checklist item label"
                />
                <UTooltip text="Move item up">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-arrow-up"
                    aria-label="Move item up"
                    :disabled="ii === 0"
                    @click="moveItem(gi, ii, -1)"
                  />
                </UTooltip>
                <UTooltip text="Move item down">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-arrow-down"
                    aria-label="Move item down"
                    :disabled="ii === group.items.length - 1"
                    @click="moveItem(gi, ii, 1)"
                  />
                </UTooltip>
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
        </div>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Close" @click="close" />
        <UButton
          type="submit"
          form="checklist-template-form"
          icon="i-lucide-save"
          label="Save checklist template"
          :loading="saving"
        />
      </div>
    </template>
  </UModal>
</template>
