<script setup lang="ts">
/**
 * PageFilterBar — one shared page-level filter for every list and dashboard.
 *
 * Area → zone → branch cascade (picking a zone narrows branches; picking an
 * area narrows zones) plus a time window: this week / month / quarter / year
 * / custom range. Emits plain query-ready values so each page maps them to
 * its own API params; pages that do not take a given dimension simply do
 * not bind it. Options come from the staff-scoped registers, so nothing
 * outside the caller's scope is ever offered.
 */
import { useApi } from '~/composables/useApi'

export interface PageScopeSelection {
  area: string
  zone: string
  branch: string
  /** Optional dimensions (showCentres): '' = all. */
  bsc?: string
  centre?: string
}

export interface PageTimeSelection {
  preset: 'week' | 'month' | 'quarter' | 'year' | 'custom'
  from: string
  to: string
}

const props = withDefaults(
  defineProps<{
    scope: PageScopeSelection
    time?: PageTimeSelection | null
    showTime?: boolean
    /** Show Bible Study Centre + Conference Centre selects (board Dec 2026). */
    showCentres?: boolean
  }>(),
  { time: null, showTime: false, showCentres: false },
)

const emit = defineEmits<{
  'update:scope': [value: PageScopeSelection]
  'update:time': [value: PageTimeSelection]
}>()

const api = useApi()

interface NamedRow {
  id: unknown
  name: unknown
  zone?: unknown
  area?: unknown
  branch?: unknown
  parent_branch?: unknown
}

async function loadList<T>(path: string): Promise<T[]> {
  try {
    const rows = await api.get<T[] | { data: T[] }>(path)
    return Array.isArray(rows) ? rows : (rows?.data ?? [])
  } catch {
    return []
  }
}

const { data: areasData } = await useAsyncData('pagefilter-areas', () =>
  loadList<NamedRow>('/api/areas'),
)
const { data: zonesData } = await useAsyncData('pagefilter-zones', () =>
  loadList<NamedRow>('/api/zones'),
)
const { data: branchesData } = await useAsyncData('pagefilter-branches', () =>
  loadList<NamedRow>('/api/branches'),
)
const { data: bscsData } = await useAsyncData(
  'pagefilter-bscs',
  (): Promise<NamedRow[]> =>
    props.showCentres ? loadList<NamedRow>('/api/bscs') : Promise.resolve([]),
)
const { data: centresData } = await useAsyncData(
  'pagefilter-centres',
  (): Promise<NamedRow[]> =>
    props.showCentres
      ? loadList<NamedRow>('/api/conference-centres')
      : Promise.resolve([]),
)

const areas = computed(() => areasData.value ?? [])
const zones = computed(() => zonesData.value ?? [])
const branches = computed(() => branchesData.value ?? [])

const bscOptions = computed(() => [
  { label: 'All Bible Study Centres', value: ALL },
  ...toOptions(bscsData.value ?? []),
])
const centreRowByName = computed(() => {
  const byName = new Map<string, NamedRow>()
  const branchNameOf = (row: NamedRow): string => {
    if (!row.branch) return ''
    const branch = branches.value.find(
      (b: NamedRow) => String(b.id) === String(row.branch),
    )
    return branch ? String(branch.name ?? '') : ''
  }
  for (const row of centresData.value ?? []) {
    const name = String(row.name ?? '')
    const existing = byName.get(name)
    if (!existing) {
      byName.set(name, row)
    } else if (branchNameOf(row) === name && branchNameOf(existing) !== name) {
      byName.set(name, row)
    }
  }
  return byName
})
const centreOptions = computed(() => [
  { label: 'All Conference Centres', value: ALL },
  ...toOptions([...centreRowByName.value.values()]),
])

function toOptions(rows: NamedRow[]): Array<{ label: string; value: string }> {
  return [...rows]
    .sort((a: NamedRow, b: NamedRow) =>
      String(a.name ?? '').localeCompare(String(b.name ?? '')),
    )
    .map((row) => ({
      label: String(row.name ?? 'Unnamed'),
      value: String(row.id),
    }))
}

// SSR guard: USelect renders a SelectItem per entry and Reka UI rejects
// empty-string values, so the "all" entries carry a non-empty sentinel here
// and the emit boundary translates it back to '' for the pages.
const ALL = '__all__'
const zoneOptions = computed(() => {
  const list: NamedRow[] =
    props.scope.area === ''
      ? zones.value
      : zones.value.filter((row: NamedRow) => String(row.area ?? '') === props.scope.area)
  return [{ label: 'All zones', value: ALL }, ...toOptions(list)]
})

const branchOptions = computed(() => {
  const list: NamedRow[] = branches.value.filter(
    (row: NamedRow) =>
      (props.scope.area === '' || String(row.area ?? '') === props.scope.area) &&
      (props.scope.zone === '' || String(row.zone ?? '') === props.scope.zone),
  )
  return [{ label: 'All branches', value: ALL }, ...toOptions(list)]
})

const areaOptions = computed(() => [
  { label: 'All areas', value: ALL },
  ...toOptions(areas.value),
])

function setScope(patch: Partial<PageScopeSelection>): void {
  emit('update:scope', { ...props.scope, ...patch })
}

function pickValue(value: unknown): string {
  return value === ALL ? '' : String(value ?? '')
}

function branchRowOf(id: string): NamedRow | undefined {
  return branches.value.find((row: NamedRow) => String(row.id) === id)
}

function zoneRowOf(id: string): NamedRow | undefined {
  return zones.value.find((row: NamedRow) => String(row.id) === id)
}

function pickArea(value: unknown): void {
  setScope({ area: pickValue(value), zone: '', branch: '', bsc: '', centre: '' })
}

function pickZone(value: unknown): void {
  setScope({ zone: pickValue(value), branch: '', bsc: '', centre: '' })
}

function pickBranch(value: unknown): void {
  setScope({ branch: pickValue(value), bsc: '', centre: '' })
}

function pickBsc(value: unknown): void {
  const id = pickValue(value)
  if (!id) {
    setScope({ bsc: '' })
    return
  }
  const row = (bscsData.value ?? []).find((r: NamedRow) => String(r.id) === id)
  const branchId = row?.parent_branch ? String(row.parent_branch) : ''
  const branch = branchId ? branchRowOf(branchId) : undefined
  setScope({
    bsc: id,
    centre: '',
    ...(branchId ? { branch: branchId } : {}),
    ...(branch?.zone ? { zone: String(branch.zone) } : {}),
    ...(branch?.area ? { area: String(branch.area) } : {}),
  })
}

function pickCentre(value: unknown): void {
  const id = pickValue(value)
  if (!id) {
    setScope({ centre: '' })
    return
  }
  const row = [...centreRowByName.value.values()].find(
    (r: NamedRow) => String(r.id) === id,
  )
  const branchId = row?.branch ? String(row.branch) : ''
  const branch = branchId ? branchRowOf(branchId) : undefined
  const zoneId = row?.zone ? String(row.zone) : branch?.zone ? String(branch.zone) : ''
  const zone = zoneId ? zoneRowOf(zoneId) : undefined
  const areaId = branch?.area ? String(branch.area) : zone?.area ? String(zone.area) : ''
  setScope({
    centre: id,
    bsc: '',
    ...(branchId ? { branch: branchId } : {}),
    ...(zoneId ? { zone: zoneId } : {}),
    ...(areaId ? { area: areaId } : {}),
  })
}

function scopeField(field: 'area' | 'zone' | 'branch' | 'bsc' | 'centre'): string {
  const value = props.scope[field] ?? ''
  return value === '' ? ALL : value
}

/** Prune child picks that fell out of scope when a parent changed. */
watch([() => props.scope.area, () => props.scope.zone], () => {
  const next = { ...props.scope }
  if (
    next.zone !== '' &&
    !zoneOptions.value.some((option: { value: string }) => option.value === next.zone)
  ) {
    next.zone = ''
  }
  if (
    next.branch !== '' &&
    !branchOptions.value.some((option: { value: string }) => option.value === next.branch)
  ) {
    next.branch = ''
  }
  if (next.zone !== props.scope.zone || next.branch !== props.scope.branch) {
    emit('update:scope', next)
  }
})

const PRESETS = [
  { label: 'This week', value: 'week' },
  { label: 'This month', value: 'month' },
  { label: 'This quarter', value: 'quarter' },
  { label: 'This year', value: 'year' },
  { label: 'Custom', value: 'custom' },
] as const

const presetOptions = computed(() =>
  PRESETS.map((preset: { label: string; value: string }) => ({
    label: preset.label,
    value: preset.value,
  })),
)

function setTime(patch: Partial<PageTimeSelection>): void {
  emit('update:time', {
    preset: props.time?.preset ?? 'month',
    from: props.time?.from ?? '',
    to: props.time?.to ?? '',
    ...patch,
  })
}
</script>

<template>
  <UCard class="mb-4">
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <UFormField label="Area">
        <USelect
          :model-value="scopeField('area')"
          :items="areaOptions"
          class="w-full"
          aria-label="Filter by area"
          @update:model-value="pickArea"
        />
      </UFormField>
      <UFormField label="Zone">
        <USelect
          :model-value="scopeField('zone')"
          :items="zoneOptions"
          class="w-full"
          aria-label="Filter by zone"
          @update:model-value="pickZone"
        />
      </UFormField>
      <UFormField label="Branch">
        <USelect
          :model-value="scopeField('branch')"
          :items="branchOptions"
          class="w-full"
          aria-label="Filter by branch"
          @update:model-value="pickBranch"
        />
      </UFormField>
      <UFormField v-if="showCentres" label="Conference Centre">
        <USelect
          :model-value="scopeField('centre')"
          :items="centreOptions"
          class="w-full"
          aria-label="Filter by Conference Centre"
          @update:model-value="pickCentre"
        />
      </UFormField>
      <UFormField v-if="showCentres" label="Bible Study Centre">
        <USelect
          :model-value="scopeField('bsc')"
          :items="bscOptions"
          class="w-full"
          aria-label="Filter by Bible Study Centre"
          @update:model-value="pickBsc"
        />
      </UFormField>
      <UFormField v-if="showTime" label="Period">
        <USelect
          :model-value="time?.preset ?? 'month'"
          :items="presetOptions"
          class="w-full"
          aria-label="Time period"
          @update:model-value="setTime({ preset: $event as PageTimeSelection['preset'] })"
        />
      </UFormField>
    </div>
    <div
      v-if="showTime && time?.preset === 'custom'"
      class="mt-3 grid gap-3 sm:grid-cols-2"
    >
      <UFormField label="From">
        <UInput
          :model-value="time?.from ?? ''"
          type="date"
          class="w-full"
          @update:model-value="setTime({ from: String($event ?? '') })"
        />
      </UFormField>
      <UFormField label="To">
        <UInput
          :model-value="time?.to ?? ''"
          type="date"
          class="w-full"
          @update:model-value="setTime({ to: String($event ?? '') })"
        />
      </UFormField>
    </div>
  </UCard>
</template>
