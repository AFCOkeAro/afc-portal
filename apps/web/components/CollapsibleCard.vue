<script setup lang="ts">
/**
 * A UCard with a visible collapse control.
 *
 * `empty` starts the card closed and re-closes it when the section becomes
 * empty; a user toggle wins until the next empty transition. Used on the
 * people/family profiles and the dashboard so long pages stay scannable.
 */
const props = withDefaults(
  defineProps<{
    empty?: boolean
    defaultOpen?: boolean
  }>(),
  // Vue defaults an absent Boolean prop to false. These sections are open
  // unless `empty` says otherwise, so the absence must remain `undefined`.
  { empty: undefined, defaultOpen: undefined },
)

// `null` means "follow the section": data opens, emptiness closes. A manual
// toggle stores true/false until the section becomes empty again.
const manual = ref<boolean | null>(props.defaultOpen ?? null)
const open = computed<boolean>(() => {
  if (props.empty === true) return false
  return manual.value ?? true
})

watch(
  () => props.empty,
  (empty: boolean | undefined) => {
    if (empty === true) manual.value = null
  },
  { immediate: true },
)

function toggle(): void {
  manual.value = !open.value
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1">
          <slot name="header" />
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :icon="open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          :aria-label="open ? 'Collapse section' : 'Expand section'"
          @click="toggle()"
        />
      </div>
    </template>
    <div v-show="open">
      <slot />
    </div>
    <template v-if="$slots.footer" #footer>
      <slot name="footer" />
    </template>
  </UCard>
</template>
