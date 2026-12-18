<script setup lang="ts">
import { ApiRequestError } from '~/composables/useApi'

definePageMeta({ layout: 'auth' })

const api = useApi()
const email = ref('')
const submitting = ref(false)
const errorMessage = ref<string | null>(null)
const ack = ref<string | null>(null)

async function submit() {
  errorMessage.value = null
  ack.value = null
  submitting.value = true
  try {
    const response = await api.post<{ message: string }>(
      '/api/auth/staff-password/request',
      { email: email.value },
    )
    ack.value = response.message
  } catch (cause) {
    errorMessage.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'The request could not be sent. Try again shortly.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UCard>
    <h2 class="text-base font-semibold">Reset staff password</h2>
    <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
      Enter your staff email. If it belongs to a staff account, we will send a secure
      password reset link valid for 60 minutes.
    </p>
    <form class="mt-6 space-y-4" @submit.prevent="submit">
      <UFormField label="Email address" name="email" required>
        <UInput
          v-model="email"
          type="email"
          name="email"
          autocomplete="email"
          required
          class="w-full"
          placeholder="you@example.com"
        />
      </UFormField>
      <UAlert
        v-if="errorMessage"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :description="errorMessage"
        role="alert"
      />
      <UButton
        type="submit"
        block
        :loading="submitting"
        label="Send reset link"
        trailing-icon="i-lucide-mail"
      />
    </form>
    <UAlert
      v-if="ack"
      class="mt-6"
      color="success"
      variant="subtle"
      icon="i-lucide-mail-check"
      :title="ack"
      description="Check your email (and spam folder) for the link."
    />
    <p class="mt-6 text-sm text-gray-500">
      <NuxtLink to="/staff/login" class="text-primary">Back to staff sign in</NuxtLink>
    </p>
  </UCard>
</template>
