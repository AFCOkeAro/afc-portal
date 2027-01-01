<script setup lang="ts">
import type { QueryChartRow } from '~/components/QueryChart.vue'

/**
 * Query builder (Dec 2026): pick a register, filters, grouping and a
 * measure, preview it as scorecard/bar/donut/table/trend/progress, then
 * save it as a reusable question for custom dashboards. Every run executes
 * server-side over the caller's scope (POST /api/queries/run) — the
 * browser never names a collection or predicate.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const route = useRoute()

interface SourceDim {
  key: string
  label: string
  options?: Array<{ label: string; value: string }> | null
}
interface SourceMeta {
  id: string
  label: string
  dimensions: SourceDim[]
  measures: string[]
  requiresEvent: boolean
  dateFilterable?: boolean
}
interface SavedQuery {
  id: string
  name: string
  description: string | null
  spec: QuerySpec
  chart_type: string
  updated_at: string
}
interface QuerySpec {
  source: string
  eventId?: string
  groupBy: string | null
  measure: { kind: 'count' } | { kind: 'sum' | 'avg'; field: string }
  filters: Array<{ field: string; op: string; value: string }>
  goal?: number
}
interface RunResult {
  rows: QueryChartRow[]
  total: number
  rowCount: number
  truncated: boolean
  sourceLabel: string
}

const { data: sourcesData } = await useAsyncData('builder-sources', () =>
  api.get<{ data: SourceMeta[] }>('/api/queries/sources'),
)
const sources = computed(() => sourcesData.value?.data ?? [])
const sourceOptions = computed(() =>
  sources.value.map((s: SourceMeta) => ({ label: s.label, value: s.id })),
)

const { data: eventsData } = await useAsyncData('builder-events', () =>
  api.get<{ data: Array<{ id: string; title: string }> }>('/api/events', {
    query: { limit: 100 },
  }),
)
const eventOptions = computed(() => [
  { label: 'Choose a programme…', value: '' },
  ...(eventsData.value?.data ?? []).map((e) => ({ label: e.title, value: e.id })),
])

const sourceId = ref('people')
const groupBy = ref('branch')
const measureKind = ref<'count' | 'sum' | 'avg'>('count')
const measureField = ref('')
const chartType = ref<'scorecard' | 'bar' | 'donut' | 'table' | 'trend' | 'progress'>(
  'bar',
)
const goalInput = ref('')
const eventId = ref('')
const queryName = ref('')
const queryDescription = ref('')
const editingId = ref<string | null>(null)
const filters = ref<Array<{ field: string; op: string; value: string }>>([
  { field: 'branch', op: 'eq', value: '' },
])

const source = computed(() =>
  sources.value.find((s: SourceMeta) => s.id === sourceId.value),
)
const dimensionOptions = computed(() => [
  { label: 'No grouping (single total)', value: '__none__' },
  ...(source.value?.dimensions ?? []).map((d: SourceDim) => ({
    label: d.label,
    value: d.key,
  })),
])
const measureFieldOptions = computed(() =>
  (source.value?.measures ?? []).map((m: string) => ({ label: m, value: m })),
)
const filterFieldOptions = computed(() =>
  (source.value?.dimensions ?? []).map((d: SourceDim) => ({
    label: d.label,
    value: d.key,
  })),
)
const opOptions = [
  { label: 'is exactly', value: 'eq' },
  { label: 'is not', value: 'neq' },
  { label: 'contains', value: 'contains' },
  { label: 'is any of (multi)', value: 'in' },
  { label: 'is at least', value: 'gte' },
  { label: 'is at most', value: 'lte' },
]
const chartOptions = [
  { label: 'Scorecard', value: 'scorecard' },
  { label: 'Bars', value: 'bar' },
  { label: 'Donut', value: 'donut' },
  { label: 'Trend line', value: 'trend' },
  { label: 'Progress towards goal', value: 'progress' },
  { label: 'Table', value: 'table' },
]

function dimensionFor(field: string): SourceDim | null {
  return source.value?.dimensions.find((d: SourceDim) => d.key === field) ?? null
}

function resetForSource(): void {
  const firstDim = source.value?.dimensions[0]?.key ?? '__none__'
  groupBy.value = firstDim
  measureKind.value = 'count'
  measureField.value = source.value?.measures[0] ?? ''
  filters.value = [{ field: source.value?.dimensions[0]?.key ?? '', op: 'eq', value: '' }]
  result.value = null
}

watch(sourceId, () => {
  resetForSource()
})

function buildSpec(): QuerySpec {
  const spec: QuerySpec = {
    source: sourceId.value,
    ...(source.value?.requiresEvent && eventId.value ? { eventId: eventId.value } : {}),
    groupBy: groupBy.value === '__none__' ? null : groupBy.value,
    measure:
      measureKind.value === 'count'
        ? { kind: 'count' }
        : { kind: measureKind.value, field: measureField.value },
    filters: filters.value
      .filter(
        (f: { field: string; op: string; value: string }) =>
          f.field !== '' && f.value.trim() !== '',
      )
      .map((f: { field: string; op: string; value: string }) => ({
        field: f.field,
        op: f.op,
        value: f.value.trim(),
      })),
  }
  const goalNum = Number(goalInput.value)
  if (chartType.value === 'progress' && Number.isFinite(goalNum) && goalNum > 0) {
    spec.goal = goalNum
  }
  return spec
}

const previewGoal = computed(() => {
  const n = Number(goalInput.value)
  return chartType.value === 'progress' && Number.isFinite(n) && n > 0 ? n : null
})

const result = ref<RunResult | null>(null)
const running = ref(false)
const runError = ref('')

async function run(): Promise<void> {
  running.value = true
  runError.value = ''
  try {
    const res = await api.post<{ data: RunResult }>('/api/queries/run', {
      spec: buildSpec(),
    })
    result.value = res.data
  } catch (cause) {
    result.value = null
    runError.value = cause instanceof Error ? cause.message : 'The query could not run'
  } finally {
    running.value = false
  }
}

const { data: savedData, refresh: refreshSaved } = await useAsyncData(
  'builder-saved',
  () => api.get<{ data: SavedQuery[] }>('/api/queries'),
)
const saved = computed(() => savedData.value?.data ?? [])

const saving = ref(false)
const saveError = ref('')
const saveDone = ref('')

async function save(): Promise<void> {
  if (queryName.value.trim() === '') {
    saveError.value = 'Give the query a name first.'
    return
  }
  saving.value = true
  saveError.value = ''
  saveDone.value = ''
  try {
    const payload = {
      name: queryName.value.trim(),
      description: queryDescription.value.trim(),
      chart_type: chartType.value,
      spec: buildSpec(),
    }
    if (editingId.value) {
      await api.patch(`/api/queries/${editingId.value}`, payload)
      saveDone.value = 'Saved question updated.'
    } else {
      const created = await api.post<{ data: { id: string } }>('/api/queries', payload)
      editingId.value = created.data.id
      saveDone.value = 'Question saved — pin it onto a custom dashboard next.'
    }
    await refreshSaved()
  } catch (cause) {
    saveError.value =
      cause instanceof Error ? cause.message : 'The query could not be saved'
  } finally {
    saving.value = false
  }
}

async function editQuery(q: SavedQuery): Promise<void> {
  editingId.value = q.id
  queryName.value = q.name
  queryDescription.value = q.description ?? ''
  chartType.value = (
    ['scorecard', 'bar', 'donut', 'table', 'trend', 'progress'].includes(q.chart_type)
      ? q.chart_type
      : 'bar'
  ) as typeof chartType.value
  goalInput.value = q.spec.goal ? String(q.spec.goal) : ''
  eventId.value = q.spec.eventId ?? ''
  if (q.spec.source !== sourceId.value) {
    sourceId.value = q.spec.source
    // Let the source watcher reset defaults first, then apply the saved spec.
    await nextTick()
  }
  groupBy.value = q.spec.groupBy ?? '__none__'
  if (q.spec.measure.kind === 'count') {
    measureKind.value = 'count'
  } else {
    measureKind.value = q.spec.measure.kind
    measureField.value = q.spec.measure.field
  }
  filters.value =
    q.spec.filters.length > 0
      ? q.spec.filters.map((f) => ({ ...f }))
      : [{ field: '', op: 'eq', value: '' }]
  result.value = null
  saveDone.value = ''
  saveError.value = ''
}

function newQuery(): void {
  editingId.value = null
  queryName.value = ''
  queryDescription.value = ''
  goalInput.value = ''
  result.value = null
  saveDone.value = ''
  saveError.value = ''
}

async function removeQuery(q: SavedQuery): Promise<void> {
  const ok = await confirmAction({
    title: 'Delete saved question?',
    message: `Delete "${q.name}"? This cannot be undone.`,
    confirmLabel: 'Delete question',
  })
  if (!ok) return
  try {
    await api.remove(`/api/queries/${q.id}`)
    if (editingId.value === q.id) newQuery()
    await refreshSaved()
  } catch {
    saveError.value = 'Could not delete that saved question.'
  }
}

function addFilter(): void {
  if (filters.value.length >= 6) return
  filters.value.push({
    field: source.value?.dimensions[0]?.key ?? '',
    op: 'eq',
    value: '',
  })
}
function removeFilter(index: number): void {
  filters.value.splice(index, 1)
  if (filters.value.length === 0) {
    filters.value.push({ field: '', op: 'eq', value: '' })
  }
}
function changeFilterField(
  filter: { field: string; op: string; value: string },
  field: string,
): void {
  filter.field = field
  filter.value = ''
}
function changeFilterOp(
  filter: { field: string; op: string; value: string },
  op: string,
): void {
  filter.op = op
  if (op !== 'in' && filter.value.includes(',')) {
    filter.value = filter.value.split(',')[0]?.trim() ?? ''
  }
}

// Deep link from a dashboard widget: /builder?edit=<savedQueryId>.
const editRequested = typeof route.query.edit === 'string' ? route.query.edit : ''
let editLoaded = false
watch(
  saved,
  (list: SavedQuery[]) => {
    if (!editRequested || editLoaded || list.length === 0) return
    const match = list.find((q: SavedQuery) => q.id === editRequested)
    if (match) {
      editLoaded = true
      void editQuery(match)
    }
  },
  { immediate: true },
)
</script>

<template>
  <div>
    <PageHeader
      title="Query builder"
      description="Ask the registers a question: pick a source, filters, grouping and a measure, preview it, save it for your dashboards."
    >
      <template #actions>
        <UButton
          to="/builder/dashboards"
          color="neutral"
          variant="outline"
          icon="i-lucide-layout-dashboard"
          label="My custom dashboards"
        />
      </template>
    </PageHeader>

    <UAlert
      color="info"
      variant="subtle"
      title="Runs inside your scope"
      description="Every query aggregates only the rows your account can already see. Branch, zone and area limits apply exactly as on the lists."
      class="mb-4"
    />

    <div class="grid gap-4 xl:grid-cols-5">
      <UCard class="xl:col-span-3">
        <template #header
          ><h2 class="text-sm font-semibold">Build a question</h2></template
        >
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Data source">
            <USelect
              v-model="sourceId"
              :items="sourceOptions"
              placeholder="Choose a data source…"
              class="w-full"
            />
          </UFormField>
          <UFormField v-if="source?.requiresEvent" label="Programme">
            <USelect v-model="eventId" :items="eventOptions" class="w-full" />
          </UFormField>
          <UFormField label="Group by">
            <USelect v-model="groupBy" :items="dimensionOptions" class="w-full" />
          </UFormField>
          <UFormField label="Measure">
            <div class="flex gap-2">
              <USelect
                v-model="measureKind"
                :items="[
                  { label: 'Count rows', value: 'count' },
                  { label: 'Sum of…', value: 'sum' },
                  { label: 'Average of…', value: 'avg' },
                ]"
                class="flex-1"
              />
              <USelect
                v-if="measureKind !== 'count'"
                v-model="measureField"
                :items="measureFieldOptions"
                class="flex-1"
              />
            </div>
          </UFormField>
          <UFormField label="Chart type">
            <USelect v-model="chartType" :items="chartOptions" class="w-full" />
          </UFormField>
          <UFormField v-if="chartType === 'progress'" label="Goal target">
            <UInput
              v-model="goalInput"
              type="number"
              min="0"
              placeholder="e.g. 50000"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="mt-4">
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Filters
            </h3>
            <UButton
              size="xs"
              variant="ghost"
              label="Add filter"
              :disabled="filters.length >= 6"
              @click="addFilter"
            />
          </div>
          <div
            v-for="(filter, index) in filters"
            :key="index"
            class="mb-2 flex flex-wrap items-start gap-2"
          >
            <USelect
              :model-value="filter.field"
              :items="filterFieldOptions"
              aria-label="Filter field"
              class="w-44"
              @update:model-value="changeFilterField(filter, String($event))"
            />
            <USelect
              :model-value="filter.op"
              :items="opOptions"
              aria-label="Filter operator"
              class="w-44"
              @update:model-value="changeFilterOp(filter, String($event))"
            />
            <QueryFilterValue
              v-model="filter.value"
              :op="filter.op"
              :dimension="dimensionFor(filter.field)"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              label="Remove"
              @click="removeFilter(index)"
            />
          </div>
          <p class="text-xs text-gray-500">
            Pick a field to see its choices — branches, zones and coded values come up as
            dropdowns.
          </p>
        </div>

        <div
          class="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3 dark:border-gray-800"
        >
          <UFormField label="Save as" class="min-w-44 flex-1">
            <UInput v-model="queryName" placeholder="e.g. Attendance by zone" />
          </UFormField>
          <UFormField label="Description (optional)" class="min-w-44 flex-1">
            <UInput
              v-model="queryDescription"
              placeholder="Shown under the widget title"
            />
          </UFormField>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-play"
            label="Run preview"
            :loading="running"
            @click="run"
          />
          <UButton
            icon="i-lucide-save"
            :label="editingId ? 'Update saved question' : 'Save question'"
            :loading="saving"
            @click="save"
          />
          <UButton
            v-if="editingId"
            color="neutral"
            variant="ghost"
            label="New question"
            @click="newQuery"
          />
        </div>
        <UAlert
          v-if="runError || saveError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not continue"
          :description="runError || saveError"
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

      <UCard class="xl:col-span-2">
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Preview</h2>
            <UBadge v-if="result" color="neutral" variant="subtle">
              {{ result.rowCount }} rows in scope
            </UBadge>
          </div>
        </template>
        <div v-if="running" class="flex justify-center py-10">
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>
        <p v-else-if="!result" class="py-6 text-sm text-gray-500">
          Choose a source, grouping and measure, then run the preview.
        </p>
        <template v-else>
          <QueryChart
            :rows="result.rows"
            :kind="chartType"
            :title="result.sourceLabel"
            :goal="previewGoal"
            :clickable="false"
          />
          <p v-if="result.truncated" class="mt-2 text-xs text-amber-600">
            Showing the top groups plus “Other” — add a filter to narrow it.
          </p>
        </template>
      </UCard>
    </div>

    <UCard class="mt-4">
      <template #header>
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold">My saved questions ({{ saved.length }})</h2>
          <UButton
            to="/builder/dashboards"
            size="xs"
            variant="ghost"
            label="Compose a dashboard"
          />
        </div>
      </template>
      <p v-if="saved.length === 0" class="text-sm text-gray-500">
        Nothing saved yet — build and save your first question above.
      </p>
      <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
        <li
          v-for="q in saved"
          :key="q.id"
          class="flex flex-wrap items-center gap-2 py-2 text-sm"
        >
          <span class="min-w-0 flex-1">
            <span class="font-medium">{{ q.name }}</span>
            <span class="ml-2 text-xs text-gray-500">
              {{ q.spec.source }} · {{ q.chart_type }} ·
              {{ q.updated_at }}
            </span>
            <span v-if="q.description" class="block truncate text-xs text-gray-500">
              {{ q.description }}
            </span>
          </span>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Load"
            @click="editQuery(q)"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            label="Delete"
            @click="removeQuery(q)"
          />
        </li>
      </ul>
    </UCard>
  </div>
</template>
