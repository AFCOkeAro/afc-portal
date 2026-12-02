<script setup lang="ts">
/**
 * Sortable table header (AFC-1369). The visible label is the button; the
 * arrow states are spelled out for screen readers as well as shown.
 */
withDefaults(
  defineProps<{
    label: string
    sortKey: string
    activeKey?: string | null
    direction?: 'asc' | 'desc'
    align?: 'left' | 'right' | 'center'
    headerClass?: string
  }>(),
  { activeKey: null, direction: 'asc', align: 'left', headerClass: '' },
)

const emit = defineEmits<{ sort: [key: string] }>()
</script>

<template>
  <th
    scope="col"
    class="px-3 py-2 font-medium"
    :class="[
      {
        'text-left': align === 'left',
        'text-right': align === 'right',
        'text-center': align === 'center',
      },
      headerClass,
    ]"
  >
    <button
      type="button"
      class="inline-flex items-center gap-1 rounded text-xs uppercase tracking-wide text-gray-500 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 dark:text-gray-400 dark:hover:text-white"
      :aria-label="`Sort by ${label}`"
      @click="emit('sort', sortKey)"
    >
      <span>{{ label }}</span>
      <UIcon
        :name="
          activeKey === sortKey
            ? direction === 'asc'
              ? 'i-lucide-arrow-up'
              : 'i-lucide-arrow-down'
            : 'i-lucide-chevrons-up-down'
        "
        class="size-3.5"
        :class="activeKey === sortKey ? 'text-primary-600' : 'opacity-50'"
      />
    </button>
  </th>
</template>
