<script setup lang="ts">
/**
 * The member sign-in form, shared by the portal's default `/login` and the
 * `/member/login` alias (AFC-1454: member login is the default surface, so
 * anyone arriving at the portal signs in on the first page they see — the
 * middleware routes each signed-in identity to its own shell afterwards).
 *
 * `staffLink` is passed by the page: the default `/login` offers the staff
 * entrance, `/member/login` does not need it.
 */
import { isMemberOnlyStaffRoles, userStaffRoles } from '@afc/shared'
import { ApiRequestError } from '~/composables/useApi'

const props = defineProps<{ staffLink?: boolean }>()

const route = useRoute()
const auth = useAuth()
const api = useApi()
const email = ref('')
const password = ref('')
const submitting = ref(false)
const errorMessage = ref<string | null>(null)

// AFC-1314: the reset flow redirects here with ?reset=1 after a successful
// set-password, so the member sees the next step instead of a bare form.
const justReset = computed(() => route.query.reset === '1')
// The welcome-email confirm link lands here with ?verified=1 after the
// address check stamps the record.
const justVerified = computed(() => route.query.verified === '1')

async function submit() {
  submitting.value = true
  errorMessage.value = null
  try {
    const session = await auth.login({ email: email.value, password: password.value })
    const roles = userStaffRoles(session.user).map(String)
    const isMember = isMemberOnlyStaffRoles(roles) && Boolean(session.user.personId)
    if (!isMember) {
      await navigateTo('/dashboard', { replace: true })
      return
    }
    let target = '/member'
    try {
      const organiser = await api.get<{
        data: { is_organiser: boolean }
      }>('/api/organiser/me')
      if (organiser.data?.is_organiser) target = '/organiser'
    } catch {
      // Not an organiser endpoint failure should never block member sign-in.
    }
    await navigateTo(target, { replace: true })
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
    <div class="mb-4 flex flex-col items-center text-center">
      <div class="rounded-2xl bg-slate-900 px-5 py-3 shadow-sm dark:bg-slate-800">
        <img
          src="/afc-logo.png"
          alt="Apostolic Faith Church — Jesus, the light of the world"
          class="h-24 w-auto"
        />
      </div>
    </div>
    <h2 class="text-base font-semibold">Member sign in</h2>
    <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
      Use the email and password you chose when you registered.
    </p>

    <UAlert
      v-if="justReset"
      class="mt-4"
      color="success"
      variant="subtle"
      icon="i-lucide-circle-check"
      title="Your password is set"
      description="Sign in with the password you just chose."
    />

    <UAlert
      v-if="justVerified"
      class="mt-4"
      color="success"
      variant="subtle"
      icon="i-lucide-mail-check"
      title="Email confirmed"
      description="That address is confirmed — it stays on your record for tickets and updates."
    />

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

    <div class="mt-4 space-y-1 text-sm">
      <p>
        <NuxtLink to="/member/forgot" class="text-primary">Forgot password?</NuxtLink>
      </p>
      <p class="text-gray-500 dark:text-gray-400">
        No password yet, or first time here?
        <NuxtLink to="/member/forgot" class="text-primary">Set your password</NuxtLink>
        — we email you a link.
      </p>
      <p class="text-gray-500 dark:text-gray-400">
        Existing record and need to update your details?
        <NuxtLink to="/membership" class="text-primary">Use the membership form</NuxtLink>
        — it updates your record and sets up your login.
      </p>
      <p v-if="props.staffLink" class="text-gray-500 dark:text-gray-400">
        Church staff?
        <NuxtLink to="/staff/login" class="text-primary">Use the staff entrance</NuxtLink>
      </p>
    </div>

    <p class="mt-6 text-sm text-gray-500">
      <NuxtLink to="/" class="text-primary">Back to the church site</NuxtLink>
    </p>
  </UCard>
</template>
