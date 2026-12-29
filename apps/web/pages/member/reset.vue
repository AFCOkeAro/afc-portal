<script setup lang="ts">
import { ApiRequestError } from '~/composables/useApi'

/**
 * Member set-password page (AFC-1314 item 2, parent AFC-1296).
 *
 * Reached from the emailed link (/member/reset?token=…), so it renders
 * without a session (auth.global.ts PUBLIC_ROUTES). The token stays in the
 * URL; the password is only ever POSTed to /api/auth/member-password/reset.
 * Success redirects to /login?reset=1 where the sign-in page shows
 * the "your password is set" notice.
 */
definePageMeta({ layout: 'auth' })

const api = useApi()
const route = useRoute()

const token = computed(() => {
  const value = route.query.token
  return typeof value === 'string' ? value.trim() : ''
})
const isStaffLink = computed(() => route.query.staff === '1')
const hasToken = computed(() => token.value.length > 0)

const password = ref('')
const confirm = ref('')
const submitting = ref(false)
const errorMessage = ref<string | null>(null)

async function submit() {
  errorMessage.value = null
  if (password.value.length < 8) {
    errorMessage.value = 'Choose a password with at least 8 characters.'
    return
  }
  if (password.value !== confirm.value) {
    errorMessage.value = 'The two passwords do not match.'
    return
  }
  submitting.value = true
  try {
    await api.post('/api/auth/member-password/reset', {
      token: token.value,
      password: password.value,
    })
    await navigateTo(isStaffLink.value ? '/staff/login?reset=1' : '/login?reset=1', {
      replace: true,
    })
  } catch (cause) {
    errorMessage.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'The link is not valid any more. Request a new set-password link.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UCard>
    <h2 class="text-base font-semibold">
      {{ isStaffLink ? 'Set your staff password' : 'Set your member password' }}
    </h2>
    <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
      {{
        isStaffLink
          ? 'Choose the password you will use to sign in to the staff portal.'
          : 'Choose the password you will use to sign in to the member portal.'
      }}
    </p>

    <template v-if="hasToken">
      <form class="mt-6 space-y-4" @submit.prevent="submit">
        <UFormField label="New password" name="password" required>
          <UInput
            v-model="password"
            type="password"
            name="password"
            autocomplete="new-password"
            required
            class="w-full"
            placeholder="At least 8 characters"
          />
        </UFormField>

        <UFormField label="Confirm password" name="confirm" required>
          <UInput
            v-model="confirm"
            type="password"
            name="confirm"
            autocomplete="new-password"
            required
            class="w-full"
            placeholder="Type it once more"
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
          label="Set password"
          trailing-icon="i-lucide-arrow-right"
        />
      </form>
    </template>

    <UAlert
      v-else
      class="mt-6"
      color="error"
      variant="subtle"
      icon="i-lucide-link-2-off"
      title="This link is not complete"
      description="Open the set-password link from your email, or request a new one below."
    />

    <p class="mt-6 text-sm text-gray-500">
      <NuxtLink
        :to="isStaffLink ? '/staff/forgot' : '/member/forgot'"
        class="text-primary"
      >
        Request a new set-password link
      </NuxtLink>
    </p>
  </UCard>
</template>
