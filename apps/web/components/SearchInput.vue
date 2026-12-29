<script setup lang="ts">
/**
 * Search field with a visible clear (X) control inside the box (AFC-1369).
 * Keeps the same v-model contract as UInput, so existing pages can swap it in.
 */
const props = withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    ariaLabel?: string
    icon?: string
    disabled?: boolean
  }>(),
  {
    placeholder: 'Search…',
    ariaLabel: 'Search',
    icon: 'i-lucide-search',
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  clear: []
}>()

function clear(): void {
  emit('update:modelValue', '')
  emit('clear')
}
</script>

<template>
  <UInput
    :model-value="props.modelValue"
    :placeholder="props.placeholder"
    :aria-label="props.ariaLabel"
    :icon="props.icon"
    :disabled="props.disabled"
    class="w-full"
    @update:model-value="emit('update:modelValue', String($event ?? ''))"
  >
    <template v-if="props.modelValue" #trailing>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        square
        icon="i-lucide-x"
        aria-label="Clear search"
        title="Clear search"
        @click="clear"
      />
    </template>
  </UInput>
</template>
