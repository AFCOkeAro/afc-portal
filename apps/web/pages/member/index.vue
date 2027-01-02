<script setup lang="ts">
import type { MemberProfileResponse } from '~/types/member-profile'
import type { DepartmentRow } from '~/types/portal'

definePageMeta({ layout: 'member' })

const api = useApi()
const auth = useAuth()
const permissions = usePermissions()
const memberModuleRows = ref<
  Array<{ id: string; name: string; kind: 'group' | 'department'; modules: string[] }>
>([])
interface MemberModuleLink {
  key: string
  label: string
  description: string
  icon: string
  group: string
  to: string
}
const memberPortalLinks = ref<MemberModuleLink[]>([])
const memberRoles = ref<string[]>([])
const moduleLoadFailed = ref(false)
const isPositionalMember = computed(() => permissions.positionalAccess.value)
const MODULE_META: Record<string, { label: string; icon: string }> = {
  overview: { label: 'Overview', icon: 'i-lucide-layout-dashboard' },
  members: { label: 'Members', icon: 'i-lucide-users' },
  celebrations: { label: 'Celebrations', icon: 'i-lucide-party-popper' },
  announcements: { label: 'Announcements', icon: 'i-lucide-megaphone' },
  purse: { label: 'Purse', icon: 'i-lucide-wallet' },
  guides: { label: 'Guides', icon: 'i-lucide-book-open' },
}
const data = ref<MemberProfileResponse | null>(null)
const pending = ref(true)
const error = ref<Error | null>(null)
const registering = ref<string | null>(null)
const actionError = ref('')

const organiserEvents = ref(0)

async function loadOrganiserFlag(): Promise<void> {
  try {
    const res = await api.get<{
      data: { is_organiser: boolean; events: unknown[] }
    }>('/api/organiser/me')
    organiserEvents.value = res.data?.events?.length ?? 0
  } catch {
    organiserEvents.value = 0
  }
}

async function loadPortalModules(): Promise<void> {
  moduleLoadFailed.value = false
  try {
    const capabilities = await permissions.load()
    try {
      const modules = await api.get<{
        data: { links: MemberModuleLink[]; roles: string[] }
      }>('/api/member/modules')
      memberPortalLinks.value = modules.data?.links ?? []
      memberRoles.value = modules.data?.roles ?? []
    } catch {
      memberPortalLinks.value = []
      memberRoles.value = []
    }
    if (!capabilities.positionalAccess) {
      memberModuleRows.value = []
      return
    }
    const res = await api.get<{ data: DepartmentRow[] }>('/api/departments', {
      query: { limit: 100, status: 'active' },
    })
    const moduleMap = permissions.departmentModules.value
    memberModuleRows.value = (res.data ?? [])
      .map((row) => ({
        id: String(row.id),
        name: row.name,
        kind:
          row.department_type === 'group' ? ('group' as const) : ('department' as const),
        modules: moduleMap[String(row.id)] ?? [],
      }))
      .filter((row) => row.modules.length > 0)
  } catch {
    moduleLoadFailed.value = true
    memberModuleRows.value = []
  }
}

async function load(): Promise<void> {
  pending.value = true
  error.value = null
  try {
    void loadOrganiserFlag()
    void loadPortalModules()
    const headers: Record<string, string> = {}
    if (import.meta.server) {
      const cookie = useRequestHeaders(['cookie']).cookie
      if (cookie) headers.cookie = cookie
    }
    const response = await fetch(new URL('/api/member/me', useRequestURL()), {
      headers,
    })
    if (!response.ok) {
      // AFC-1453: a 401 here means the session died between the guard's
      // check and this read (expired OTP session, lapsed time-box, revoked
      // session). A dead error card stranded the member until a manual
      // relogin — invalidate and send them to sign-in instead, which is the
      // recovery the card was asking for anyway.
      if (response.status === 401) {
        auth.invalidate()
        await navigateTo('/login', { replace: true })
        return
      }
      throw new Error('We could not load your member record.')
    }
    data.value = (await response.json()) as MemberProfileResponse
    // Owner rule: a member missing a required profile field, or due the
    // annual check, finishes it before using the rest of the member portal.
    if (data.value.profile_status?.needs_update) {
      await navigateTo('/member/profile', { replace: true })
      return
    }
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause : new Error('We could not load your member record.')
  } finally {
    pending.value = false
  }
}

await load()

async function registerEvent(eventId: string): Promise<void> {
  actionError.value = ''
  registering.value = eventId
  try {
    await api.post(`/api/member/events/${eventId}/register`)
    await load()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ??
      'The event registration could not be completed.'
  } finally {
    registering.value = null
  }
}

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

function labelValue(value: string | null | undefined): string {
  return value ? value.replace(/_/g, ' ') : '—'
}
function youthName(milestone: { milestone_type: string | null }): string {
  return labelValue(milestone.milestone_type)
}
</script>

<template>
  <div class="space-y-4">
    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      class="py-12 text-center text-sm text-gray-500"
    >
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
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              v-if="organiserEvents > 0"
              size="sm"
              label="Event organiser workspace"
              icon="i-lucide-calendar-cog"
              to="/organiser"
            />
            <UButton
              size="sm"
              variant="outline"
              label="Update my details"
              icon="i-lucide-user-pen"
              to="/member/profile"
            />
            <UBadge color="primary" variant="subtle">
              {{ statusLabel(data.profile.membership_status) }}
            </UBadge>
          </div>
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

      <UCard v-if="memberPortalLinks.length > 0">
        <template #header>
          <div>
            <h2 class="text-base font-semibold">Your role modules</h2>
            <p class="mt-1 text-sm text-gray-500">
              Open the portal modules assigned to your leadership or ministry role.
            </p>
            <div v-if="memberRoles.length > 0" class="mt-2 flex flex-wrap gap-1.5">
              <UBadge
                v-for="role in memberRoles"
                :key="role"
                color="primary"
                variant="subtle"
              >
                {{ role }}
              </UBadge>
            </div>
          </div>
        </template>
        <div class="grid gap-3 sm:grid-cols-2">
          <div
            v-for="link in memberPortalLinks"
            :key="`${link.group}:${link.key}`"
            class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-semibold">{{ link.label }}</p>
                <p class="text-xs capitalize text-gray-500">{{ link.group }}</p>
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                :to="link.to"
                label="Open"
              />
            </div>
            <p class="mt-1 text-xs text-gray-500">{{ link.description }}</p>
          </div>
        </div>
      </UCard>

      <UCard v-if="memberModuleRows.length > 0">
        <template #header>
          <div>
            <h2 class="text-base font-semibold">Your portal modules</h2>
            <p class="mt-1 text-sm text-gray-500">
              Open the department and group workspaces assigned to you.
            </p>
          </div>
        </template>
        <div class="grid gap-3 sm:grid-cols-2">
          <div
            v-for="entry in memberModuleRows"
            :key="entry.id"
            class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="font-semibold">{{ entry.name }}</p>
                <p class="text-xs capitalize text-gray-500">
                  {{ entry.kind === 'group' ? 'Group' : 'Department' }}
                </p>
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                :to="`/departments/${entry.id}`"
                label="Open"
              />
            </div>
            <div class="mt-2 flex flex-wrap gap-1.5">
              <UButton
                v-for="moduleKey in entry.modules"
                :key="moduleKey"
                size="xs"
                color="neutral"
                variant="soft"
                :icon="MODULE_META[moduleKey]?.icon ?? 'i-lucide-square'"
                :label="MODULE_META[moduleKey]?.label ?? moduleKey"
                :to="`/departments/${entry.id}?tab=${moduleKey}`"
              />
            </div>
          </div>
        </div>
      </UCard>

      <UCard
        v-if="
          isPositionalMember &&
          memberPortalLinks.length === 0 &&
          memberModuleRows.length === 0
        "
      >
        <h2 class="text-base font-semibold">Your portal modules are not enabled yet</h2>
        <p class="mt-2 text-sm text-gray-500">
          Your Leader or Assistant role is active, but no department/group modules have
          been enabled for it. Ask an administrator to set the Department roles or Group
          roles under Admin → Role modules.
        </p>
        <div v-if="memberRoles.length > 0" class="mt-3 flex flex-wrap gap-1.5">
          <UBadge
            v-for="role in memberRoles"
            :key="role"
            color="primary"
            variant="subtle"
          >
            {{ role }}
          </UBadge>
        </div>
        <UAlert
          v-if="moduleLoadFailed"
          class="mt-3"
          color="warning"
          variant="subtle"
          title="Some module details could not be loaded"
          description="Check your connection and try again, or contact an administrator."
        />
      </UCard>

      <UCard v-if="data.youth_profile">
        <template #header>
          <div>
            <h2 class="text-base font-semibold">Youth details</h2>
            <p class="mt-1 text-sm text-gray-500">
              Your youth profile, milestones and previous branches.
            </p>
          </div>
        </template>
        <dl class="grid gap-4 sm:grid-cols-3 text-sm">
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Education
            </dt>
            <dd class="mt-1">{{ labelValue(data.youth_profile.education_level) }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Institution
            </dt>
            <dd class="mt-1">{{ data.youth_profile.institution || '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Course
            </dt>
            <dd class="mt-1">{{ data.youth_profile.course || '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Study level
            </dt>
            <dd class="mt-1">{{ labelValue(data.youth_profile.study_level) }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Secondary class
            </dt>
            <dd class="mt-1">{{ data.youth_profile.secondary_class || '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Secondary department
            </dt>
            <dd class="mt-1">{{ data.youth_profile.secondary_department || '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Candidate status
            </dt>
            <dd class="mt-1">{{ labelValue(data.youth_profile.candidate_status) }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Employment
            </dt>
            <dd class="mt-1">{{ labelValue(data.youth_profile.employment_status) }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Profession
            </dt>
            <dd class="mt-1">{{ data.youth_profile.professional_status || '—' }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Entrepreneur
            </dt>
            <dd class="mt-1">{{ data.youth_profile.is_entrepreneur ? 'Yes' : 'No' }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Youth leadership
            </dt>
            <dd class="mt-1">
              {{ labelValue(data.youth_profile.youth_leadership_role) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
              Youth status
            </dt>
            <dd class="mt-1">{{ labelValue(data.youth_profile.status) }}</dd>
          </div>
        </dl>
        <div v-if="data.youth_profile.milestones.length > 0" class="mt-6">
          <h3 class="text-sm font-semibold">Milestones</h3>
          <ul class="mt-2 space-y-2 text-sm">
            <li v-for="milestone in data.youth_profile.milestones" :key="milestone.id">
              <span class="font-medium">{{ youthName(milestone) }}</span>
              <span class="text-gray-500">
                ·
                {{
                  milestone.milestone_date
                    ? formatDate(milestone.milestone_date)
                    : milestone.milestone_year || '—'
                }}
              </span>
              <p v-if="milestone.notes" class="text-xs text-gray-500">
                {{ milestone.notes }}
              </p>
            </li>
          </ul>
        </div>
        <div v-if="data.youth_profile.previous_branches.length > 0" class="mt-6">
          <h3 class="text-sm font-semibold">Previous branches</h3>
          <ul class="mt-2 space-y-2 text-sm">
            <li v-for="item in data.youth_profile.previous_branches" :key="item.id">
              <span class="font-medium">{{ item.branch_name || 'Unknown branch' }}</span>
              <span v-if="item.role" class="text-gray-500"> · {{ item.role }}</span>
              <span class="text-gray-500">
                · {{ item.from_year ?? '—' }}–{{ item.to_year ?? '—' }}
              </span>
            </li>
          </ul>
        </div>
      </UCard>

      <UCard v-if="data.open_events.length > 0">
        <div>
          <h2 class="text-base font-semibold">Open events</h2>
          <p class="mt-1 text-sm text-gray-500">
            Your membership details are already saved. Register for an open event in one
            click.
          </p>
        </div>
        <UAlert
          v-if="actionError"
          class="mt-4"
          color="error"
          variant="subtle"
          :description="actionError"
        />
        <div class="mt-4 space-y-3">
          <div
            v-for="openEvent in data.open_events"
            :key="openEvent.id"
            class="flex flex-col gap-3 rounded-lg border border-gray-200 p-4 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p class="font-semibold">{{ openEvent.title }}</p>
              <p class="text-sm text-gray-500">
                {{ formatDate(openEvent.start_at) }}
                <span v-if="openEvent.location"> · {{ openEvent.location }}</span>
              </p>
            </div>
            <UButton
              label="Register now"
              icon="i-lucide-ticket"
              :loading="registering === openEvent.id"
              @click="registerEvent(openEvent.id)"
            />
          </div>
        </div>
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
