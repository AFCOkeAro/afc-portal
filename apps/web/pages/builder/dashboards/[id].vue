<script setup lang="ts">
import type { QueryChartRow } from '~/components/QueryChart.vue'

/**
 * Custom dashboard (Dec 2026, v2 — Metabase-style view + edit).
 *
 * View mode: title/description, a filter bar (date range + universal
 * dimension filters), section headings and clean widget cards that run
 * their saved questions live inside the caller's scope.
 * Edit mode: rename/describe, add/remove/reorder/section/width widgets,
 * configure dashboard filters, manage sections — saved in one PATCH.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const id = String(route.params.id)

interface Widget {
  id: string
  queryId: string
  span: 1 | 2
  section?: string | null
  tab?: string | null
}
interface TabDef {
  id: string
  title: string
}
interface SectionDef {
  id: string
  title: string
  description?: string
}
interface FilterDef {
  id: string
  key: string
  label: string
}
interface DashboardConfig {
  description?: string
  filters?: FilterDef[]
  sections?: SectionDef[]
  tabs?: TabDef[]
}
interface DashboardDoc {
  id: string
  name: string
  items: Widget[]
  config?: DashboardConfig | null
  updated_at?: string
}
interface SavedQuery {
  id: string
  name: string
  description: string | null
  chart_type: string
  spec: Record<string, unknown>
}
interface FilterMeta {
  key: string
  label: string
  kind: 'date' | 'dimension'
  options: Array<{ label: string; value: string }> | null
}
interface WidgetState {
  loading: boolean
  error: string | null
  rows: QueryChartRow[]
  rowCount: number
  truncated: boolean
  appliedFilters: string[]
  baseHref: string | null
}
interface RunData {
  rows: QueryChartRow[]
  rowCount: number
  truncated: boolean
  appliedFilters?: string[]
  baseHref?: string | null
}
interface WidgetGroup {
  id: string
  title: string
  description: string
  widgets: Widget[]
}

const {
  data: dashData,
  pending,
  error,
  refresh,
} = await useAsyncData(`custom-dashboard-${id}`, () =>
  api.get<{ data: DashboardDoc }>(`/api/custom-dashboards/${id}`),
)
const { data: queriesData, refresh: refreshQueries } = await useAsyncData(
  'composer-queries',
  () => api.get<{ data: SavedQuery[] }>('/api/queries'),
)
const { data: filterMetaData } = await useAsyncData('dashboard-filter-options', () =>
  api.get<{ data: FilterMeta[] }>('/api/queries/filter-options'),
)

const savedQueries = computed(() => queriesData.value?.data ?? [])
const queryById = computed(() => {
  const map = new Map<string, SavedQuery>()
  for (const q of savedQueries.value) map.set(q.id, q)
  return map
})
const filterMeta = computed(() => filterMetaData.value?.data ?? [])

/* ---------------- dashboard document state ---------------- */

const name = ref('')
const description = ref('')
const items = ref<Widget[]>([])
const filtersCfg = ref<FilterDef[]>([])
const sections = ref<SectionDef[]>([])
const tabs = ref<TabDef[]>([])
const activeTab = ref('')
const editing = ref(false)
const saving = ref(false)
const saveError = ref('')

function hydrate(d: DashboardDoc): void {
  name.value = d.name
  const cfg = d.config ?? {}
  description.value = cfg.description ?? ''
  items.value = (d.items ?? []).map((w: Widget) => ({
    id: w.id,
    queryId: w.queryId,
    span: w.span === 2 ? 2 : 1,
    section: w.section ?? null,
    tab: w.tab ?? null,
  }))
  filtersCfg.value = (cfg.filters ?? []).map((f: FilterDef) => ({
    id: f.id,
    key: f.key,
    label: f.label,
  }))
  sections.value = (cfg.sections ?? []).map((s: SectionDef) => ({
    id: s.id,
    title: s.title,
    description: s.description ?? '',
  }))
  tabs.value = (cfg.tabs ?? []).map((t: TabDef) => ({
    id: t.id,
    title: t.title,
  }))
  if (!tabs.value.some((t: TabDef) => t.id === activeTab.value)) {
    activeTab.value = tabs.value[0]?.id ?? ''
  }
}

watch(
  dashData,
  (value: { data: DashboardDoc } | null) => {
    if (value) hydrate(value.data)
  },
  { immediate: true },
)

/* ---------------- dashboard filters (view state) ---------------- */

type DatePreset =
  | 'all'
  | 'last7'
  | 'last30'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom'

const datePresets: Array<{ label: string; value: DatePreset }> = [
  { label: 'Any date', value: 'all' },
  { label: 'Last 7 days', value: 'last7' },
  { label: 'Last 30 days', value: 'last30' },
  { label: 'This month', value: 'this_month' },
  { label: 'Last month', value: 'last_month' },
  { label: 'This quarter', value: 'this_quarter' },
  { label: 'This year', value: 'this_year' },
  { label: 'Custom range…', value: 'custom' },
]
const datePreset = ref<DatePreset>('all')
const customFrom = ref('')
const customTo = ref('')
const dimValues = ref<Record<string, string[]>>({})

function isoLocal(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const dateRange = computed<{ from?: string; to?: string }>(() => {
  if (datePreset.value === 'all') return {}
  if (datePreset.value === 'custom') {
    return {
      ...(customFrom.value ? { from: customFrom.value } : {}),
      ...(customTo.value ? { to: customTo.value } : {}),
    }
  }
  const now = new Date()
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  switch (datePreset.value) {
    case 'last7': {
      const f = new Date(t)
      f.setDate(f.getDate() - 6)
      return { from: isoLocal(f), to: isoLocal(t) }
    }
    case 'last30': {
      const f = new Date(t)
      f.setDate(f.getDate() - 29)
      return { from: isoLocal(f), to: isoLocal(t) }
    }
    case 'this_month':
      return {
        from: isoLocal(new Date(t.getFullYear(), t.getMonth(), 1)),
        to: isoLocal(t),
      }
    case 'last_month':
      return {
        from: isoLocal(new Date(t.getFullYear(), t.getMonth() - 1, 1)),
        to: isoLocal(new Date(t.getFullYear(), t.getMonth(), 0)),
      }
    case 'this_quarter': {
      const q = Math.floor(t.getMonth() / 3)
      return { from: isoLocal(new Date(t.getFullYear(), q * 3, 1)), to: isoLocal(t) }
    }
    case 'this_year':
      return { from: isoLocal(new Date(t.getFullYear(), 0, 1)), to: isoLocal(t) }
    default:
      return {}
  }
})

const overrides = computed<Record<string, unknown>>(() => {
  const out: Record<string, unknown> = {}
  const range = dateRange.value
  if (range.from) out.date_from = range.from
  if (range.to) out.date_to = range.to
  const list: Array<{ field: string; values: string[] }> = []
  for (const f of filtersCfg.value) {
    if (f.key === 'date') continue
    const values = dimValues.value[f.key] ?? []
    if (values.length > 0) list.push({ field: f.key, values })
  }
  if (list.length > 0) out.filters = list
  return out
})

const filtersActive = computed(() => {
  if (datePreset.value !== 'all') return true
  return Object.keys(dimValues.value).some(
    (k: string) => (dimValues.value[k]?.length ?? 0) > 0,
  )
})

function optionsFor(key: string): Array<{ label: string; value: string }> {
  return filterMeta.value.find((d: FilterMeta) => d.key === key)?.options ?? []
}
function setDim(key: string, values: string[] | string | undefined): void {
  const list = Array.isArray(values) ? values : values ? [values] : []
  dimValues.value = { ...dimValues.value, [key]: list }
}
function omitDim(
  source: Record<string, string[]>,
  key: string,
): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const k of Object.keys(source)) {
    const value = source[k]
    if (k !== key && value) out[k] = value
  }
  return out
}
function resetFilters(): void {
  datePreset.value = 'all'
  customFrom.value = ''
  customTo.value = ''
  dimValues.value = {}
}

/* ---------------- widget runs ---------------- */

const states = ref<Record<string, WidgetState>>({})
const refreshing = ref(false)
let runSeq = 0

function emptyState(): WidgetState {
  return {
    loading: false,
    error: null,
    rows: [],
    rowCount: 0,
    truncated: false,
    appliedFilters: [],
    baseHref: null,
  }
}

async function refreshAll(): Promise<void> {
  const seq = ++runSeq
  refreshing.value = true
  const current = items.value.map((w: Widget) => ({ ...w }))
  const next: Record<string, WidgetState> = { ...states.value }
  for (const w of current) {
    next[w.id] = { ...emptyState(), loading: true }
  }
  states.value = next
  await Promise.all(
    current.map(async (w: Widget) => {
      const q = queryById.value.get(w.queryId)
      if (!q) {
        if (seq !== runSeq) return
        states.value = {
          ...states.value,
          [w.id]: {
            ...emptyState(),
            error: 'This saved question no longer exists (deleted?).',
          },
        }
        return
      }
      try {
        const ov = overrides.value
        const body: Record<string, unknown> = { spec: q.spec }
        if (Object.keys(ov).length > 0) body.overrides = ov
        const res = await api.post<{ data: RunData }>('/api/queries/run', body)
        if (seq !== runSeq) return
        states.value = {
          ...states.value,
          [w.id]: {
            loading: false,
            error: null,
            rows: res.data.rows ?? [],
            rowCount: res.data.rowCount ?? 0,
            truncated: Boolean(res.data.truncated),
            appliedFilters: res.data.appliedFilters ?? [],
            baseHref: res.data.baseHref ?? null,
          },
        }
      } catch (cause) {
        if (seq !== runSeq) return
        states.value = {
          ...states.value,
          [w.id]: {
            ...emptyState(),
            error: cause instanceof Error ? cause.message : 'This widget could not run.',
          },
        }
      }
    }),
  )
  if (seq === runSeq) refreshing.value = false
}

let filterTimer: ReturnType<typeof setTimeout> | undefined
watch(
  [
    datePreset,
    customFrom,
    customTo,
    () => JSON.stringify(dimValues.value),
    () => JSON.stringify(filtersCfg.value),
  ],
  () => {
    if (import.meta.server) return
    clearTimeout(filterTimer)
    filterTimer = setTimeout(() => {
      void refreshAll()
    }, 250)
  },
)

watch(
  () => queriesData.value?.data,
  (list: SavedQuery[] | undefined) => {
    if (list) void refreshAll()
  },
)

onMounted(() => {
  void refreshAll()
})

/* ---------------- tabs (Metabase-style dashboard tabs) ---------------- */

const currentTabId = computed<string>(() => {
  if (tabs.value.length === 0) return '__all__'
  return tabs.value.some((t: TabDef) => t.id === activeTab.value)
    ? activeTab.value
    : (tabs.value[0]?.id ?? '__all__')
})

function tabOf(w: Widget): string | null {
  if (tabs.value.length === 0) return null
  if (w.tab && tabs.value.some((t: TabDef) => t.id === w.tab)) return w.tab
  return tabs.value[0]?.id ?? null
}

const visibleItems = computed<Widget[]>(() =>
  tabs.value.length === 0
    ? items.value
    : items.value.filter((w: Widget) => tabOf(w) === currentTabId.value),
)

/* ---------------- view grouping ---------------- */

const orderedGroups = computed<WidgetGroup[]>(() => {
  const secs = sections.value.filter((s: SectionDef) => s.title.trim() !== '')
  const all = visibleItems.value
  if (secs.length === 0) {
    return all.length > 0
      ? [{ id: '__all__', title: '', description: '', widgets: all }]
      : []
  }
  const groups: WidgetGroup[] = []
  for (const s of secs) {
    const ws = all.filter((w: Widget) => w.section === s.id)
    if (ws.length > 0) {
      groups.push({
        id: s.id,
        title: s.title,
        description: s.description ?? '',
        widgets: ws,
      })
    }
  }
  const ungrouped = all.filter(
    (w: Widget) => !w.section || !secs.some((s: SectionDef) => s.id === w.section),
  )
  if (ungrouped.length > 0) {
    groups.push({
      id: '__none__',
      title: secs.length > 0 ? 'Other' : '',
      description: '',
      widgets: ungrouped,
    })
  }
  return groups
})

/* ---------------- edit mode ---------------- */

function startEdit(): void {
  saveError.value = ''
  editing.value = true
}
function cancelEdit(): void {
  editing.value = false
  saveError.value = ''
  if (dashData.value?.data) hydrate(dashData.value.data)
  void refreshAll()
}

async function save(): Promise<void> {
  saving.value = true
  saveError.value = ''
  try {
    const payload = {
      name: name.value.trim() || 'Untitled dashboard',
      items: items.value.map((w: Widget) => ({
        id: w.id,
        queryId: w.queryId,
        span: w.span,
        section: w.section ?? null,
        tab: w.tab ?? null,
      })),
      config: {
        description: description.value.trim(),
        filters: filtersCfg.value,
        sections: sections.value
          .filter((s: SectionDef) => s.title.trim() !== '')
          .map((s: SectionDef) => ({
            id: s.id,
            title: s.title.trim(),
            description: (s.description ?? '').trim() || undefined,
          })),
        tabs: tabs.value
          .filter((t: TabDef) => t.title.trim() !== '')
          .map((t: TabDef) => ({ id: t.id, title: t.title.trim() })),
      },
    }
    await api.patch(`/api/custom-dashboards/${id}`, payload)
    editing.value = false
    await refresh()
    await refreshQueries()
    await refreshAll()
  } catch (cause) {
    saveError.value =
      cause instanceof Error ? cause.message : 'Could not save the dashboard'
  } finally {
    saving.value = false
  }
}

/* add widget */
const newQueryId = ref('')
const newSpan = ref<'1' | '2'>('1')
const newSection = ref('__none__')
const newTab = ref('__none__')
const queryOptions = computed(() =>
  savedQueries.value.map((q: SavedQuery) => ({ label: q.name, value: q.id })),
)
const newSpanOptions = [
  { label: 'Half width', value: '1' },
  { label: 'Full width', value: '2' },
]
const sectionOptions = computed(() => [
  { label: 'No section', value: '__none__' },
  ...sections.value
    .filter((s: SectionDef) => s.title.trim() !== '')
    .map((s: SectionDef) => ({ label: s.title, value: s.id })),
])
const tabOptions = computed(() => [
  { label: 'No tab (first tab)', value: '__none__' },
  ...tabs.value
    .filter((t: TabDef) => t.title.trim() !== '')
    .map((t: TabDef) => ({ label: t.title, value: t.id })),
])

function addWidget(): void {
  if (!newQueryId.value) return
  items.value.push({
    id: `w-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    queryId: newQueryId.value,
    span: newSpan.value === '2' ? 2 : 1,
    section: newSection.value === '__none__' ? null : newSection.value,
    tab: newTab.value === '__none__' ? null : newTab.value,
  })
  newQueryId.value = ''
  void refreshAll()
}
function removeWidget(widgetId: string): void {
  items.value = items.value.filter((w: Widget) => w.id !== widgetId)
  void refreshAll()
}
function moveWidget(widgetId: string, dir: -1 | 1): void {
  const index = items.value.findIndex((w: Widget) => w.id === widgetId)
  const target = index + dir
  if (index < 0 || target < 0 || target >= items.value.length) return
  const next = [...items.value]
  const [entry] = next.splice(index, 1)
  if (entry) next.splice(target, 0, entry)
  items.value = next
}
function toggleSpan(w: Widget): void {
  w.span = w.span === 2 ? 1 : 2
}
function setWidgetSection(w: Widget, value: string): void {
  w.section = value === '__none__' ? null : value
}
function setWidgetTab(w: Widget, value: string): void {
  w.tab = value === '__none__' ? null : value
}

/* tabs editor */
const newTabTitle = ref('')
function addTab(): void {
  const title = newTabTitle.value.trim()
  if (!title) return
  const nextId = `t-${Date.now().toString(36)}`
  tabs.value.push({ id: nextId, title })
  if (tabs.value.length === 1) activeTab.value = nextId
  newTabTitle.value = ''
}
function removeTab(tabId: string): void {
  tabs.value = tabs.value.filter((t: TabDef) => t.id !== tabId)
  for (const w of items.value) {
    if (w.tab === tabId) w.tab = null
  }
  if (newTab.value === tabId) newTab.value = '__none__'
  if (activeTab.value === tabId) activeTab.value = tabs.value[0]?.id ?? ''
}

/* sections editor */
const newSectionTitle = ref('')
function addSection(): void {
  const title = newSectionTitle.value.trim()
  if (!title) return
  sections.value.push({ id: `s-${Date.now().toString(36)}`, title, description: '' })
  newSectionTitle.value = ''
}
function removeSection(sectionId: string): void {
  sections.value = sections.value.filter((s: SectionDef) => s.id !== sectionId)
  for (const w of items.value) {
    if (w.section === sectionId) w.section = null
  }
  if (newSection.value === sectionId) newSection.value = '__none__'
}

/* filters editor */
const newFilterKey = ref('')
const availableFilterDefs = computed(() =>
  filterMeta.value.filter(
    (d: FilterMeta) => !filtersCfg.value.some((f: FilterDef) => f.key === d.key),
  ),
)
const filterKeyOptions = computed(() =>
  availableFilterDefs.value.map((d: FilterMeta) => ({ label: d.label, value: d.key })),
)
function addFilter(): void {
  const def = filterMeta.value.find((d: FilterMeta) => d.key === newFilterKey.value)
  if (!def || filtersCfg.value.some((f: FilterDef) => f.key === def.key)) return
  filtersCfg.value.push({
    id: `f-${Date.now().toString(36)}`,
    key: def.key,
    label: def.label,
  })
  newFilterKey.value = ''
}
function removeFilter(filterId: string): void {
  const removed = filtersCfg.value.find((f: FilterDef) => f.id === filterId)
  filtersCfg.value = filtersCfg.value.filter((f: FilterDef) => f.id !== filterId)
  if (removed && removed.key !== 'date') {
    dimValues.value = omitDim(dimValues.value, removed.key)
  }
}
</script>

<template>
  <div>
    <div v-if="pending" class="flex justify-center py-16">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      title="Could not load this dashboard"
      :description="error.message"
    />

    <template v-else-if="dashData">
      <PageHeader
        :title="name || 'Untitled dashboard'"
        :description="
          editing
            ? 'Editing — tune widgets, filters and sections, then press Done.'
            : description || 'A custom dashboard built from your saved questions.'
        "
      >
        <template #actions>
          <UButton
            to="/builder/dashboards"
            color="neutral"
            variant="ghost"
            icon="i-lucide-arrow-left"
            label="Dashboards"
          />
          <UButton
            to="/builder"
            color="neutral"
            variant="outline"
            icon="i-lucide-chart-column"
            label="Query builder"
          />
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-refresh-cw"
            label="Refresh"
            :loading="refreshing"
            @click="refreshAll()"
          />
          <UButton
            v-if="!editing"
            icon="i-lucide-pencil"
            label="Edit"
            @click="startEdit"
          />
          <template v-else>
            <UButton
              color="neutral"
              variant="ghost"
              label="Discard"
              @click="cancelEdit"
            />
            <UButton icon="i-lucide-save" label="Done" :loading="saving" @click="save" />
          </template>
        </template>
      </PageHeader>

      <!-- Edit panel -->
      <UCard v-if="editing" class="mb-4">
        <template #header>
          <h2 class="text-sm font-semibold">Edit dashboard</h2>
        </template>

        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Dashboard name">
            <UInput v-model="name" class="w-full" />
          </UFormField>
          <UFormField label="Description (shown under the title)">
            <UInput v-model="description" class="w-full" />
          </UFormField>
        </div>

        <div class="mt-5">
          <h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Add a widget
          </h3>
          <div v-if="savedQueries.length === 0" class="text-sm text-gray-500">
            No saved questions yet —
            <NuxtLink to="/builder" class="text-primary-600 hover:underline">
              build and save one first
            </NuxtLink>
            .
          </div>
          <div v-else class="flex flex-wrap items-end gap-2">
            <UFormField label="Saved question" class="min-w-56 flex-1">
              <USelect
                v-model="newQueryId"
                :items="queryOptions"
                placeholder="Choose a saved question…"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Tab">
              <USelect v-model="newTab" :items="tabOptions" class="w-40" />
            </UFormField>
            <UFormField label="Section">
              <USelect v-model="newSection" :items="sectionOptions" class="w-44" />
            </UFormField>
            <UFormField label="Width">
              <USelect v-model="newSpan" :items="newSpanOptions" class="w-36" />
            </UFormField>
            <UButton
              label="Add widget"
              icon="i-lucide-plus"
              :disabled="!newQueryId"
              @click="addWidget"
            />
          </div>
        </div>

        <div class="mt-5 grid gap-4 lg:grid-cols-3">
          <div>
            <h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Tabs
            </h3>
            <ul v-if="tabs.length > 0" class="space-y-2">
              <li v-for="t in tabs" :key="t.id" class="flex items-center gap-2">
                <UInput
                  v-model="t.title"
                  aria-label="Tab title"
                  placeholder="Tab title"
                  class="flex-1"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-x"
                  aria-label="Remove tab"
                  @click="removeTab(t.id)"
                />
              </li>
            </ul>
            <p v-else class="text-xs text-gray-500">
              Tabs split one dashboard into pages (e.g. Overview, Finance) like Metabase.
              Each widget is assigned to one tab.
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <UInput v-model="newTabTitle" placeholder="New tab title" class="w-40" />
              <UButton
                size="sm"
                variant="outline"
                label="Add tab"
                :disabled="newTabTitle.trim() === ''"
                @click="addTab"
              />
            </div>
          </div>

          <div>
            <h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Dashboard filters
            </h3>
            <ul v-if="filtersCfg.length > 0" class="space-y-2">
              <li v-for="f in filtersCfg" :key="f.id" class="flex items-center gap-2">
                <UInput v-model="f.label" aria-label="Filter label" class="flex-1" />
                <UBadge color="neutral" variant="subtle">{{ f.key }}</UBadge>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-x"
                  aria-label="Remove filter"
                  @click="removeFilter(f.id)"
                />
              </li>
            </ul>
            <p v-else class="text-xs text-gray-500">
              No dashboard filters yet — add a date range, branch, zone, area, gender or
              age group filter.
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <USelect
                v-model="newFilterKey"
                :items="filterKeyOptions"
                placeholder="Add a filter…"
                class="w-52"
              />
              <UButton
                size="sm"
                variant="outline"
                label="Add filter"
                :disabled="!newFilterKey"
                @click="addFilter"
              />
            </div>
            <p class="mt-1 text-xs text-gray-500">
              A filter applies only to widgets whose data has that field; other widgets
              ignore it.
            </p>
          </div>

          <div>
            <h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Sections
            </h3>
            <ul v-if="sections.length > 0" class="space-y-2">
              <li
                v-for="s in sections"
                :key="s.id"
                class="flex flex-wrap items-center gap-2"
              >
                <UInput
                  v-model="s.title"
                  aria-label="Section title"
                  placeholder="Section heading"
                  class="min-w-40 flex-1"
                />
                <UInput
                  v-model="s.description"
                  aria-label="Section description"
                  placeholder="Description (optional)"
                  class="min-w-40 flex-1"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-x"
                  aria-label="Remove section"
                  @click="removeSection(s.id)"
                />
              </li>
            </ul>
            <p v-else class="text-xs text-gray-500">
              Sections group widgets under headings (e.g. “Overall health”, “Deeper
              dive”).
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <UInput
                v-model="newSectionTitle"
                placeholder="New section heading"
                class="w-52"
              />
              <UButton
                size="sm"
                variant="outline"
                label="Add section"
                :disabled="newSectionTitle.trim() === ''"
                @click="addSection"
              />
            </div>
          </div>
        </div>

        <UAlert
          v-if="saveError"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="saveError"
        />
      </UCard>

      <!-- Dashboard tabs (Metabase-style: one dashboard, several tab pages) -->
      <nav
        v-if="!editing && tabs.length > 0"
        class="mb-3 flex gap-1 overflow-x-auto border-b border-gray-200 dark:border-gray-800"
        role="tablist"
        aria-label="Dashboard tabs"
      >
        <button
          v-for="t in tabs"
          :key="t.id"
          type="button"
          role="tab"
          :aria-selected="currentTabId === t.id"
          class="-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors"
          :class="
            currentTabId === t.id
              ? 'border-primary-600 font-medium text-primary-700 dark:border-primary-400 dark:text-primary-300'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
          "
          @click="activeTab = t.id"
        >
          {{ t.title }}
        </button>
      </nav>

      <!-- Filter bar -->
      <div
        v-if="filtersCfg.length > 0"
        class="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 shadow-xs dark:border-gray-800 dark:bg-gray-900"
      >
        <template v-for="f in filtersCfg" :key="f.id">
          <div v-if="f.key === 'date'" class="flex flex-wrap items-center gap-2">
            <USelect
              v-model="datePreset"
              :items="datePresets"
              icon="i-lucide-calendar"
              class="w-44"
            />
            <template v-if="datePreset === 'custom'">
              <UInput v-model="customFrom" type="date" aria-label="From date" />
              <span class="text-xs text-gray-500">to</span>
              <UInput v-model="customTo" type="date" aria-label="To date" />
            </template>
          </div>
          <div v-else class="w-56 max-w-full shrink-0">
            <EntitySelect
              :model-value="dimValues[f.key] ?? []"
              :items="optionsFor(f.key)"
              multiple
              :placeholder="f.label"
              class="w-full"
              @update:model-value="setDim(f.key, $event)"
            />
          </div>
        </template>
        <UButton
          v-if="filtersActive"
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-x"
          label="Reset filters"
          @click="resetFilters"
        />
        <span class="ml-auto hidden text-xs text-gray-400 sm:inline">
          Filters apply to widgets that contain that field
        </span>
      </div>

      <!-- Empty -->
      <UCard v-if="items.length === 0">
        <div class="py-6 text-center">
          <p class="text-sm font-medium text-gray-700 dark:text-gray-200">
            This dashboard has no widgets yet
          </p>
          <p class="mt-1 text-sm text-gray-500">
            {{
              editing
                ? 'Add a saved question above to get started.'
                : 'Press Edit to add saved questions as widgets.'
            }}
          </p>
        </div>
      </UCard>

      <!-- View mode: grouped by sections within the active tab -->
      <template v-else-if="!editing">
        <UCard v-if="visibleItems.length === 0" class="mb-4">
          <p class="py-4 text-center text-sm text-gray-500">
            No widgets on this tab yet — press Edit to add widgets or move one here.
          </p>
        </UCard>
        <template v-else>
          <section v-for="group in orderedGroups" :key="group.id" class="mb-6">
            <div v-if="group.title" class="mb-3">
              <h2 class="text-lg font-semibold text-gray-900 dark:text-white">
                {{ group.title }}
              </h2>
              <p
                v-if="group.description"
                class="mt-0.5 text-sm text-gray-500 dark:text-gray-400"
              >
                {{ group.description }}
              </p>
            </div>
            <div class="grid gap-4 lg:grid-cols-2">
              <DashboardWidgetCard
                v-for="w in group.widgets"
                :key="w.id"
                :query="queryById.get(w.queryId) ?? null"
                :state="states[w.id] ?? null"
                :class="w.span === 2 ? 'lg:col-span-2' : ''"
              />
            </div>
          </section>
        </template>
      </template>

      <!-- Edit mode: flat widget grid with per-widget controls -->
      <div v-else class="grid gap-4 lg:grid-cols-2">
        <DashboardWidgetCard
          v-for="(w, index) in items"
          :key="w.id"
          :query="queryById.get(w.queryId) ?? null"
          :state="states[w.id] ?? null"
          editable
          :class="w.span === 2 ? 'lg:col-span-2' : ''"
        >
          <template #footer>
            <div class="flex flex-wrap items-center gap-2">
              <USelect
                :model-value="w.tab ?? '__none__'"
                :items="tabOptions"
                aria-label="Widget tab"
                class="w-36"
                @update:model-value="setWidgetTab(w, String($event))"
              />
              <USelect
                :model-value="w.section ?? '__none__'"
                :items="sectionOptions"
                aria-label="Widget section"
                class="w-40"
                @update:model-value="setWidgetSection(w, String($event))"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-columns-3"
                :label="w.span === 2 ? 'Make half width' : 'Make full width'"
                @click="toggleSpan(w)"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-arrow-up"
                aria-label="Move widget up"
                :disabled="index === 0"
                @click="moveWidget(w.id, -1)"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-arrow-down"
                aria-label="Move widget down"
                :disabled="index === items.length - 1"
                @click="moveWidget(w.id, 1)"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-pencil"
                label="Edit question"
                :to="`/builder?edit=${w.queryId}`"
              />
              <UButton
                class="ml-auto"
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                label="Remove"
                @click="removeWidget(w.id)"
              />
            </div>
          </template>
        </DashboardWidgetCard>
      </div>
    </template>
  </div>
</template>
