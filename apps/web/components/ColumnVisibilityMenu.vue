<script setup lang="ts">
/**
 * ColumnVisibilityMenu — "Columns" dropdown for register tables (board
 * Dec 2026): tick to add/remove table columns. Choices persist per user +
 * page via useColumnVisibility; this component is presentational only.
 */
const props = defineProps<{
  columns: Array<{ key: string; label: string }>
  modelValue: string[]
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

function toggle(key: string, checked: boolean): void {
  const next = checked
    ? [...new Set([...props.modelValue, key])]
    : props.modelValue.filter((k) => k !== key)
  // Keep definition order so the menu itself never re-sorts.
  emit(
    'update:modelValue',
    props.columns.map((c) => c.key).filter((k) => next.includes(k)),
  )
}

function reset(): void {
  emit(
    'update:modelValue',
    props.columns.map((c) => c.key),
  )
}
</script>

<template>
  <UPopover>
    <UButton
      color="neutral"
      variant="outline"
      icon="i-lucide-columns-3"
      label="Columns"
      aria-label="Choose visible columns"
    />
    <template #content>
      <div class="w-56 p-2">
        <p class="px-2 pb-1 text-xs font-bold uppercase tracking-wide text-gray-500">
          Show columns
        </p>
        <label
          v-for="col in columns"
          :key="col.key"
          class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          <UCheckbox
            :model-value="modelValue.includes(col.key)"
            :aria-label="`Show ${col.label} column`"
            @update:model-value="
              (v: boolean | 'indeterminate') => toggle(col.key, v === true)
            "
          />
          {{ col.label }}
        </label>
        <div class="mt-1 border-t border-gray-200 pt-1 dark:border-gray-800">
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            label="Reset columns"
            class="w-full justify-start"
            @click="reset"
          />
        </div>
      </div>
    </template>
  </UPopover>
</template>
