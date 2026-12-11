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
  }>(),
  { time: null, showTime: false },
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
}

async function loadList(path: string): Promise<NamedRow[]> {
  try {
    const rows = await api.get<NamedRow[] | { data: NamedRow[] }>(path)
    const list = Array.isArray(rows) ? rows : (rows?.data ?? [])
    return list.filter(
      (row): row is NamedRow =>
        !!row && typeof row === 'object' && 'id' in row && 'name' in row,
    )
  } catch {
    return []
  }
}

const { data: areasData } = await useAsyncData('pagefilter-areas', () =>
  loadList('/api/areas'),
)
const { data: zonesData } = await useAsyncData('pagefilter-zones', () =>
  loadList('/api/zones'),
)
const { data: branchesData } = await useAsyncData('pagefilter-branches', () =>
  loadList('/api/branches'),
)

const areas = computed(() => areasData.value ?? [])
const zones = computed(() => zonesData.value ?? [])
const branches = computed(() => branchesData.value ?? [])

function toOptions(rows: NamedRow[]): Array<{ label: string; value: string }> {
  return rows.map((row: NamedRow) => ({
    label: String(row.name ?? 'Unnamed'),
    value: String(row.id),
  }))
}

const zoneOptions = computed(() => {
  const list =
    props.scope.area === ''
      ? zones.value
      : zones.value.filter((row) => String(row.area ?? '') === props.scope.area)
  return [{ label: 'All zones', value: '' }, ...toOptions(list)]
})

const branchOptions = computed(() => {
  const list = branches.value.filter(
    (row) =>
      (props.scope.area === '' || String(row.area ?? '') === props.scope.area) &&
      (props.scope.zone === '' || String(row.zone ?? '') === props.scope.zone),
  )
  return [{ label: 'All branches', value: '' }, ...toOptions(list)]
})

const areaOptions = computed(() => [
  { label: 'All areas', value: '' },
  ...toOptions(areas.value),
])

function setScope(patch: Partial<PageScopeSelection>): void {
  emit('update:scope', { ...props.scope, ...patch })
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
          :model-value="scope.area"
          :items="areaOptions"
          class="w-full"
          aria-label="Filter by area"
          @update:model-value="
            setScope({ area: String($event ?? ''), zone: '', branch: '' })
          "
        />
      </UFormField>
      <UFormField label="Zone">
        <USelect
          :model-value="scope.zone"
          :items="zoneOptions"
          class="w-full"
          aria-label="Filter by zone"
          @update:model-value="setScope({ zone: String($event ?? ''), branch: '' })"
        />
      </UFormField>
      <UFormField label="Branch">
        <USelect
          :model-value="scope.branch"
          :items="branchOptions"
          class="w-full"
          aria-label="Filter by branch"
          @update:model-value="setScope({ branch: String($event ?? '') })"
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
