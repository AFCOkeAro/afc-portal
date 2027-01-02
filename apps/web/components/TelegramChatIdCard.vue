<script setup lang="ts">
/** Self-service Telegram chat id card for staff settings and member profile. */
const api = useApi()

interface ChatIdResponse {
  data: { linked: boolean; telegram_chat_id: string | null }
}

const loading = ref(true)
const linked = ref(true)
const chatId = ref('')
const saving = ref(false)
const message = ref('')
const errorMessage = ref('')

async function load(): Promise<void> {
  loading.value = true
  try {
    const res = await api.get<ChatIdResponse>('/api/me/telegram-chat-id')
    linked.value = res.data.linked
    chatId.value = res.data.telegram_chat_id ?? ''
  } catch (cause) {
    errorMessage.value =
      cause instanceof Error ? cause.message : 'Could not load your Telegram chat ID.'
  } finally {
    loading.value = false
  }
}

async function save(): Promise<void> {
  saving.value = true
  message.value = ''
  errorMessage.value = ''
  try {
    const res = await api.patch<ChatIdResponse>('/api/me/telegram-chat-id', {
      telegram_chat_id: chatId.value.trim() || null,
    })
    chatId.value = res.data.telegram_chat_id ?? ''
    message.value = chatId.value
      ? 'Saved — Telegram reports and alerts will be sent to this chat.'
      : 'Cleared.'
  } catch (cause) {
    const err = cause as { message?: string; fields?: Record<string, string> }
    errorMessage.value =
      err.fields?.telegram_chat_id ??
      err.message ??
      'Could not save your Telegram chat ID.'
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <UCard>
    <template #header>
      <div>
        <h2 class="text-base font-semibold">Telegram chat ID</h2>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Receive your scoped reports, group updates and approval alerts on Telegram.
        </p>
      </div>
    </template>
    <div v-if="loading" role="status" aria-live="polite" class="text-sm text-gray-500">
      Loading…
    </div>
    <div v-else-if="!linked" class="text-sm text-gray-500">
      This login is not linked to a person profile yet. Ask the church office to link your
      staff login to your person record.
    </div>
    <form v-else class="space-y-3" @submit.prevent="save">
      <UFormField
        label="Telegram chat ID"
        name="telegram_chat_id"
        :error="errorMessage || undefined"
        hint="Message the church bot with /id to get your chat ID, then paste it here."
      >
        <UInput
          v-model="chatId"
          class="w-full"
          placeholder="e.g. 123456789"
          inputmode="numeric"
          autocomplete="off"
        />
      </UFormField>
      <div class="flex flex-wrap items-center gap-3">
        <UButton type="submit" :loading="saving" label="Save chat ID" />
        <span v-if="message" class="text-sm text-green-700 dark:text-green-300">
          {{ message }}
        </span>
      </div>
    </form>
  </UCard>
</template>
