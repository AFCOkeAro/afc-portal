<script setup lang="ts">
import type { QueryChartKind, QueryChartRow } from '~/components/QueryChart.vue'

/**
 * Custom dashboard composer (Dec 2026): pick saved questions, order them,
 * choose narrow/wide spans, save — each widget runs its question live in
 * the caller's scope.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const id = String(route.params.id)

interface Widget {
  id: string
  queryId: string
  span: 1 | 2
}
interface SavedQuery {
  id: string
  name: string
  chart_type: string
  spec: Record<string, unknown>
}
interface DashboardDoc {
  id: string
  name: string
  items: Widget[]
}

const {
  data: dashboardData,
  pending,
  error,
} = await useAsyncData(`custom-dashboard-${id}`, () =>
  api.get<{ data: DashboardDoc }>(`/api/custom-dashboards/${id}`),
)
const { data: queriesData } = await useAsyncData('composer-queries', () =>
  api.get<{ data: SavedQuery[] }>('/api/queries'),
)
const savedQueries = computed(() => queriesData.value?.data ?? [])
const queryById = computed(() => {
  const map = new Map<string, SavedQuery>()
  for (const q of savedQueries.value) map.set(q.id, q)
  return map
})

const name = ref('')
const items = ref<Widget[]>([])
watch(
  dashboardData,
  (value: { data: DashboardDoc } | null) => {
    if (!value) return
    name.value = value.data.name
    items.value = (value.data.items ?? []).map((w) => ({ ...w }))
  },
  { immediate: true },
)

const newQueryId = ref('')
const newSpan = ref<1 | 2>(1)

function addWidget(): void {
  if (!newQueryId.value) return
  items.value.push({
    id: `w-${Date.now().toString(36)}`,
    queryId: newQueryId.value,
    span: newSpan.value,
  })
  newQueryId.value = ''
}
function removeWidget(widgetId: string): void {
  items.value = items.value.filter((w: Widget) => w.id !== widgetId)
}
function moveWidget(widgetId: string, dir: -1 | 1): void {
  const index = items.value.findIndex((w: Widget) => w.id === widgetId)
  const target = index + dir
  if (index < 0 || target < 0 || target >= items.value.length) return
  const next = [...items.value]
  const [entry] = next.splice(index, 1)
  next.splice(target, 0, entry!)
  items.value = next
}

const saving = ref(false)
const saveError = ref('')
const saveDone = ref('')
async function save(): Promise<void> {
  saving.value = true
  saveError.value = ''
  saveDone.value = ''
  try {
    await api.patch(`/api/custom-dashboards/${id}`, {
      name: name.value.trim() || 'Untitled dashboard',
      items: items.value,
    })
    saveDone.value = 'Dashboard layout saved.'
    void loadPreviews()
  } catch (cause) {
    saveError.value =
      cause instanceof Error ? cause.message : 'Could not save the dashboard'
  } finally {
    saving.value = false
  }
}

interface WidgetResult {
  rows: QueryChartRow[]
  error: string | null
}
const previews = ref<Record<string, WidgetResult>>({})
const previewsLoading = ref(false)

async function loadPreviews(): Promise<void> {
  previewsLoading.value = true
  const next: Record<string, WidgetResult> = {}
  await Promise.all(
    items.value.map(async (widget: Widget) => {
      const query = queryById.value.get(widget.queryId)
      if (!query) {
        next[widget.id] = { rows: [], error: 'Saved query unavailable (deleted?).' }
        return
      }
      try {
        const res = await api.post<{ data: { rows: QueryChartRow[] } }>(
          '/api/queries/run',
          { spec: query.spec },
        )
        next[widget.id] = { rows: res.data.rows, error: null }
      } catch (cause) {
        next[widget.id] = {
          rows: [],
          error: cause instanceof Error ? cause.message : 'This widget could not run.',
        }
      }
    }),
  )
  previews.value = next
  previewsLoading.value = false
}

watch(dashboardData, (value: { data: DashboardDoc } | null) => {
  if (value && savedQueries.value.length >= 0) void loadPreviews()
})
watch(savedQueries, () => {
  if (dashboardData.value) void loadPreviews()
})

function chartKindFor(widget: Widget): QueryChartKind {
  const kind = queryById.value.get(widget.queryId)?.chart_type
  return (
    ['scorecard', 'bar', 'donut', 'table', 'trend'].includes(kind ?? '') ? kind : 'bar'
  ) as QueryChartKind
}
</script>

<template>
  <div>
    <PageHeader
      :title="name || 'Custom dashboard'"
      description="Compose from your saved questions. Widgets run live inside your scope."
    >
      <template #actions>
        <UButton
          to="/builder/dashboards"
          color="neutral"
          variant="ghost"
          icon="i-lucide-arrow-left"
          label="All dashboards"
        />
        <UButton
          to="/builder"
          color="neutral"
          variant="outline"
          icon="i-lucide-chart-column"
          label="Query builder"
        />
      </template>
    </PageHeader>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load this dashboard"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-16">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else>
      <UCard class="mb-4">
        <template #header><h2 class="text-sm font-semibold">Compose</h2></template>
        <div class="flex flex-wrap items-end gap-2">
          <UFormField label="Dashboard name" class="min-w-48 flex-1">
            <UInput v-model="name" />
          </UFormField>
          <UFormField label="Saved question" class="min-w-56 flex-1">
            <USelect
              v-model="newQueryId"
              :items="[
                { label: 'Choose a saved question…', value: '' },
                ...savedQueries.map((q: SavedQuery) => ({ label: q.name, value: q.id })),
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Width">
            <div class="flex gap-1">
              <UButton
                size="xs"
                :color="newSpan === 1 ? 'primary' : 'neutral'"
                :variant="newSpan === 1 ? 'solid' : 'outline'"
                label="Half"
                @click="newSpan = 1"
              />
              <UButton
                size="xs"
                :color="newSpan === 2 ? 'primary' : 'neutral'"
                :variant="newSpan === 2 ? 'solid' : 'outline'"
                label="Full"
                @click="newSpan = 2"
              />
            </div>
          </UFormField>
          <UButton
            label="Add widget"
            icon="i-lucide-plus"
            :disabled="!newQueryId"
            @click="addWidget"
          />
          <UButton
            label="Save layout"
            icon="i-lucide-save"
            :loading="saving"
            @click="save"
          />
        </div>
        <p v-if="savedQueries.length === 0" class="mt-2 text-xs text-gray-500">
          No saved questions yet —
          <NuxtLink to="/builder" class="text-primary-600 hover:underline">
            build and save one first
          </NuxtLink>
          .
        </p>
        <ul
          v-if="items.length > 0"
          class="mt-3 divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="widget in items"
            :key="widget.id"
            class="flex flex-wrap items-center gap-1 py-1.5 text-sm"
          >
            <span class="min-w-0 flex-1 truncate font-medium">
              {{ queryById.get(widget.queryId)?.name ?? 'Missing saved query' }}
            </span>
            <UBadge color="neutral" variant="subtle">
              {{ widget.span === 2 ? 'Full width' : 'Half' }}
            </UBadge>
            <UButton
              size="xs"
              variant="ghost"
              label="↑"
              aria-label="Move up"
              @click="moveWidget(widget.id, -1)"
            />
            <UButton
              size="xs"
              variant="ghost"
              label="↓"
              aria-label="Move down"
              @click="moveWidget(widget.id, 1)"
            />
            <UButton
              size="xs"
              variant="ghost"
              :label="widget.span === 2 ? 'Half' : 'Full'"
              @click="widget.span = widget.span === 2 ? 1 : 2"
            />
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              label="Remove"
              @click="removeWidget(widget.id)"
            />
          </li>
        </ul>
        <UAlert
          v-if="saveError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Save failed"
          :description="saveError"
        />
        <UAlert
          v-if="saveDone"
          class="mt-3"
          color="success"
          variant="subtle"
          title="Done"
          :description="saveDone"
        />
      </UCard>

      <div v-if="previewsLoading" class="flex justify-center py-8">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="items.length === 0" class="text-sm text-gray-500">
        Add a saved question above to start this dashboard.
      </p>
      <div v-else class="grid gap-4 lg:grid-cols-2">
        <UCard
          v-for="widget in items"
          :key="widget.id"
          :class="widget.span === 2 ? 'lg:col-span-2' : ''"
        >
          <template #header>
            <h3 class="text-sm font-semibold">
              {{ queryById.get(widget.queryId)?.name ?? 'Widget' }}
            </h3>
          </template>
          <UAlert
            v-if="previews[widget.id]?.error"
            color="error"
            variant="subtle"
            title="Widget could not run"
            :description="previews[widget.id]!.error!"
          />
          <QueryChart
            v-else-if="previews[widget.id]"
            :rows="previews[widget.id]!.rows"
            :kind="chartKindFor(widget)"
            :title="queryById.get(widget.queryId)?.name ?? ''"
          />
        </UCard>
      </div>
      <UButton
        class="mt-3"
        color="neutral"
        variant="outline"
        icon="i-lucide-refresh-cw"
        label="Refresh widgets"
        :loading="previewsLoading"
        @click="loadPreviews"
      />
    </template>
  </div>
</template>
