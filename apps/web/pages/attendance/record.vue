<script setup lang="ts">
/**
 * Public branch attendance kiosk (AFC-1403 board batch).
 *
 * No login. The pastor opens the link from WhatsApp with a secret code; the
 * code resolves to one branch, one service date and one service type. The page
 * never lists branches or people, and the code is the only key.
 */
import type { ApiRequestError } from '~/composables/useApi'

definePageMeta({ layout: 'kiosk' })

interface KioskContext {
  branch: { id: string; name: string; code: string }
  service_date: string
  service_type: 'sunday' | 'special'
  submitted: boolean
  total_attendance: number | null
  expires_at: string
}

const route = useRoute()
const api = useApi()

const code = ref(
  String(route.query.code ?? '')
    .trim()
    .toUpperCase(),
)
const context = ref<KioskContext | null>(null)
const loading = ref(false)
const submitting = ref(false)
const errorMessage = ref('')
const done = ref(false)
const savedTotal = ref(0)

const form = reactive({
  men: 0,
  women: 0,
  children: 0,
  teens: 0,
  youth: 0,
  newcomers_male: 0,
  newcomers_female: 0,
})

const total = computed(
  () =>
    Number(form.men || 0) +
    Number(form.women || 0) +
    Number(form.children || 0) +
    Number(form.teens || 0) +
    Number(form.youth || 0),
)

const dateLabel = computed(() => {
  if (!context.value) return ''
  const date = new Date(`${context.value.service_date}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return context.value.service_date
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
})

async function loadContext(): Promise<void> {
  if (!code.value) return
  loading.value = true
  errorMessage.value = ''
  try {
    const response = await api.get<{ data: KioskContext }>(
      '/api/public/branch-attendance',
      { query: { code: code.value } },
    )
    context.value = response.data
  } catch (cause) {
    const error = cause as ApiRequestError
    context.value = null
    errorMessage.value =
      error.status === 404
        ? 'That code is not valid or has expired. Ask the church office for a new link.'
        : error.message || 'Could not open this attendance form.'
  } finally {
    loading.value = false
  }
}

async function submit(): Promise<void> {
  if (!context.value || submitting.value) return
  submitting.value = true
  errorMessage.value = ''
  try {
    const response = await api.post<{ data: { total_attendance: number } }>(
      '/api/public/branch-attendance',
      { code: code.value, ...form },
    )
    savedTotal.value = response.data.total_attendance
    done.value = true
  } catch (cause) {
    const error = cause as ApiRequestError
    errorMessage.value = error.message || 'Could not save the attendance. Try again.'
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  if (code.value) void loadContext()
})

function restart(): void {
  done.value = false
  savedTotal.value = 0
  Object.assign(form, {
    men: 0,
    women: 0,
    children: 0,
    teens: 0,
    youth: 0,
    newcomers_male: 0,
    newcomers_female: 0,
  })
}
</script>

<template>
  <div class="mx-auto min-h-screen w-full max-w-2xl px-4 py-8">
    <header class="mb-6 text-center">
      <p class="text-xs font-semibold uppercase tracking-[0.2em] text-primary-700">
        Apostolic Faith Church
      </p>
      <h1 class="mt-2 text-2xl font-bold">Branch attendance</h1>
      <p class="mt-1 text-sm text-gray-500">
        Record the Sunday or special service figures. No sign-in needed.
      </p>
    </header>

    <UCard v-if="!code">
      <div class="space-y-4">
        <UFormField label="Secret code" hint="The code in the WhatsApp message">
          <UInput
            v-model="code"
            class="w-full text-center font-mono text-lg tracking-[0.3em] uppercase"
            autocomplete="off"
            placeholder="ABCDEFGHJK"
          />
        </UFormField>
        <UButton block size="lg" label="Open attendance form" @click="loadContext()" />
      </div>
    </UCard>

    <div v-else-if="loading" class="flex justify-center py-16">
      <UIcon name="i-lucide-loader-circle" class="size-7 animate-spin text-gray-400" />
    </div>

    <UAlert
      v-else-if="errorMessage && !context"
      color="error"
      variant="subtle"
      :description="errorMessage"
    />

    <template v-else-if="context && !done">
      <UCard>
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-lg font-semibold">{{ context.branch.name }}</h2>
              <p class="mt-1 text-sm text-gray-500">
                {{ dateLabel }} ·
                {{
                  context.service_type === 'sunday' ? 'Sunday service' : 'Special service'
                }}
              </p>
            </div>
            <UBadge v-if="context.submitted" color="success" variant="subtle">
              Already recorded
            </UBadge>
          </div>
        </template>

        <UAlert
          v-if="context.submitted"
          class="mb-4"
          color="info"
          variant="subtle"
          description="Attendance was already recorded for this service. Submitting again corrects it."
        />
        <UAlert
          v-if="errorMessage"
          class="mb-4"
          color="error"
          variant="subtle"
          :description="errorMessage"
        />

        <form class="space-y-5" @submit.prevent="submit">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Men">
              <UInput
                v-model.number="form.men"
                type="number"
                min="0"
                size="lg"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Women">
              <UInput
                v-model.number="form.women"
                type="number"
                min="0"
                size="lg"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Children">
              <UInput
                v-model.number="form.children"
                type="number"
                min="0"
                size="lg"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Teens">
              <UInput
                v-model.number="form.teens"
                type="number"
                min="0"
                size="lg"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Youth">
              <UInput
                v-model.number="form.youth"
                type="number"
                min="0"
                size="lg"
                class="w-full"
              />
            </UFormField>
          </div>

          <div class="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
            <h3 class="text-sm font-semibold">First-timers in this service</h3>
            <p class="mt-1 text-xs text-gray-500">
              Counted inside the figures above, not added on top.
            </p>
            <div class="mt-3 grid gap-4 sm:grid-cols-2">
              <UFormField label="Newcomers — male">
                <UInput
                  v-model.number="form.newcomers_male"
                  type="number"
                  min="0"
                  size="lg"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Newcomers — female">
                <UInput
                  v-model.number="form.newcomers_female"
                  type="number"
                  min="0"
                  size="lg"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>

          <div
            class="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3 dark:bg-gray-900"
          >
            <span class="text-sm font-medium text-gray-600 dark:text-gray-300">
              Total attendance
            </span>
            <span class="text-2xl font-bold tabular-nums">{{ total }}</span>
          </div>

          <UButton
            type="submit"
            block
            size="lg"
            label="Save attendance"
            :loading="submitting"
          />
        </form>
      </UCard>
    </template>

    <UCard v-else-if="done" class="text-center">
      <UIcon name="i-lucide-circle-check" class="mx-auto size-12 text-green-600" />
      <h2 class="mt-3 text-xl font-semibold">Attendance saved</h2>
      <p class="mt-1 text-sm text-gray-500">
        {{ context?.branch.name }} · {{ dateLabel }}
      </p>
      <p class="mt-4 text-3xl font-bold tabular-nums">{{ savedTotal }}</p>
      <p class="text-xs uppercase tracking-wide text-gray-500">Total attendance</p>
      <div class="mt-6 flex justify-center gap-2">
        <UButton
          color="neutral"
          variant="outline"
          label="Correct it"
          @click="restart()"
        />
        <UButton to="/" variant="ghost" label="Done" />
      </div>
    </UCard>
  </div>
</template>
