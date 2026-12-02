<script setup lang="ts">
/**
 * A UCard with a visible collapse control.
 *
 * `empty` starts the card closed and re-closes it when the section becomes
 * empty; a user toggle wins until the next empty transition. Used on the
 * people/family profiles and the dashboard so long pages stay scannable.
 */
const props = defineProps<{
  empty?: boolean
  defaultOpen?: boolean
}>()

const open = ref(props.defaultOpen ?? !props.empty)
const touched = ref(false)

watch(
  () => props.empty,
  (empty: boolean | undefined) => {
    if (empty) {
      open.value = false
      touched.value = false
    } else if (!touched.value) {
      open.value = true
    }
  },
)

function toggle(): void {
  touched.value = true
  open.value = !open.value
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
