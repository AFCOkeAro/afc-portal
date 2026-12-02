<script setup lang="ts">
definePageMeta({ layout: 'member' })

interface MemberProfile {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  membership_status: string | null
  member_since: string | null
  branch_name: string | null
  branch_code: string | null
}

interface MemberRegistration {
  id: string
  ticket_code: string | null
  ticket_qr_data_url: string | null
  registration_status: string | null
  event_title: string | null
  event_start_at: string | null
  event_end_at: string | null
  event_location: string | null
}

interface MemberProfileResponse {
  profile: MemberProfile
  registrations: MemberRegistration[]
}

const data = ref<MemberProfileResponse | null>(null)
const pending = ref(true)
const error = ref<Error | null>(null)

async function load(): Promise<void> {
  pending.value = true
  error.value = null
  try {
    const headers: Record<string, string> = {}
    if (import.meta.server) {
      const cookie = useRequestHeaders(['cookie']).cookie
      if (cookie) headers.cookie = cookie
    }
    const response = await fetch(new URL('/api/member/me', useRequestURL()), {
      headers,
    })
    if (!response.ok) throw new Error('We could not load your member record.')
    data.value = (await response.json()) as MemberProfileResponse
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause : new Error('We could not load your member record.')
  } finally {
    pending.value = false
  }
}

await load()

const name = computed(() => {
  const p = data.value?.profile
  if (!p) return 'Member'
  return [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || 'Member'
})

function formatDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function statusLabel(value: string | null): string {
  return value ? value.replace(/_/g, ' ') : 'Pending'
}
</script>

<template>
  <div class="space-y-4">
    <div v-if="pending" class="py-12 text-center text-sm text-gray-500">
      Loading your member record…
    </div>

    <UCard v-else-if="error">
      <h2 class="text-base font-semibold">We could not load your record</h2>
      <p class="mt-2 text-sm text-gray-500">
        {{ error.message }}
      </p>
      <UButton class="mt-4" variant="outline" label="Try again" @click="load()" />
    </UCard>

    <template v-else-if="data">
      <UCard>
        <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Apostolic Faith Church member
            </p>
            <h1 class="mt-1 text-2xl font-semibold text-gray-900 dark:text-white">
              {{ name }}
            </h1>
            <p class="mt-1 text-sm text-gray-500">
              {{ data.profile.email || 'No email on record' }}
              <span v-if="data.profile.phone"> · {{ data.profile.phone }}</span>
            </p>
          </div>
          <UBadge color="primary" variant="subtle">
            {{ statusLabel(data.profile.membership_status) }}
          </UBadge>
        </div>

        <dl class="mt-6 grid gap-4 sm:grid-cols-3">
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Branch
            </dt>
            <dd class="mt-1 text-sm">
              {{ data.profile.branch_name || data.profile.branch_code || '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Member since
            </dt>
            <dd class="mt-1 text-sm">{{ formatDate(data.profile.member_since) }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Member ID
            </dt>
            <dd class="mt-1 truncate text-sm font-mono">{{ data.profile.id }}</dd>
          </div>
        </dl>
      </UCard>

      <UCard>
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-base font-semibold">Event registrations</h2>
            <p class="mt-1 text-sm text-gray-500">
              Keep your ticket code for check-in. The QR pass is in your ticket email.
            </p>
          </div>
        </div>

        <p v-if="data.registrations.length === 0" class="mt-6 text-sm text-gray-500">
          No event registration is linked to this member yet.
        </p>

        <div v-else class="mt-4 space-y-3">
          <div
            v-for="registration in data.registrations"
            :key="registration.id"
            class="rounded-lg border border-gray-200 p-4 dark:border-gray-800"
          >
            <div
              class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
            >
              <div>
                <p class="font-semibold">
                  {{ registration.event_title || 'Event registration' }}
                </p>
                <p class="mt-1 text-sm text-gray-500">
                  {{ formatDate(registration.event_start_at) }}
                  <span v-if="registration.event_end_at">
                    – {{ formatDate(registration.event_end_at) }}
                  </span>
                  <span v-if="registration.event_location">
                    · {{ registration.event_location }}
                  </span>
                </p>
              </div>
              <UBadge color="primary" variant="subtle">
                {{ statusLabel(registration.registration_status) }}
              </UBadge>
            </div>
            <div
              class="mt-4 flex flex-col gap-4 rounded-md bg-gray-50 p-3 dark:bg-gray-900 sm:flex-row sm:items-center"
            >
              <img
                v-if="registration.ticket_qr_data_url"
                :src="registration.ticket_qr_data_url"
                alt="Ticket QR code"
                width="132"
                height="132"
                class="rounded bg-white p-2"
              />
              <div>
                <p class="text-xs font-medium uppercase tracking-wide text-gray-500">
                  Ticket code
                </p>
                <p class="mt-1 font-mono text-lg font-semibold">
                  {{ registration.ticket_code || 'Pending' }}
                </p>
                <p class="mt-1 text-xs text-gray-500">
                  Show this QR at check-in. The same pass is in your ticket email.
                </p>
              </div>
            </div>
          </div>
        </div>
      </UCard>
    </template>
  </div>
</template>
