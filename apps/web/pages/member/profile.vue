<script setup lang="ts">
import { isMemberOnlyStaffRoles, userStaffRoles } from '@afc/shared'
import type { MemberProfileResponse, MemberProfileStatus } from '~/types/member-profile'

definePageMeta({ layout: 'member' })

const auth = useAuth()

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

function afterSave(status: MemberProfileStatus): void {
  auth.setProfileStatus(status)
  const roles = userStaffRoles(auth.user.value ?? {}).map(String)
  const isMember = isMemberOnlyStaffRoles(roles) && Boolean(auth.user.value?.personId)
  void navigateTo(isMember ? '/member' : '/dashboard', { replace: true })
}

const blocking = computed(() => data.value?.profile_status.needs_update === true)
</script>

<template>
  <div class="space-y-4">
    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      class="py-12 text-center text-sm text-gray-500"
    >
      Loading your profile…
    </div>

    <UCard v-else-if="error">
      <h2 class="text-base font-semibold">We could not load your profile</h2>
      <p class="mt-2 text-sm text-gray-500">{{ error.message }}</p>
      <UButton class="mt-4" variant="outline" label="Try again" @click="load()" />
    </UCard>

    <UCard v-else-if="data">
      <template #header>
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 class="text-lg font-semibold">Your member details</h1>
            <p class="mt-1 text-sm text-gray-500">
              {{
                blocking
                  ? 'Please complete the required details before continuing.'
                  : 'Keep your record current. You can edit any field below.'
              }}
            </p>
          </div>
          <UButton
            v-if="!blocking"
            size="sm"
            variant="ghost"
            label="Back to my record"
            icon="i-lucide-arrow-left"
            to="/member"
          />
        </div>
      </template>

      <MemberProfileForm
        :profile="data.profile"
        :status="data.profile_status"
        :blocking="blocking"
        @saved="afterSave"
      />
    </UCard>
    <TelegramChatIdCard />
  </div>
</template>
