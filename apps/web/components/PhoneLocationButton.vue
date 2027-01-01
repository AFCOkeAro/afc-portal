<script setup lang="ts">
import { getPhoneLocation } from '~/utils/geolocation'

type CoordinateKind = 'branch' | 'bsc' | 'school' | 'household' | 'person'

const props = withDefaults(
  defineProps<{
    kind: CoordinateKind
    id: string
    overwrite?: boolean
    label?: string
    compact?: boolean
  }>(),
  {
    overwrite: true,
    label: 'Set location from my phone',
    compact: false,
  },
)

const emit = defineEmits<{
  saved: [
    payload: {
      kind: CoordinateKind
      id: string
      latitude: number
      longitude: number
    },
  ]
}>()

const api = useApi()
const saving = ref(false)
const error = ref('')
const message = ref('')

async function capture(): Promise<void> {
  if (!props.id) return
  saving.value = true
  error.value = ''
  message.value = ''
  try {
    const location = await getPhoneLocation()
    const res = await api.post<{
      data: {
        kind: CoordinateKind
        id: string
        latitude: number
        longitude: number
      }
    }>('/api/coordinates/set', {
      kind: props.kind,
      id: props.id,
      latitude: location.latitude,
      longitude: location.longitude,
      overwrite: props.overwrite,
    })
    message.value = 'Location saved from your phone.'
    emit('saved', res.data)
  } catch (cause) {
    const err = cause as { data?: { message?: string }; message?: string }
    error.value = err.data?.message ?? err.message ?? 'Could not save the phone location.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="inline-flex max-w-full flex-col gap-1">
    <UButton
      :size="compact ? 'xs' : 'sm'"
      color="neutral"
      variant="outline"
      icon="i-lucide-map-pin"
      :label="saving ? 'Getting location…' : label"
      :loading="saving"
      :disabled="!id"
      @click="capture"
    />
    <p v-if="message" class="text-xs text-emerald-700 dark:text-emerald-300">
      {{ message }}
    </p>
    <p v-if="error" class="text-xs text-red-600 dark:text-red-300">{{ error }}</p>
  </div>
</template>
