<script setup lang="ts">
const props = defineProps<{
  open: boolean
  branch?: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: []
}>()

const iframeSrc = computed(() => {
  const params = new URLSearchParams({ embedded: '1' })
  if (props.branch) params.set('branch', props.branch)
  return `/attendance/weekly?${params.toString()}`
})

function onMessage(event: MessageEvent): void {
  if (event.origin !== window.location.origin) return
  const data = event.data as { type?: string } | null
  if (data?.type === 'afc-attendance-saved') emit('saved')
}

onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<template>
  <UModal
    :dismissible="false"
    :open="open"
    title="Capture headcount"
    description="Weekly attendance sheet: services, special programs, newcomers and blessings."
    :ui="{
      content: 'sm:max-w-6xl',
      body: 'p-0 sm:p-0',
    }"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <iframe
        v-if="open"
        :src="iframeSrc"
        title="Weekly attendance sheet"
        class="h-[78vh] min-h-[520px] w-full rounded-lg border-0 bg-white"
      />
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          label="Close"
          @click="emit('update:open', false)"
        />
      </div>
    </template>
  </UModal>
</template>
