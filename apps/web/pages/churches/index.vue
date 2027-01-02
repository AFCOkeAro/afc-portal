<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { BranchSummary, BscSummary, ZoneSummary } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Merged Churches surface (AFC-672).
 *
 * One menu for zones + branches + Bible Study Centres + Conference Centres
 * with kind tabs (All/Zones/Branches/BSC/Conference), the shared
 * PageFilterBar (area > zone > branch cascade), text search, a list/map
 * toggle, and per-pin tooltips with contact details.
 *
 * Scope: each kind fetches its own list endpoint under its own read grant
 * (branches/zones/bible_study_centres + scopeFilter, fail-closed). A 403 on
 * one kind degrades that kind with a named warning; sibling kinds still
 * render (dashboard AFC-564 precedent). No new collections.
 *
 * HQ rule (user-confirmed): Area HQ = the Oke Aro branch (code OKE-ARO).
 * Zonal HQ has no designated-flag column in the schema, so zones plot at
 * their own geo when present and otherwise sit in the data-quality strip
 * with "No HQ designated" — coordinates are never invented, and rows
 * without coordinates are never plotted at 0,0.
 *
 * Map: a client-only Leaflet map with OpenStreetMap tiles and designed
 * popups. Pin coordinates only; no member/child data is sent to the tile
 * provider. A click-to-open detail card keeps the row reachable without the
 * map.
 */

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()

type Kind = 'all' | 'zones' | 'branches' | 'bscs' | 'conference'
const KIND_TABS = [
  { label: 'All', value: 'all', icon: 'i-lucide-layers' },
  { label: 'Zones', value: 'zones', icon: 'i-lucide-map' },
  { label: 'Branches', value: 'branches', icon: 'i-lucide-church' },
  { label: 'BSC', value: 'bscs', icon: 'i-lucide-book-open' },
  { label: 'Conference', value: 'conference', icon: 'i-lucide-tent' },
] as const

/** Minimal Conference Centre row (mirrors ConferenceCentreSummary). */
interface ConfSummary {
  id: string
  name: string
  code: string
  zone: string | null
  branch: string | null
  status: string
  geo_lat?: number | null
  geo_lng?: number | null
  address?: string | null
  location?: string | null
  leader?: string | null
  leader_name?: string | null
}

const kind = ref<Kind>(
  route.query.kind === 'zones' ||
    route.query.kind === 'branches' ||
    route.query.kind === 'bscs' ||
    route.query.kind === 'conference'
    ? (route.query.kind as Kind)
    : 'all',
)
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
/** Shared page scope (area > zone > branch); the server narrows each list. */
const pageScope = ref({
  area: typeof route.query.area === 'string' ? route.query.area : '',
  zone: typeof route.query.zone === 'string' ? route.query.zone : '',
  branch: typeof route.query.branch === 'string' ? route.query.branch : '',
})
const selectedId = ref<string | null>(null)

watch(
  [
    kind,
    search,
    () => pageScope.value.area,
    () => pageScope.value.zone,
    () => pageScope.value.branch,
  ],
  () => {
    router.replace({
      query: {
        ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
        ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
        ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
        ...(kind.value !== 'all' ? { kind: kind.value } : {}),
        ...(search.value ? { search: search.value } : {}),
      },
    })
  },
)

const canBranches = computed(() => permissions.can(COLLECTIONS.branches, 'read'))
const canZones = computed(() => permissions.can(COLLECTIONS.zones, 'read'))
const canBscs = computed(() => permissions.can(COLLECTIONS.bibleStudyCentres, 'read'))
const canConf = computed(() => permissions.can(COLLECTIONS.conferenceCentres, 'read'))
const kindAvailable = computed<Record<Kind, boolean>>(() => ({
  all: true,
  zones: canZones.value,
  branches: canBranches.value,
  bscs: canBscs.value,
  conference: canConf.value,
}))

const scopeQuery = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))
const {
  data: branchRows,
  error: branchError,
  pending: branchPending,
} = await useAsyncData(
  'churches-branches',
  () =>
    canBranches.value
      ? api.get<BranchSummary[]>('/api/branches', {
          query: { area: scopeQuery.value.area, zone: scopeQuery.value.zone },
        })
      : Promise.resolve([] as BranchSummary[]),
  { watch: [scopeQuery] },
)
const {
  data: zoneRows,
  error: zoneError,
  pending: zonePending,
} = await useAsyncData(
  'churches-zones',
  () =>
    canZones.value
      ? api.get<ZoneSummary[]>('/api/zones', { query: { area: scopeQuery.value.area } })
      : Promise.resolve([] as ZoneSummary[]),
  { watch: [scopeQuery] },
)
const {
  data: bscRows,
  error: bscError,
  pending: bscPending,
} = await useAsyncData(
  'churches-bscs',
  () =>
    canBscs.value
      ? api.get<BscSummary[]>('/api/bscs', {
          query: { zone: scopeQuery.value.zone, branch: scopeQuery.value.branch },
        })
      : Promise.resolve([] as BscSummary[]),
  { watch: [scopeQuery] },
)
const {
  data: confRows,
  error: confError,
  pending: confPending,
} = await useAsyncData(
  'churches-conference',
  () =>
    canConf.value
      ? api.get<ConfSummary[]>('/api/conference-centres', {
          query: { zone: scopeQuery.value.zone, branch: scopeQuery.value.branch },
        })
      : Promise.resolve([] as ConfSummary[]),
  { watch: [scopeQuery] },
)

const pending = computed(
  () => branchPending.value || zonePending.value || bscPending.value || confPending.value,
)

interface ChurchPin {
  id: string
  kind: Exclude<Kind, 'all'>
  kindLabel: string
  name: string
  code: string
  address: string | null
  contact: string | null
  leader: string | null
  lat: number | null
  lng: number | null
  href: string
  isAreaHq: boolean
  isZonalHq: boolean
  scopeBranch: string | null
  scopeZone: string | null
  scopeArea: string | null
}

function toNum(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = typeof value === 'string' ? Number(value) : (value as number)
  return Number.isFinite(n) ? n : null
}

function contactOf(phone?: string | null, email?: string | null): string | null {
  const parts = [phone, email].filter(Boolean) as string[]
  return parts.length > 0 ? parts.join(' · ') : null
}

const pins = computed<ChurchPin[]>(() => {
  const list: ChurchPin[] = []
  for (const b of branchRows.value ?? []) {
    const isAreaHq = b.headquarters_type === 'area' || b.code?.toUpperCase() === 'OKE-ARO'
    const isZonalHq = !isAreaHq && b.headquarters_type === 'zone'
    list.push({
      id: `branch:${b.id}`,
      kind: 'branches',
      kindLabel: isAreaHq ? 'Area HQ' : isZonalHq ? 'Zonal HQ' : 'Branch',
      name: b.name,
      code: b.code,
      address: b.address ?? ([b.city, b.state].filter(Boolean).join(', ') || null),
      contact: contactOf(b.phone, b.email),
      leader: b.pastor_name ?? b.pastor ?? null,
      lat: toNum(b.geo_lat),
      lng: toNum(b.geo_lng),
      href: `/branches/${b.id}`,
      isAreaHq,
      isZonalHq,
      scopeBranch: b.id,
      scopeZone: b.zone ?? null,
      scopeArea: b.area ?? null,
    })
  }
  for (const z of zoneRows.value ?? []) {
    list.push({
      id: `zone:${z.id}`,
      kind: 'zones',
      // No HQ-flag column exists: a zone with its own geo plots as the
      // zonal marker; without geo it is data-quality, never invented.
      kindLabel: z.geo_lat != null && z.geo_lng != null ? 'Zonal HQ' : 'Zone',
      name: z.name,
      code: z.code,
      address: z.address ?? null,
      contact: null,
      leader: z.leader_name ?? z.leader ?? null,
      lat: toNum(z.geo_lat),
      lng: toNum(z.geo_lng),
      href: `/zones/${z.id}`,
      isAreaHq: false,
      isZonalHq: false,
      scopeBranch: null,
      scopeZone: z.id,
      scopeArea: z.area ?? null,
    })
  }
  for (const c of bscRows.value ?? []) {
    list.push({
      id: `bsc:${c.id}`,
      kind: 'bscs',
      kindLabel: 'BSC',
      name: c.name,
      code: c.code,
      address: c.address ?? c.location ?? null,
      contact: null,
      leader: c.leader_name ?? c.leader ?? null,
      lat: toNum(c.geo_lat),
      lng: toNum(c.geo_lng),
      href: `/bscs/${c.id}`,
      isAreaHq: false,
      isZonalHq: false,
      scopeBranch: c.parent_branch,
      scopeZone: c.zone,
      scopeArea: zoneAreaById.value.get(c.zone ?? '') ?? null,
    })
  }
  // Conference centres repeat per branch row (30 rows / 11 centres):
  // list each centre once, preferring the row anchored at its own branch.
  const confByName = new Map<string, ConfSummary>()
  for (const c of confRows.value ?? []) {
    const existing = confByName.get(c.name)
    if (!existing) {
      confByName.set(c.name, c)
    } else {
      const branchName = (row: ConfSummary) =>
        (branchRows.value ?? []).find((b) => b.id === row.branch)?.name ?? ''
      if (branchName(c) === c.name && branchName(existing) !== c.name) {
        confByName.set(c.name, c)
      }
    }
  }
  for (const c of confByName.values()) {
    list.push({
      id: `conference:${c.id}`,
      kind: 'conference',
      kindLabel: 'Conference',
      name: c.name,
      code: c.code,
      address: c.address ?? null,
      contact: null,
      leader: c.leader_name ?? c.leader ?? null,
      lat: toNum(c.geo_lat),
      lng: toNum(c.geo_lng),
      href: `/conference-centres/${c.id}`,
      isAreaHq: false,
      isZonalHq: false,
      scopeBranch: c.branch,
      scopeZone: c.zone,
      scopeArea: zoneAreaById.value.get(c.zone ?? '') ?? null,
    })
  }
  return list
})

/** Zone -> area map so BSC/conference pins follow an area pick client-side. */
const zoneAreaById = computed(
  () => new Map((zoneRows.value ?? []).map((z) => [z.id, z.area])),
)
/** Picked branch's zone, so a branch pick keeps its parent zone pin. */
const pickedBranchZone = computed(
  () =>
    (branchRows.value ?? []).find((b) => b.id === pageScope.value.branch)?.zone ?? null,
)

function kindCount(value: Kind): number {
  return value === 'all'
    ? pins.value.length
    : pins.value.filter((pin: ChurchPin) => pin.kind === value).length
}

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()
  const { area, zone, branch } = pageScope.value
  return pins.value.filter((pin: ChurchPin) => {
    if (kind.value !== 'all' && pin.kind !== kind.value) return false
    // The lists arrive server-narrowed; these client predicates cover the
    // joins the tables cannot express (BSC/conference have no area column,
    // zones have no branch column) so every kind follows every pick.
    if (branch && pin.scopeBranch !== branch) {
      if (!(pin.kind === 'zones' && pin.scopeZone === pickedBranchZone.value))
        return false
    }
    if (zone && pin.scopeZone !== zone) return false
    if (area && pin.scopeArea !== area) return false
    if (!term) return true
    return [pin.name, pin.code, pin.address, pin.kindLabel]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(term))
  })
})

const plottable = computed(() =>
  filtered.value.filter((p: ChurchPin) => p.lat !== null && p.lng !== null),
)
const missingGeo = computed(() =>
  filtered.value.filter((p: ChurchPin) => p.lat === null || p.lng === null),
)

const selected = computed(
  () => filtered.value.find((p: ChurchPin) => p.id === selectedId.value) ?? null,
)

const kindWarnings = computed(() => {
  const warnings: Array<{ kind: string; message: string }> = []
  if (!canZones.value)
    warnings.push({ kind: 'Zones', message: 'No zones read grant for this account.' })
  else if (zoneError.value)
    warnings.push({ kind: 'Zones', message: zoneError.value.message })
  if (!canBranches.value)
    warnings.push({
      kind: 'Branches',
      message: 'No branches read grant for this account.',
    })
  else if (branchError.value)
    warnings.push({ kind: 'Branches', message: branchError.value.message })
  if (!canBscs.value)
    warnings.push({ kind: 'BSC', message: 'No BSC read grant for this account.' })
  else if (bscError.value) warnings.push({ kind: 'BSC', message: bscError.value.message })
  if (!canConf.value)
    warnings.push({
      kind: 'Conference',
      message: 'No conference centre read grant for this account.',
    })
  else if (confError.value)
    warnings.push({ kind: 'Conference', message: confError.value.message })
  return warnings
})

const stripItems = computed(() => [
  {
    label: 'Shown',
    value: filtered.value.length,
    to: null,
    hint: 'Matches kind + search',
  },
  {
    label: 'On map',
    value: plottable.value.length,
    to: null,
    hint: 'Rows with coordinates',
  },
  {
    label: 'Missing geo',
    value: missingGeo.value.length,
    to: null,
    hint: 'In the data-quality strip below',
  },
])

function pinColor(pin: ChurchPin): string {
  if (pin.isAreaHq) return '#b45309'
  if (pin.isZonalHq || pin.kind === 'zones') return '#1d4ed8'
  if (pin.kind === 'branches') return '#15803d'
  if (pin.kind === 'conference') return '#0d9488'
  return '#7e22ce'
}

function clearFilters(): void {
  kind.value = 'all'
  search.value = ''
  pageScope.value = { area: '', zone: '', branch: '' }
  selectedId.value = null
}
</script>

<template>
  <div>
    <PageHeader
      title="Churches"
      description="Zones, branches, Bible Study Centres and Conference Centres in one place. Oke Aro is the Area and zonal headquarters; zonal HQ branches are marked on the map. Rows without coordinates are listed in the table below — never plotted at 0,0."
    />
    <SectionHubTabs group="office" active="/churches" />

    <DashboardStrip :items="stripItems" />

    <UAlert
      v-for="warning in kindWarnings"
      :key="warning.kind"
      class="mt-3"
      color="warning"
      variant="subtle"
      :title="`${warning.kind} unavailable`"
      :description="warning.message"
    />

    <div id="coordinate-completion" class="scroll-mt-28">
      <CoordinateCompletionTool />
    </div>

    <UCard class="mt-4">
      <PageFilterBar v-model:scope="pageScope" class="mb-1" />
      <nav
        aria-label="Church profile sections"
        class="mb-3 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
      >
        <UButton
          v-for="tab in KIND_TABS"
          :key="tab.value"
          size="sm"
          :icon="tab.icon"
          :variant="kind === tab.value ? 'soft' : 'ghost'"
          :color="kind === tab.value ? 'primary' : 'neutral'"
          :label="`${tab.label} (${kindCount(tab.value)})`"
          :disabled="!kindAvailable[tab.value]"
          :aria-pressed="kind === tab.value"
          @click="kind = tab.value"
        />
      </nav>
      <div class="flex flex-col gap-3 md:flex-row md:items-end">
        <div class="w-full md:flex-1">
          <label for="churches-search" class="mb-1 block text-sm font-medium"
            >Search</label
          >
          <UInput
            id="churches-search"
            v-model="search"
            icon="i-lucide-search"
            placeholder="Search name, code or address"
            aria-label="Search churches"
          />
        </div>
        <div>
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-x"
            label="Clear"
            aria-label="Clear all filters"
            @click="clearFilters"
          />
        </div>
      </div>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="mt-8 flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <EmptyState
        v-else-if="filtered.length === 0"
        title="No churches match this filter"
        description="Try another kind, zone or search term."
      >
        <template #actions>
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            label="Clear filters"
            @click="clearFilters"
          />
        </template>
      </EmptyState>

      <template v-else>
        <div class="mt-4">
          <div
            class="mb-2 flex flex-wrap gap-4 text-xs text-gray-600 dark:text-gray-300"
            aria-label="Map legend"
          >
            <span class="inline-flex items-center gap-1"
              ><span
                class="inline-block size-3 rounded-full"
                style="background-color: #b45309"
              />
              Area HQ (Oke Aro)</span
            >
            <span class="inline-flex items-center gap-1"
              ><span
                class="inline-block size-3 rounded-full"
                style="background-color: #1d4ed8"
              />
              Zonal HQ</span
            >
            <span class="inline-flex items-center gap-1"
              ><span
                class="inline-block size-3 rounded-full"
                style="background-color: #15803d"
              />
              Branch</span
            >
            <span class="inline-flex items-center gap-1"
              ><span
                class="inline-block size-3 rounded-full"
                style="background-color: #7e22ce"
              />
              BSC</span
            >
            <span class="inline-flex items-center gap-1"
              ><span
                class="inline-block size-3 rounded-full"
                style="background-color: #0d9488"
              />
              Conference</span
            >
          </div>
          <UAlert
            v-if="missingGeo.length > 0"
            class="mb-3"
            color="neutral"
            variant="subtle"
            :title="`${missingGeo.length} ${missingGeo.length === 1 ? 'row has' : 'rows have'} no coordinates`"
            description="These rows are listed in the table below but are not plotted at 0,0. Zones without coordinates have no HQ designated — coordinates are not invented."
          />
          <ChurchMap
            v-if="plottable.length > 0"
            :pins="plottable"
            :selected-id="selectedId"
            @select="selectedId = selectedId === $event ? null : $event"
          />
          <EmptyState
            v-else
            title="No plottable churches match this filter"
            description="Rows without coordinates are shown in the table below."
          />
          <UCard v-if="selected" class="mt-3">
            <template #header>
              <div class="flex items-center justify-between">
                <h2 class="text-base font-semibold">
                  {{ selected.name }} · {{ selected.kindLabel }}
                </h2>
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-x"
                  label="Close"
                  @click="selectedId = null"
                />
              </div>
            </template>
            <dl class="grid gap-1 text-sm">
              <div class="flex gap-2">
                <dt class="text-gray-500">Code</dt>
                <dd>{{ selected.code }}</dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-gray-500">Address</dt>
                <dd>{{ selected.address ?? 'No address on file' }}</dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-gray-500">Contact</dt>
                <dd>{{ selected.contact ?? 'No contact on file' }}</dd>
              </div>
            </dl>
            <NuxtLink
              :to="selected.href"
              class="mt-3 inline-block text-sm text-primary-600 underline hover:text-primary-700"
            >
              Open {{ selected.kindLabel.toLowerCase() }} record
            </NuxtLink>
          </UCard>
        </div>
      </template>
    </UCard>

    <UCard v-if="!pending && !error && filtered.length > 0" class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Churches list</h2>
          <span class="text-xs text-gray-500 dark:text-gray-400">
            {{ filtered.length }} {{ filtered.length === 1 ? 'row' : 'rows' }}
          </span>
        </div>
      </template>
      <div class="overflow-x-auto">
        <table
          v-table-standard
          class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
        >
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th class="px-3 py-2 font-medium">Name</th>
              <th class="px-3 py-2 font-medium">Kind</th>
              <th class="px-3 py-2 font-medium">Code</th>
              <th class="px-3 py-2 font-medium">Address</th>
              <th class="px-3 py-2 font-medium">Contact</th>
              <th class="px-3 py-2 font-medium">Leader</th>
              <th class="px-3 py-2 font-medium"><span class="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="pin in filtered"
              :key="pin.id"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td class="px-3 py-2">
                <NuxtLink
                  :to="pin.href"
                  class="inline-flex items-center gap-2 font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                >
                  <span
                    class="inline-block size-2.5 shrink-0 rounded-full"
                    :style="{ backgroundColor: pinColor(pin) }"
                    aria-hidden="true"
                  />
                  {{ pin.name }}
                </NuxtLink>
              </td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                {{ pin.kindLabel }}
              </td>
              <td class="px-3 py-2 font-mono text-xs text-gray-600 dark:text-gray-300">
                {{ pin.code }}
              </td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                {{ pin.address ?? '—' }}
              </td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                {{ pin.contact ?? '—' }}
              </td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                {{ pin.leader ?? '—' }}
              </td>
              <td class="px-3 py-2 text-right">
                <UButton
                  :to="pin.href"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-arrow-right"
                  aria-label="Open church record"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
