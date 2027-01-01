<script setup lang="ts">
/**
 * Admin dashboard (hub tab 1): branches, tags, worker claims, imports.
 */
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const canWorkerClaims = computed(() => permissions.can(COLLECTIONS.workerClaims, 'read'))
const canUsers = computed(() => permissions.can(COLLECTIONS.users, 'read'))
const canImport = computed(() => permissions.can(COLLECTIONS.people, 'create'))

interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: { total?: number }
}
async function countOf(url: string): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, { query: { page: 1, limit: 1 } })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

const { data: counts } = await useAsyncData('admin-dashboard-counts', async () => ({
  branches: await countOf('/api/branches'),
  claims: await countOf('/api/workers/claims'),
  users: await countOf('/api/admin/users'),
}))

const composition = computed(() => [
  { label: 'Branches', value: counts.value?.branches ?? 0, accent: 'teal' as const },
  { label: 'Worker claims', value: counts.value?.claims ?? 0, accent: 'amber' as const },
  { label: 'Portal users', value: counts.value?.users ?? 0, accent: 'blue' as const },
])

async function recent(url: string) {
  try {
    return await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 5, sort: '-created_at' },
    })
  } catch {
    return { data: [] as Record<string, unknown>[] }
  }
}
const { data: recentClaims } = await useAsyncData('admin-dashboard-claims', () =>
  recent('/api/workers/claims'),
)
</script>

<template>
  <div>
    <PageHeader
      title="Admin dashboard"
      description="Branches, vocabularies, claims and imports — the lists stay one tab away."
    />
    <SectionHubTabs group="admin" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
        label="Branches"
        :value="counts?.branches ?? '—'"
        accent="blue"
        to="/branches"
      />
      <ScoreCard
        v-if="canWorkerClaims"
        label="Worker claims"
        :value="counts?.claims ?? '—'"
        accent="green"
        to="/workers/claims"
      />
      <ScoreCard
        v-if="canUsers"
        label="Portal users"
        :value="counts?.users ?? '—'"
        accent="amber"
        to="/admin/roles"
      />
      <UCard v-if="canImport">
        <p class="text-2xl font-bold tabular-nums">→</p>
        <p class="text-xs text-gray-500">Bulk data entry</p>
        <UButton
          to="/imports"
          size="xs"
          variant="ghost"
          label="Open data import"
          class="mt-2"
        />
      </UCard>
    </div>

    <UCard class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">Admin composition</h2>
      </template>
      <DonutChart :segments="composition" />
    </UCard>

    <UCard v-if="canWorkerClaims" class="mt-4">
      <template #header
        ><h2 class="text-sm font-semibold">Recent worker claims</h2></template
      >
      <ul
        v-if="(recentClaims?.data ?? []).length > 0"
        class="divide-y divide-gray-100 dark:divide-gray-800"
      >
        <li
          v-for="row in recentClaims?.data ?? []"
          :key="String(row.id)"
          class="py-2 text-sm"
        >
          <span class="font-medium">{{
            String(row.worker_name ?? row.name ?? row.id)
          }}</span>
          <span class="ml-2 text-xs text-gray-500"
            >{{ String(row.status ?? '') }} ·
            {{ String(row.role ?? row.claim_type ?? '') }}</span
          >
        </li>
      </ul>
      <p v-else class="py-2 text-sm text-gray-500">No worker claims yet.</p>
      <UButton
        to="/workers/claims"
        size="xs"
        variant="ghost"
        label="See all claims"
        class="mt-2"
      />
    </UCard>
  </div>
</template>
