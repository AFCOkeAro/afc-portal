<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const signingOut = ref(false)

const noStaffRole = computed(
  () =>
    props.error?.statusCode === 403 &&
    /no staff role/i.test(String(props.error?.statusMessage ?? '')),
)

async function signOut(): Promise<void> {
  signingOut.value = true
  try {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
  } catch {
    // Still clear local state and land on sign-in.
  }
  if (import.meta.client) {
    window.location.href = '/login'
  } else {
    await clearError({ redirect: '/login' })
  }
}
</script>

<template>
  <div
    class="flex min-h-screen items-center justify-center bg-gray-50 p-4 dark:bg-gray-950"
  >
    <div
      class="w-full max-w-md rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900"
    >
      <p class="text-sm font-semibold text-primary-600 dark:text-primary-400">
        Apostolic Faith Church Portal
      </p>
      <h1 class="mt-2 text-xl font-semibold text-gray-900 dark:text-white">
        {{ noStaffRole ? 'No staff access yet' : 'Something went wrong' }}
      </h1>
      <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
        {{
          noStaffRole
            ? 'This account has no staff role. Ask an area administrator for one. If your access was just updated, sign out and sign back in so the new role is loaded.'
            : error?.statusMessage || 'The page could not be loaded.'
        }}
      </p>
      <p v-if="error?.statusCode" class="mt-2 text-xs font-mono text-gray-400">
        Error {{ error.statusCode }}
      </p>
      <div class="mt-5 flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-log-out"
          label="Sign out and sign in"
          :loading="signingOut"
          @click="signOut"
        />
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-house"
          label="Home"
          to="/"
        />
      </div>
    </div>
  </div>
</template>
