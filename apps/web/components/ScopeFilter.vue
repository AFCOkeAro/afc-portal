<script setup lang="ts">
/**
 * Dashboard scope filter (area → zone → branch → BSC / conference centre).
 *
 * Multi-selects that cascade downwards: picking zones narrows the branches,
 * picking branches narrows centres and halls. Clearing a parent prunes child
 * picks that are no longer reachable, so the emitted scope never names an
 * orphan. Lists come from the staff-scoped endpoints, so options never leak
 * outside the caller's own scope.
 */
export interface ScopeSelection {
  areas: string[]
  zones: string[]
  branches: string[]
  bscs: string[]
  centres: string[]
}

const props = defineProps<{
  modelValue: ScopeSelection
}>()

const emit = defineEmits<{
  'update:modelValue': [value: ScopeSelection]
}>()

const api = useApi()

interface AreaRow {
  id: string
  name: string
}
interface ZoneRow {
  id: string
  name: string
  area: string | null
}
interface BranchRow {
  id: string
  name: string
  zone: string | null
  area: string | null
}
interface BscRow {
  id: string
  name: string
  parent_branch: string | null
  zone: string | null
}
interface CentreRow {
  id: string
  name: string
  branch: string | null
  zone: string | null
}

async function loadList<T>(path: string): Promise<T[]> {
  try {
    const rows = await api.get<T[] | { data: T[] }>(path)
    return Array.isArray(rows) ? rows : (rows?.data ?? [])
  } catch {
    return []
  }
}

const { data: areasData } = await useAsyncData('scope-areas', () =>
  loadList<AreaRow>('/api/areas'),
)
const { data: zonesData } = await useAsyncData('scope-zones', () =>
  loadList<ZoneRow>('/api/zones'),
)
const { data: branchesData } = await useAsyncData('scope-branches', () =>
  loadList<BranchRow>('/api/branches'),
)
const { data: bscsData } = await useAsyncData('scope-bscs', () =>
  loadList<BscRow>('/api/bscs'),
)
const { data: centresData } = await useAsyncData('scope-centres', () =>
  loadList<CentreRow>('/api/conference-centres'),
)

const areas = computed(() => areasData.value ?? [])
const zones = computed(() => zonesData.value ?? [])
const branches = computed(() => branchesData.value ?? [])
const bscs = computed(() => bscsData.value ?? [])
const centres = computed(() => centresData.value ?? [])

function toOptions(
  rows: Array<{ id: unknown; name: unknown }>,
): Array<{ label: string; value: string }> {
  return rows.map((row: { id: unknown; name: unknown }) => ({
    label: String(row.name ?? 'Unnamed'),
    value: String(row.id),
  }))
}

const zoneOptions = computed(() => {
  const scope = props.modelValue
  const rows =
    scope.areas.length === 0
      ? zones.value
      : zones.value.filter(
          (row: ZoneRow) => row.area && scope.areas.includes(String(row.area)),
        )
  return toOptions(rows)
})

const branchOptions = computed(() => {
  const scope = props.modelValue
  return toOptions(
    branches.value.filter(
      (row: BranchRow) =>
        (scope.areas.length === 0 ||
          (row.area && scope.areas.includes(String(row.area)))) &&
        (scope.zones.length === 0 ||
          (row.zone && scope.zones.includes(String(row.zone)))),
    ),
  )
})

const bscOptions = computed(() => {
  const scope = props.modelValue
  return toOptions(
    bscs.value.filter(
      (row: BscRow) =>
        (scope.zones.length === 0 ||
          (row.zone && scope.zones.includes(String(row.zone)))) &&
        (scope.branches.length === 0 ||
          (row.parent_branch && scope.branches.includes(String(row.parent_branch)))),
    ),
  )
})

const centreOptions = computed(() => {
  const scope = props.modelValue
  return toOptions(
    centres.value.filter(
      (row: CentreRow) =>
        (scope.zones.length === 0 ||
          (row.zone && scope.zones.includes(String(row.zone)))) &&
        (scope.branches.length === 0 ||
          (row.branch && scope.branches.includes(String(row.branch)))),
    ),
  )
})

function setPatch(patch: Partial<ScopeSelection>): void {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}

/** Drop child picks that fell out of scope when a parent changed. */
function prune(ids: string[], options: Array<{ value: string }>): string[] {
  const visible = new Set(options.map((option: { value: string }) => option.value))
  return ids.filter((id: string) => visible.has(id))
}

watch(zoneOptions, (options: Array<{ label: string; value: string }>) => {
  const kept = prune(props.modelValue.zones, options)
  if (kept.length !== props.modelValue.zones.length) setPatch({ zones: kept })
})
watch(branchOptions, (options: Array<{ label: string; value: string }>) => {
  const kept = prune(props.modelValue.branches, options)
  if (kept.length !== props.modelValue.branches.length) setPatch({ branches: kept })
})
watch(bscOptions, (options: Array<{ label: string; value: string }>) => {
  const kept = prune(props.modelValue.bscs, options)
  if (kept.length !== props.modelValue.bscs.length) setPatch({ bscs: kept })
})
watch(centreOptions, (options: Array<{ label: string; value: string }>) => {
  const kept = prune(props.modelValue.centres, options)
  if (kept.length !== props.modelValue.centres.length) setPatch({ centres: kept })
})

const hasSelection = computed(
  () =>
    props.modelValue.areas.length > 0 ||
    props.modelValue.zones.length > 0 ||
    props.modelValue.branches.length > 0 ||
    props.modelValue.bscs.length > 0 ||
    props.modelValue.centres.length > 0,
)

function clear(): void {
  emit('update:modelValue', { areas: [], zones: [], branches: [], bscs: [], centres: [] })
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-sm font-semibold">Scope</h2>
        <UButton
          v-if="hasSelection"
          size="xs"
          color="neutral"
          variant="ghost"
          label="Clear"
          @click="clear()"
        />
      </div>
      <p class="mt-1 text-xs text-gray-500">
        Narrow the map and recent lists below. Picking a zone narrows branches; picking
        branches narrows halls and centres.
      </p>
    </template>
    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <EntitySelect
        :model-value="modelValue.areas"
        :items="toOptions(areas)"
        multiple
        placeholder="All areas"
        aria-label="Filter by area"
        class="w-full"
        @update:model-value="setPatch({ areas: ($event as string[] | undefined) ?? [] })"
      />
      <EntitySelect
        :model-value="modelValue.zones"
        :items="zoneOptions"
        multiple
        placeholder="All zones"
        aria-label="Filter by zone"
        class="w-full"
        @update:model-value="setPatch({ zones: ($event as string[] | undefined) ?? [] })"
      />
      <EntitySelect
        :model-value="modelValue.branches"
        :items="branchOptions"
        multiple
        placeholder="All branches"
        aria-label="Filter by branch"
        class="w-full"
        @update:model-value="
          setPatch({ branches: ($event as string[] | undefined) ?? [] })
        "
      />
      <EntitySelect
        :model-value="modelValue.bscs"
        :items="bscOptions"
        multiple
        placeholder="All Bible study centres"
        aria-label="Filter by Bible study centre"
        class="w-full"
        @update:model-value="setPatch({ bscs: ($event as string[] | undefined) ?? [] })"
      />
      <EntitySelect
        :model-value="modelValue.centres"
        :items="centreOptions"
        multiple
        placeholder="All conference centres"
        aria-label="Filter by conference centre"
        class="w-full"
        @update:model-value="
          setPatch({ centres: ($event as string[] | undefined) ?? [] })
        "
      />
    </div>
  </UCard>
</template>
