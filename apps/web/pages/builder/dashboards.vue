<script setup lang="ts">
/**
 * Custom dashboards list (Dec 2026): compose multi-widget dashboards from
 * saved questions in the query builder.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const router = useRouter()

interface CustomDashboard {
  id: string
  name: string
  items: unknown[]
  updated_at: string
}

const { data, pending, error, refresh } = await useAsyncData(
  'custom-dashboards-list',
  () => api.get<{ data: CustomDashboard[] }>('/api/custom-dashboards'),
)
const rows = computed(() => data.value?.data ?? [])

const newName = ref('')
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
</script>

<template>
  <div>
    <PageHeader
      title="Custom dashboards"
      description="Dashboards you compose from your saved questions — same data, your layout."
    >
      <template #actions>
        <UButton
          to="/builder"
          color="neutral"
          variant="outline"
          icon="i-lucide-chart-column"
          label="Open query builder"
        />
      </template>
    </PageHeader>

    <UCard class="mb-4">
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="New dashboard name" class="min-w-56 flex-1">
          <UInput v-model="newName" placeholder="e.g. Zone pastor weekly" />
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
    <UCard v-else>
      <p v-if="rows.length === 0" class="text-sm text-gray-500">
        No custom dashboards yet. Create one, then add saved questions as widgets.
      </p>
      <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
        <li
          v-for="d in rows"
          :key="d.id"
          class="flex flex-wrap items-center gap-2 py-2 text-sm"
        >
          <span class="min-w-0 flex-1">
            <NuxtLink
              :to="`/builder/dashboards/${d.id}`"
              class="font-medium text-primary-600 hover:underline"
            >
              {{ d.name }}
            </NuxtLink>
            <span class="ml-2 text-xs text-gray-500">
              {{ Array.isArray(d.items) ? d.items.length : 0 }} widget(s) · updated
              {{ d.updated_at }}
            </span>
          </span>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Open"
            :to="`/builder/dashboards/${d.id}`"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            label="Delete"
            @click="remove(d)"
          />
        </li>
      </ul>
    </UCard>
  </div>
</template>
