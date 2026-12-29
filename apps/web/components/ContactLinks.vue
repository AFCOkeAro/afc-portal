<script setup lang="ts">
import { telHref, whatsappHref } from '~/utils/format'

/**
 * ContactLinks — a person's phone as BOTH a tel: call link and a WhatsApp
 * chat link (board Dec 2026). The number itself dials (tel:); the WhatsApp
 * icon opens wa.me in a new tab. WhatsApp appears only for valid numbers.
 */
const props = defineProps<{
  phone: string | null | undefined
}>()

const tel = computed(() => telHref(props.phone))
const wa = computed(() => whatsappHref(props.phone))
</script>

<template>
  <span class="inline-flex items-center gap-1.5">
    <a
      v-if="tel"
      :href="tel"
      class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
      :aria-label="`Call ${phone}`"
    >
      {{ phone }}
    </a>
    <span v-else>{{ phone || '—' }}</span>
    <a
      v-if="wa"
      :href="wa"
      target="_blank"
      rel="noopener"
      class="inline-flex size-6 items-center justify-center rounded-full bg-[#25D366]/15 text-[#128C4B] transition hover:bg-[#25D366]/30 dark:text-[#25D366]"
      :aria-label="`Message ${phone} on WhatsApp`"
      title="Chat on WhatsApp"
    >
      <UIcon name="i-lucide-message-circle" class="size-3.5" />
    </a>
  </span>
</template>
