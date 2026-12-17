<script setup lang="ts">
import { CANDIDATE_CHECKLIST, checklistProgress } from '@afc/shared'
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
      progress: CandidateChecklistRow['progress']
    },
  ]
}>()

const api = useApi()
const checklist = ref<Record<string, boolean>>({})
const progress = ref({ done: 0, total: 0, percent: 0 })
const saving = ref(false)
const saveError = ref('')

watch(
  () => [props.open, props.row?.id] as const,
  ([open]: readonly [boolean, string | undefined]) => {
    if (!open || !props.row) return
    checklist.value = { ...(props.row.checklist ?? {}) }
    progress.value = { ...props.row.progress }
    saveError.value = ''
  },
  { immediate: true },
)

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
  progress.value = checklistProgress(next)
  saving.value = true
  saveError.value = ''
  try {
    const res = await api.patch<{
      data: { progress: CandidateChecklistRow['progress'] }
    }>(`/api/youth/trackers/checklists/${row.id}`, { checklist: next })
    progress.value = res.data.progress ?? checklistProgress(next)
    emit('updated', { id: row.id, checklist: next, progress: progress.value })
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : 'Could not save checklist'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :open="open"
    :title="`Checklist — ${row?.person_name ?? 'Candidate'}`"
    :description="`${progress.done} of ${progress.total} complete`"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <div class="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
        <section
          v-for="group in CANDIDATE_CHECKLIST"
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
                  :disabled="saving"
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
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UButton color="neutral" variant="ghost" label="Close" @click="close" />
      </div>
    </template>
  </UModal>
</template>
