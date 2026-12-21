<script setup lang="ts">
import { ApiRequestError } from '~/composables/useApi'
import type { LoginResult } from '~/composables/useAuth'

/**
 * `/staff/login` — the staff entrance (AFC-1454). The default `/login` is the
 * member surface, so staff get their own discreet route. The global guard
 * sends a signed-in staff identity to `/dashboard` and a member to `/member`,
 * and the endpoint behind this form is the same rate-limited
 * `/api/auth/login` every other caller uses.
 *
 * Required email verification (board Dec 2026): after a valid password the
 * server emails a 6-digit code and this form switches to the verification step
 * before a session is issued.
 */
definePageMeta({ layout: 'auth' })

const auth = useAuth()
const route = useRoute()
const justReset = computed(() => route.query.reset === '1')
const email = ref('')
const password = ref('')
const submitting = ref(false)
const resending = ref(false)
const errorMessage = ref<string | null>(null)
const fieldErrors = ref<Record<string, string>>({})
const step = ref<'credentials' | 'code'>('credentials')
const code = ref('')
const challengeId = ref('')
const codeEmail = ref('')
const codeNotice = ref('')

async function finishAuthenticated(
  result: Extract<LoginResult, { status: 'authenticated' }>,
): Promise<void> {
  if (result.profileStatus?.missing_fields?.length) {
    await navigateTo(
      { path: '/member/profile', query: { required: '1' } },
      { replace: true },
    )
    return
  }
  await navigateTo('/dashboard', { replace: true })
}

async function submitCredentials(): Promise<void> {
  submitting.value = true
  errorMessage.value = null
  fieldErrors.value = {}
  try {
    const result = await auth.login({ email: email.value, password: password.value })
    if (result.status === 'verification_required') {
      challengeId.value = result.challengeId
      codeEmail.value = result.email
      code.value = ''
      codeNotice.value = ''
      step.value = 'code'
      return
    }
    await finishAuthenticated(result)
  } catch (cause) {
    if (cause instanceof ApiRequestError) {
      // 503 here means the Directus project is not deployed, which is the state
      // of this repository today. Say that rather than "sign-in failed", which
      // would send a developer looking at their own password.
      errorMessage.value =
        cause.status === 503
          ? 'Sign-in is not available yet: the Directus project has not been deployed. Set NUXT_STUB_AUTH=true to use the local stub identities.'
          : cause.message
      fieldErrors.value = cause.fields
    } else {
      errorMessage.value = 'Sign-in failed unexpectedly.'
    }
  } finally {
    submitting.value = false
  }
}

async function submitCode(): Promise<void> {
  submitting.value = true
  errorMessage.value = null
  fieldErrors.value = {}
  try {
    const result = await auth.verifyLogin({
      email: email.value,
      password: password.value,
      challengeId: challengeId.value,
      code: code.value.trim(),
    })
    if (result.status === 'authenticated') {
      await finishAuthenticated(result)
    }
  } catch (cause) {
    errorMessage.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'That verification code could not be checked. Try again.'
  } finally {
    submitting.value = false
  }
}

async function resendCode(): Promise<void> {
  resending.value = true
  errorMessage.value = null
  codeNotice.value = ''
  try {
    const result = await auth.login({ email: email.value, password: password.value })
    if (result.status === 'verification_required') {
      challengeId.value = result.challengeId
      codeEmail.value = result.email
      codeNotice.value = 'A new 6-digit code has been sent to your email.'
      return
    }
    await finishAuthenticated(result)
  } catch (cause) {
    errorMessage.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'We could not resend the verification code. Try again shortly.'
  } finally {
    resending.value = false
  }
}

function backToCredentials(): void {
  step.value = 'credentials'
  code.value = ''
  codeNotice.value = ''
  errorMessage.value = null
  fieldErrors.value = {}
}
</script>

<template>
  <UCard>
    <template v-if="step === 'credentials'">
      <h2 class="text-base font-semibold">Staff sign in</h2>
      <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Church office and ministry staff only. Members sign in on the
        <NuxtLink to="/login" class="text-primary">member page</NuxtLink>.
      </p>

      <UAlert
        v-if="justReset"
        class="mt-4"
        color="success"
        variant="subtle"
        icon="i-lucide-circle-check"
        title="Your password is set"
        description="Sign in with your new password."
      />

      <form class="mt-6 space-y-4" @submit.prevent="submitCredentials">
        <UFormField
          label="Email address"
          name="email"
          required
          :error="fieldErrors.email"
        >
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

        <UFormField
          label="Password"
          name="password"
          required
          :error="fieldErrors.password"
        >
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

      <div class="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <NuxtLink to="/staff/forgot" class="text-primary">Forgot password?</NuxtLink>
        <NuxtLink to="/" class="text-primary">Back to the church site</NuxtLink>
      </div>
    </template>

    <template v-else>
      <h2 class="text-base font-semibold">Verify your email to sign in</h2>
      <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
        We sent a 6-digit verification code to
        <strong class="text-gray-900 dark:text-white">{{ codeEmail }}</strong
        >. It expires in 15 minutes.
      </p>

      <UAlert
        v-if="codeNotice"
        class="mt-4"
        color="success"
        variant="subtle"
        icon="i-lucide-mail-check"
        :description="codeNotice"
      />

      <form class="mt-6 space-y-4" @submit.prevent="submitCode">
        <UFormField label="Verification code" name="code" required>
          <UInput
            v-model="code"
            name="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            required
            class="w-full text-center font-mono text-lg tracking-[0.4em]"
            placeholder="000000"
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
          label="Verify email and sign in"
          trailing-icon="i-lucide-mail-check"
        />
      </form>

      <div class="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <UButton
          type="button"
          color="neutral"
          variant="ghost"
          size="sm"
          label="Use a different email"
          @click="backToCredentials"
        />
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          size="sm"
          :loading="resending"
          :disabled="submitting"
          label="Resend code"
          @click="resendCode"
        />
      </div>
    </template>
  </UCard>
</template>
