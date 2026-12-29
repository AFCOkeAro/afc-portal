<script setup lang="ts">
/**
 * Admin impersonation picker (AFC-684).
 *
 * Admin-only: super/area admins preview anyone, any branch, any zone;
 * zone admins preview branches (and branch users) under their own zones.
 * The form uses the searchable EntitySelect for every target kind — branches,
 * zones and users (the admin users directory is server-searched) — plus a
 * required reason field. Starting writes the audit row; the banner
 * (layouts/default) marks the preview and exits it.
 */
import type { EntityOption } from '~/components/EntitySelect.vue'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const auth = useAuth()
const permissions = usePermissions()

interface BranchRow {
  id: string
  name: string
}
interface ZoneRow {
  id: string
  name: string
}
interface AdminUserOption {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  staff_role: string | null
}

const kind = ref<'user' | 'branch' | 'zone'>('branch')
const targetId = ref('')
const reason = ref('')
const starting = ref(false)
const fieldError = ref('')

function unwrapList<T>(res: T[] | { data?: T[] } | null | undefined): T[] {
  if (Array.isArray(res)) return res
  return Array.isArray(res?.data) ? res.data : []
}

const { data: branches } = await useAsyncData('afc:impersonate-branches', async () => {
  try {
    const res = await api.get<BranchRow[] | { data: BranchRow[] }>(
      '/api/branches?limit=200',
    )
    return unwrapList<BranchRow>(res)
  } catch {
    return [] as BranchRow[]
  }
})

const { data: zones } = await useAsyncData('afc:impersonate-zones', async () => {
  try {
    const res = await api.get<ZoneRow[] | { data: ZoneRow[] }>('/api/zones?limit=200')
    return unwrapList<ZoneRow>(res)
  } catch {
    return [] as ZoneRow[]
  }
})

const users = ref<AdminUserOption[]>([])
const usersLoading = ref(false)
let userSearchTimer: ReturnType<typeof setTimeout> | undefined

async function loadUsers(term = ''): Promise<void> {
  usersLoading.value = true
  try {
    const res = await api.get<{ data: AdminUserOption[] }>('/api/admin/users', {
      query: term.trim() === '' ? {} : { search: term.trim() },
    })
    users.value = res.data ?? []
  } catch {
    users.value = []
  } finally {
    usersLoading.value = false
  }
}

function onUserSearch(term: string): void {
  if (kind.value !== 'user') return
  clearTimeout(userSearchTimer)
  userSearchTimer = setTimeout(() => {
    void loadUsers(term)
  }, 250)
}

function userOptionLabel(user: AdminUserOption): string {
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
  const role =
    user.staff_role && user.staff_role !== 'none' ? ` (${user.staff_role})` : ''
  return `${name || user.email} — ${user.email}${role}`
}

const branchOptions = computed<EntityOption[]>(() =>
  (branches.value ?? []).map((b) => ({ label: b.name, value: b.id })),
)
const zoneOptions = computed<EntityOption[]>(() =>
  (zones.value ?? []).map((z) => ({ label: z.name, value: z.id })),
)
const userOptions = computed<EntityOption[]>(() =>
  users.value.map((user: AdminUserOption) => ({
    label: userOptionLabel(user),
    value: user.id,
  })),
)

const targetOptions = computed<EntityOption[]>(() => {
  if (kind.value === 'branch') return branchOptions.value
  if (kind.value === 'zone') return zoneOptions.value
  return userOptions.value
})

watch(kind, () => {
  targetId.value = ''
  if (kind.value === 'user' && users.value.length === 0) void loadUsers('')
})

onBeforeUnmount(() => clearTimeout(userSearchTimer))

async function start(): Promise<void> {
  fieldError.value = ''
  if (!targetId.value) {
    fieldError.value = 'Choose a target to preview.'
    return
  }
  if (reason.value.trim().length < 8) {
    fieldError.value = 'Say why in at least 8 characters — the audit log keeps it.'
    return
  }
  starting.value = true
  try {
    const body: Record<string, string> =
      kind.value === 'user'
        ? { targetUserId: targetId.value, reason: reason.value.trim() }
        : kind.value === 'zone'
          ? { zoneId: targetId.value, reason: reason.value.trim() }
          : { branchId: targetId.value, reason: reason.value.trim() }
    await api.post('/api/admin/impersonate', body)
    auth.invalidate()
    permissions.reset()
    if (import.meta.client) {
      window.location.assign('/dashboard')
      return
    }
    await navigateTo('/dashboard', { replace: true })
  } catch (cause) {
    fieldError.value =
      cause instanceof Error ? cause.message : 'The preview could not start.'
  } finally {
    starting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-6">
    <SectionHubTabs group="admin" active="/admin/impersonate" />
    <div>
      <h1 class="text-xl font-semibold">Preview a scope</h1>
      <p class="mt-1 text-sm text-gray-500">
        Start a 30-minute audited preview. Zone admins see only their own zones' branches;
        anything outside your scope is refused.
      </p>
    </div>

    <UCard>
      <div class="space-y-4">
        <div>
          <label class="mb-1 block text-sm font-medium">Preview kind</label>
          <USelect
            v-model="kind"
            :items="[
              { label: 'Branch (see through a branch lens)', value: 'branch' },
              { label: 'Zone (see through a zone lens)', value: 'zone' },
              { label: 'Person (preview as that user)', value: 'user' },
            ]"
            class="w-full"
          />
        </div>

        <div>
          <label class="mb-1 block text-sm font-medium">Target</label>
          <EntitySelect
            v-model="targetId"
            :items="targetOptions"
            :server-search="kind === 'user'"
            :loading="kind === 'user' && usersLoading"
            :placeholder="kind === 'user' ? 'Search by name or email…' : 'Select target…'"
            class="w-full"
            @update:search-term="onUserSearch"
          />
          <p v-if="kind === 'user'" class="mt-1 text-xs text-gray-500">
            Search the admin user directory by name or email. Only users inside your scope
            appear, and out-of-scope targets are refused by the server.
          </p>
        </div>

        <div>
          <label class="mb-1 block text-sm font-medium" for="impersonate-reason"
            >Reason (kept in the audit log)</label
          >
          <UTextarea
            id="impersonate-reason"
            v-model="reason"
            :rows="3"
            placeholder="e.g. Reproduce the branch dashboard figures the pastor reported"
            class="w-full"
          />
        </div>

        <p v-if="fieldError" role="alert" class="text-sm text-red-600">
          {{ fieldError }}
        </p>

        <div class="flex justify-end gap-2">
          <UButton variant="ghost" to="/dashboard">Cancel</UButton>
          <UButton :loading="starting" @click="start">Start preview</UButton>
        </div>
      </div>
    </UCard>
  </div>
</template>
