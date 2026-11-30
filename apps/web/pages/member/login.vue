<script setup lang="ts">
import { ApiRequestError } from '~/composables/useApi'

definePageMeta({ layout: 'auth' })

const auth = useAuth()
const email = ref('')
const password = ref('')
const submitting = ref(false)
const errorMessage = ref<string | null>(null)

async function submit() {
  submitting.value = true
  errorMessage.value = null
  try {
    await auth.login({ email: email.value, password: password.value })
    await navigateTo('/member', { replace: true })
  } catch (cause) {
    errorMessage.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Member sign-in failed. Check your email and password.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UCard>
    <h2 class="text-base font-semibold">Member sign in</h2>
    <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
      Use the email and password you chose when you registered.
    </p>

    <form class="mt-6 space-y-4" @submit.prevent="submit">
      <UFormField label="Email address" name="email" required>
        <UInput
          v-model="email"
          type="email"
          name="email"
          autocomplete="username"
          required
          class="w-full"
          placeholder="you@example.com"
        />
      </UFormField>

      <UFormField label="Password" name="password" required>
        <UInput
          v-model="password"
          type="password"
          name="password"
          autocomplete="current-password"
          required
          class="w-full"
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
        label="Sign in"
        trailing-icon="i-lucide-arrow-right"
      />
    </form>

    <p class="mt-6 text-sm text-gray-500">
      <NuxtLink to="/" class="text-primary">Back to the church site</NuxtLink>
    </p>
  </UCard>
</template>
