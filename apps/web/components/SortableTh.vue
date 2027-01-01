<script setup lang="ts">
defineProps<{
  label: string
  columnKey: string
  sortKey: string | null
  sortDir: 'asc' | 'desc'
}>()
const emit = defineEmits<{ sort: [key: string] }>()
</script>

<template>
  <th
    class="px-3 py-2 font-medium"
    :aria-sort="
      sortKey === columnKey ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
    "
  >
    <button
      type="button"
      class="inline-flex items-center gap-1 text-left font-medium uppercase tracking-wide text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
      :aria-label="
        sortKey === columnKey
          ? `Sort by ${label}, currently ${sortDir === 'asc' ? 'ascending' : 'descending'}`
          : `Sort by ${label}`
      "
      @click="emit('sort', columnKey)"
    >
      {{ label }}
      <UIcon
        :name="
          sortKey === columnKey
            ? sortDir === 'asc'
              ? 'i-lucide-arrow-up'
              : 'i-lucide-arrow-down'
            : 'i-lucide-chevrons-up-down'
        "
        class="size-3.5"
      />
    </button>
  </th>
</template>
