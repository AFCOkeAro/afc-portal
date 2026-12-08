<script setup lang="ts">
/**
 * Private speaker registration (board direction 2026-12-02).
 *
 * Speakers are not members: this page asks only for the facts the programme
 * team needs (name, sex, phone, email) and never sends anyone through the
 * membership form. The link carries a signed token minted for the event; a
 * bare slug cannot submit.
 */
definePageMeta({ layout: 'public' })

interface SpeakerContext {
  event: {
    id: string
    slug: string | null
    title: string
    start_at: string | null
    end_at: string | null
    location: string
    address: string
  }
  open: boolean
}

const route = useRoute()
const slug = String(route.params.slug ?? '')
const token = typeof route.query.t === 'string' ? route.query.t : ''

const context = ref<SpeakerContext | null>(null)
const loading = ref(true)
const loadError = ref('')
const form = reactive({
  name: '',
  sex: '',
  phone: '',
  email: '',
  consent_whatsapp: false,
})
const saving = ref(false)
const submitError = ref('')
const done = ref(false)
const ticketCode = ref('')
const whatsappOutcome = ref<string | null>(null)

// AFC-1429 F4: the server requires `turnstile_token` whenever the deploy
// sets the secret (same fail-closed contract as register/membership), so the
// form renders the widget and mints a fresh token per submit attempt.
const turnstileEl = ref<HTMLElement | null>(null)
const turnstile = useTurnstile(turnstileEl)

const dateLabel = computed(() => {
  const value = context.value?.event.start_at
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-NG', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
})

async function loadContext(): Promise<void> {
  if (!token) {
    loadError.value = 'This speaker link is missing its private token.'
    loading.value = false
    return
  }
  try {
    const response = await fetch(
      `/api/public/speaker-registration?event=${encodeURIComponent(slug)}&t=${encodeURIComponent(token)}`,
      { headers: { Accept: 'application/json' } },
    )
    const body = (await response.json().catch(() => ({}))) as {
      data?: SpeakerContext
      message?: string
    }
    if (!response.ok || !body.data) {
      throw new Error(body.message || 'This speaker link is not valid.')
    }
    context.value = body.data
  } catch (cause) {
    loadError.value =
      cause instanceof Error ? cause.message : 'This speaker link is not valid.'
  } finally {
    loading.value = false
  }
}

async function submit(): Promise<void> {
  submitError.value = ''
  if (form.name.trim().length < 2) {
    submitError.value = 'Enter your full name.'
    return
  }
  if (form.sex !== 'male' && form.sex !== 'female') {
    submitError.value = 'Select male or female.'
    return
  }
  if (form.phone.trim() === '' || form.email.trim() === '') {
    submitError.value = 'Enter your phone number and email address.'
    return
  }
  saving.value = true
  try {
    const turnstileToken = await turnstile.execute()
    if (turnstile.enabled && !turnstileToken) {
      submitError.value = turnstile.failed
        ? 'Human verification failed to load — refresh the page and try again.'
        : 'Complete the human verification and try again.'
      saving.value = false
      return
    }
    const response = await fetch('/api/public/speaker-registration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        event: slug,
        t: token,
        name: form.name.trim(),
        sex: form.sex,
        phone: form.phone.trim(),
        email: form.email.trim(),
        consent_whatsapp: form.consent_whatsapp,
        turnstile_token: turnstileToken,
      }),
    })
    const body = (await response.json().catch(() => ({}))) as {
      data?: {
        registered?: boolean
        ticket_code?: string | null
        whatsapp?: { outcome?: string; reason?: string | null } | null
      }
      message?: string
      data_code?: string
    }
    if (!response.ok || !body.data?.registered) {
      // A rejected or expired challenge must get a fresh one: reset the
      // widget so the next submit mints a new token (tokens are one-time).
      turnstile.reset()
      throw new Error(body.message || 'Could not register you as a speaker.')
    }
    ticketCode.value = body.data.ticket_code ?? ''
    whatsappOutcome.value =
      typeof body.data?.whatsapp === 'object' && body.data.whatsapp !== null
        ? String((body.data.whatsapp as { outcome?: unknown }).outcome ?? '')
        : null
    done.value = true
  } catch (cause) {
    submitError.value =
      cause instanceof Error ? cause.message : 'Could not register you as a speaker.'
  } finally {
    saving.value = false
  }
}

onMounted(loadContext)
</script>

<template>
  <main class="mx-auto w-full max-w-2xl px-4 py-10">
    <div v-if="loading" class="py-16 text-center text-sm text-gray-500">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin" />
      <p class="mt-2">Loading the speaker form…</p>
    </div>

    <UCard v-else-if="loadError">
      <EmptyState
        title="This link is not available"
        :description="loadError"
        icon="i-lucide-link-2-off"
      >
        <p class="mt-3 text-sm text-gray-500">
          Ask the programme team for a fresh speaker registration link.
        </p>
      </EmptyState>
    </UCard>

    <UCard v-else-if="done">
      <div class="py-6 text-center">
        <UIcon name="i-lucide-circle-check" class="size-12 text-green-600" />
        <h1 class="mt-3 text-xl font-semibold">You are registered as a speaker</h1>
        <p class="mt-2 text-sm text-gray-600">
          Thank you, {{ form.name.trim() }}. The programme team has your details and will
          confirm your slot.
        </p>
        <p v-if="ticketCode" class="mt-4 text-sm text-gray-600">
          Your ticket code:
          <strong class="font-mono">{{ ticketCode }}</strong>
        </p>
        <p v-if="whatsappOutcome === 'sent'" class="mt-2 text-sm text-gray-600">
          Your ticket is also on its way on WhatsApp.
        </p>
        <p class="mt-4 text-xs text-gray-500">
          {{ context?.event.title
          }}<template v-if="dateLabel"> · {{ dateLabel }}</template>
        </p>
      </div>
    </UCard>

    <template v-else-if="context">
      <header class="mb-6">
        <p class="text-xs font-semibold uppercase tracking-wide text-primary-700">
          Apostolic Faith Church · Speaker registration
        </p>
        <h1 class="mt-1 text-2xl font-semibold">{{ context.event.title }}</h1>
        <p v-if="dateLabel" class="mt-1 text-sm text-gray-600">
          {{ dateLabel }}
          <template v-if="context.event.location">
            · {{ context.event.location }}
          </template>
        </p>
        <p class="mt-2 text-sm text-gray-600">
          This is the speaker register, not the member register. You do not need a
          membership record. Enter your contact details so the programme team can confirm
          your slot.
        </p>
      </header>

      <UCard>
        <UAlert
          v-if="!context.open"
          class="mb-4"
          color="warning"
          variant="subtle"
          title="Registration is closed"
          description="Speaker registration for this programme has closed. Contact the programme team if you still need to be added."
        />
        <form class="grid gap-4 sm:grid-cols-2" @submit.prevent="submit">
          <UFormField label="Full name" required class="sm:col-span-2">
            <UInput
              v-model="form.name"
              placeholder="e.g. John Adeyemi"
              autocomplete="name"
              class="w-full"
              :disabled="!context.open"
            />
          </UFormField>
          <UFormField label="Sex" required>
            <USelect
              v-model="form.sex"
              :items="[
                { label: 'Male', value: 'male' },
                { label: 'Female', value: 'female' },
              ]"
              placeholder="Select…"
              class="w-full"
              :disabled="!context.open"
            />
          </UFormField>
          <UFormField label="Phone / WhatsApp" required>
            <UInput
              v-model="form.phone"
              type="tel"
              inputmode="tel"
              autocomplete="tel"
              placeholder="0803 123 4567"
              class="w-full"
              :disabled="!context.open"
            />
          </UFormField>
          <UFormField label="Email" required class="sm:col-span-2">
            <UInput
              v-model="form.email"
              type="email"
              autocomplete="email"
              placeholder="you@example.com"
              class="w-full"
              :disabled="!context.open"
            />
          </UFormField>
          <p class="text-xs text-gray-500 sm:col-span-2">
            We use these details only to contact you about this programme. No membership
            form is created.
          </p>
          <UFormField label="WhatsApp updates" class="sm:col-span-2">
            <UCheckbox
              v-model="form.consent_whatsapp"
              label="Send my ticket on WhatsApp"
              :disabled="!context.open"
            />
          </UFormField>
          <div v-if="turnstile.enabled" class="sm:col-span-2">
            <div ref="turnstileEl" />
            <p v-if="turnstile.failed" class="mt-2 text-xs text-red-600">
              Human verification failed to load. Refresh the page and try again.
            </p>
          </div>
          <div class="sm:col-span-2">
            <UButton
              type="submit"
              label="Register as a speaker"
              icon="i-lucide-mic"
              :loading="saving"
              :disabled="!context.open"
            />
            <p v-if="submitError" class="mt-2 text-sm text-red-600">{{ submitError }}</p>
          </div>
        </form>
      </UCard>
    </template>
  </main>
</template>
