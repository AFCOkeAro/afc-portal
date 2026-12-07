<script setup lang="ts">
/**
 * Admin dashboard (hub tab 1): branches, tags, worker claims, imports.
 */
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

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
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.branches ?? '—' }}</p>
        <p class="text-xs text-gray-500">Branches</p>
        <UButton
          to="/branches"
          size="xs"
          variant="ghost"
          label="Open branches"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.claims ?? '—' }}</p>
        <p class="text-xs text-gray-500">Worker claims</p>
        <UButton
          to="/workers/claims"
          size="xs"
          variant="ghost"
          label="Open claims"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.users ?? '—' }}</p>
        <p class="text-xs text-gray-500">Portal users</p>
        <UButton
          to="/admin/roles"
          size="xs"
          variant="ghost"
          label="Open roles"
          class="mt-2"
        />
      </UCard>
      <UCard>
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
