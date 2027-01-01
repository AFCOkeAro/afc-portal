<script setup lang="ts">
const { state, settle } = useConfirmDialog()

const open = computed({
  get: () => state.value !== null,
  set: (value: boolean) => {
    if (!value) settle(false)
  },
})
</script>

<template>
  <UModal
    v-model:open="open"
    :dismissible="false"
    :title="state?.title ?? 'Confirm action'"
  >
    <template #body>
      <p class="text-sm text-gray-600 dark:text-gray-300">{{ state?.message }}</p>
    </template>
    <template #footer>
      <div
        class="afc-safe-bottom flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end"
      >
        <UButton
          color="neutral"
          variant="ghost"
          :label="state?.cancelLabel ?? 'Cancel'"
          @click="settle(false)"
        />
        <UButton
          :color="state?.color ?? 'error'"
          :label="state?.confirmLabel ?? 'Confirm'"
          @click="settle(true)"
        />
      </div>
    </template>
  </UModal>
</template>
