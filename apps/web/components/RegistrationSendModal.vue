<script setup lang="ts">
import type { RegistrationRow } from '~/types/portal'

/**
 * Individual ticket resend (AFC-1352).
 *
 * Manual repair path when the automatic confirmation never arrived. The
 * server reads the stored email/phone; this modal only chooses the channels
 * and reports each channel's real outcome.
 */
const props = defineProps<{
  open: boolean
  registration: RegistrationRow | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const api = useApi()
const sending = ref(false)
const formError = ref('')
const sendEmail = ref(true)
const sendWhatsapp = ref(true)

interface ChannelResult {
  status: 'sent' | 'failed'
  code?: string
  message?: string
  provider_reference?: string | null
}

const results = ref<{ email?: ChannelResult; whatsapp?: ChannelResult }>({})

const hasEmail = computed(() => Boolean(props.registration?.email?.trim()))
const hasPhone = computed(() => Boolean(props.registration?.phone?.trim()))

watch(
  () => props.open,
  (open: boolean) => {
    if (!open) return
    formError.value = ''
    results.value = {}
    sendEmail.value = hasEmail.value
    sendWhatsapp.value = hasPhone.value
  },
  { immediate: true },
)

function close(): void {
  emit('update:open', false)
}

async function submit(): Promise<void> {
  if (!props.registration) return
  formError.value = ''
  results.value = {}
  if (!sendEmail.value && !sendWhatsapp.value) {
    formError.value = 'Choose email, WhatsApp, or both.'
    return
  }
  const channel =
    sendEmail.value && sendWhatsapp.value
      ? 'both'
      : sendEmail.value
        ? 'email'
        : 'whatsapp'
  sending.value = true
  try {
    const response = await api.post<{
      data: { email?: ChannelResult; whatsapp?: ChannelResult }
    }>(`/api/events/registrations/${props.registration.id}/send`, { channel })
    results.value = response.data
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'The ticket could not be sent'
  } finally {
    sending.value = false
  }
}

function label(result: ChannelResult): string {
  if (result.status === 'sent') return 'Sent'
  return 'Failed'
}
</script>

<template>
  <UModal
    :dismissible="false"
    :open="open"
    class="sm:!max-w-lg"
    :title="`Send ticket — ${registration?.person_name ?? 'registration'}`"
    description="Resend the ticket to the contacts stored on this registration. The recipient cannot be changed here."
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form id="registration-send-form" @submit.prevent="submit()">
        <div class="space-y-4">
          <UAlert
            v-if="formError"
            color="error"
            variant="subtle"
            :description="formError"
          />

          <div class="rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
            <p class="font-mono text-xs text-gray-500">
              {{ registration?.ticket_code || 'Ticket code pending' }}
            </p>
            <p class="mt-1">
              <span class="text-gray-500">Email:</span>
              {{ registration?.email || 'none on file' }}
            </p>
            <p>
              <span class="text-gray-500">WhatsApp:</span>
              {{ registration?.phone || 'none on file' }}
            </p>
          </div>

          <div class="space-y-2">
            <UCheckbox
              v-model="sendEmail"
              :disabled="!hasEmail"
              :label="
                hasEmail
                  ? 'Email the ticket with QR and calendar file'
                  : 'Email — no address on file'
              "
            />
            <UCheckbox
              v-model="sendWhatsapp"
              :disabled="!hasPhone"
              :label="
                hasPhone
                  ? 'WhatsApp the ticket QR through the approved template'
                  : 'WhatsApp — no number on file'
              "
            />
          </div>

          <div v-if="results.email || results.whatsapp" class="space-y-2">
            <div
              v-if="results.email"
              class="flex items-start justify-between gap-3 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <div>
                <p class="font-medium">Email</p>
                <p class="text-xs text-gray-500">
                  {{ results.email.message || 'Ticket email sent.' }}
                </p>
              </div>
              <UBadge
                :color="results.email.status === 'sent' ? 'success' : 'error'"
                variant="subtle"
              >
                {{ label(results.email) }}
              </UBadge>
            </div>
            <div
              v-if="results.whatsapp"
              class="flex items-start justify-between gap-3 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <div>
                <p class="font-medium">WhatsApp</p>
                <p class="text-xs text-gray-500">
                  {{
                    results.whatsapp.message ||
                    (results.whatsapp.status === 'sent'
                      ? `Accepted by Meta${results.whatsapp.provider_reference ? ` · ${results.whatsapp.provider_reference}` : ''}`
                      : 'No provider reference.')
                  }}
                </p>
              </div>
              <UBadge
                :color="results.whatsapp.status === 'sent' ? 'success' : 'error'"
                variant="subtle"
              >
                {{ label(results.whatsapp) }}
              </UBadge>
            </div>
          </div>
        </div>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Close" @click="close" />
        <UButton
          type="submit"
          form="registration-send-form"
          label="Send ticket"
          icon="i-lucide-send"
          :loading="sending"
          :disabled="!hasEmail && !hasPhone"
        />
      </div>
    </template>
  </UModal>
</template>
