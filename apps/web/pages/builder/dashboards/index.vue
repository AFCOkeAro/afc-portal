<script setup lang="ts">
/**
 * Custom dashboards list (Dec 2026, v2): Metabase-style collection of
 * user-composed dashboards. Each dashboard is a document of widgets
 * (saved questions), sections and dashboard-level filters.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const router = useRouter()

interface DashboardConfig {
  description?: string
  filters?: unknown[]
  sections?: unknown[]
  tabs?: unknown[]
}
interface CustomDashboard {
  id: string
  name: string
  items: unknown[]
  config?: DashboardConfig | null
  updated_at: string
}

const { data, pending, error, refresh } = await useAsyncData(
  'custom-dashboards-list',
  () => api.get<{ data: CustomDashboard[] }>('/api/custom-dashboards'),
)
const rows = computed(() => data.value?.data ?? [])

const newName = ref('')
const newDescription = ref('')
const creating = ref(false)
const actionError = ref('')

async function create(): Promise<void> {
  if (newName.value.trim() === '') return
  creating.value = true
  actionError.value = ''
  try {
    const created = await api.post<{ data: { id: string } }>('/api/custom-dashboards', {
      name: newName.value.trim(),
      items: [],
      config: {
        description: newDescription.value.trim() || undefined,
        filters: [{ id: 'f-date', key: 'date', label: 'Date range' }],
        sections: [],
      },
    })
    await router.push(`/builder/dashboards/${created.data.id}`)
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not create the dashboard'
  } finally {
    creating.value = false
  }
}

async function remove(dashboard: CustomDashboard): Promise<void> {
  try {
    await api.remove(`/api/custom-dashboards/${dashboard.id}`)
    await refresh()
  } catch {
    actionError.value = 'Could not delete that dashboard.'
  }
}

function widgetCount(d: CustomDashboard): number {
  return Array.isArray(d.items) ? d.items.length : 0
}
function filterCount(d: CustomDashboard): number {
  return Array.isArray(d.config?.filters) ? d.config.filters.length : 0
}
function tabCount(d: CustomDashboard): number {
  return Array.isArray(d.config?.tabs) ? d.config.tabs.length : 0
}
</script>

<template>
  <div>
    <PageHeader
      title="Custom dashboards"
      description="Compose dashboards from your saved questions — filter by date, branch or zone and arrange widgets in sections."
    >
      <template #actions>
        <UButton
          to="/builder"
          color="neutral"
          variant="outline"
          icon="i-lucide-chart-column"
          label="Query builder"
        />
      </template>
    </PageHeader>

    <UCard class="mb-4">
      <template #header>
        <h2 class="text-sm font-semibold">New dashboard</h2>
      </template>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Name" class="min-w-56 flex-1">
          <UInput v-model="newName" placeholder="e.g. Zone pastor weekly" />
        </UFormField>
        <UFormField label="Description (optional)" class="min-w-56 flex-[2]">
          <UInput
            v-model="newDescription"
            placeholder="What this dashboard answers, shown under the title"
          />
        </UFormField>
        <UButton
          label="Create dashboard"
          icon="i-lucide-plus"
          :loading="creating"
          :disabled="newName.trim() === ''"
          @click="create"
        />
      </div>
      <UAlert
        v-if="actionError"
        class="mt-3"
        color="error"
        variant="subtle"
        title="Action failed"
        :description="actionError"
      />
    </UCard>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load dashboards"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <UCard v-else-if="rows.length === 0">
      <p class="text-sm text-gray-500">
        No custom dashboards yet. Create one above, then add saved questions as widgets.
      </p>
    </UCard>
    <div v-else class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <div
        v-for="d in rows"
        :key="d.id"
        class="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-xs transition hover:shadow-md dark:border-gray-800 dark:bg-gray-900"
      >
        <div class="flex items-start justify-between gap-2">
          <NuxtLink
            :to="`/builder/dashboards/${d.id}`"
            class="min-w-0 text-base font-semibold text-gray-900 hover:text-primary-600 dark:text-white"
          >
            {{ d.name }}
          </NuxtLink>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-trash-2"
            aria-label="Delete dashboard"
            @click="remove(d)"
          />
        </div>
        <p
          v-if="d.config?.description"
          class="mt-1 line-clamp-2 text-sm text-gray-500 dark:text-gray-400"
        >
          {{ d.config.description }}
        </p>
        <div class="mt-3 flex flex-wrap gap-2 text-xs text-gray-500">
          <UBadge color="neutral" variant="subtle">
            {{ widgetCount(d) }} widget{{ widgetCount(d) === 1 ? '' : 's' }}
          </UBadge>
          <UBadge v-if="filterCount(d) > 0" color="neutral" variant="subtle">
            {{ filterCount(d) }} filter{{ filterCount(d) === 1 ? '' : 's' }}
          </UBadge>
          <UBadge v-if="tabCount(d) > 0" color="neutral" variant="subtle">
            {{ tabCount(d) }} tab{{ tabCount(d) === 1 ? '' : 's' }}
          </UBadge>
        </div>
        <div
          class="mt-4 flex items-center justify-between border-t border-gray-100 pt-3 dark:border-gray-800"
        >
          <span class="text-xs text-gray-400">Updated {{ d.updated_at }}</span>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Open"
            :to="`/builder/dashboards/${d.id}`"
          />
        </div>
      </div>
    </div>
  </div>
</template>
