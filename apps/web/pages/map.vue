<script setup lang="ts">
import type { ApiRequestError } from '~/composables/useApi'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

interface MapNode {
  id: string
  kind: 'area' | 'zone' | 'branch' | 'bsc' | 'conference_centre' | 'household' | 'person'
  name: string
  code: string | null
  lat: number | null
  lng: number | null
  parentId: string | null
  href: string
  breadcrumb: string[]
}

interface MapPin {
  id: string
  kind:
    | 'branches'
    | 'zones'
    | 'bscs'
    | 'conference_centres'
    | 'areas'
    | 'households'
    | 'persons'
  kindLabel: string
  name: string
  code: string
  address: string | null
  contact: string | null
  leader: string | null
  lat: number
  lng: number
  href: string
  isAreaHq: boolean
  isZonalHq: boolean
}

const api = useApi()
const nodes = ref<MapNode[]>([])
const loading = ref(true)
const error = ref('')
const showLinks = ref(true)
const kinds = ref({
  area: true,
  zone: true,
  branch: true,
  bsc: true,
  conferenceCentre: true,
  household: true,
  person: true,
})
const selectedZones = ref<string[]>([])
const selectedBranches = ref<string[]>([])
const selectedBscs = ref<string[]>([])
const selectedAreas = ref<string[]>([])
const selectedCentres = ref<string[]>([])
const selectedHouseholds = ref<string[]>([])
const selectedPersons = ref<string[]>([])

const KIND_META: Record<MapNode['kind'], { label: string; pin: MapPin['kind'] }> = {
  area: { label: 'Area', pin: 'areas' },
  zone: { label: 'Zone', pin: 'zones' },
  branch: { label: 'Branch', pin: 'branches' },
  bsc: { label: 'BSC', pin: 'bscs' },
  conference_centre: { label: 'Conference Centre', pin: 'conference_centres' },
  household: { label: 'Household', pin: 'households' },
  person: { label: 'Person', pin: 'persons' },
}

/** A record needs real coordinates: null and (0, 0) are both missing data. */
function hasCoords(row: MapNode): boolean {
  return (
    row.lat !== null &&
    row.lng !== null &&
    !(Number(row.lat) === 0 && Number(row.lng) === 0)
  )
}

const nodeById = computed(() => new Map(nodes.value.map((row: MapNode) => [row.id, row])))

function ancestors(row: MapNode): MapNode[] {
  const chain: MapNode[] = []
  let parent = row.parentId ? nodeById.value.get(row.parentId) : undefined
  while (parent) {
    chain.push(parent)
    parent = parent.parentId ? nodeById.value.get(parent.parentId) : undefined
  }
  return chain
}

function zoneOf(row: MapNode): string | null {
  if (row.kind === 'zone') return row.id
  const zone = ancestors(row).find((item) => item.kind === 'zone')
  return zone?.id ?? null
}

function branchOf(row: MapNode): string | null {
  if (row.kind === 'branch') return row.id
  const branch = ancestors(row).find((item) => item.kind === 'branch')
  return branch?.id ?? null
}

const visibleNodes = computed(() =>
  nodes.value.filter((row: MapNode) => {
    if (row.kind === 'area' && !kinds.value.area) return false
    if (row.kind === 'zone' && !kinds.value.zone) return false
    if (row.kind === 'branch' && !kinds.value.branch) return false
    if (row.kind === 'bsc' && !kinds.value.bsc) return false
    if (row.kind === 'conference_centre' && !kinds.value.conferenceCentre) return false
    if (row.kind === 'household' && !kinds.value.household) return false
    if (row.kind === 'person' && !kinds.value.person) return false
    if (row.kind === 'area' && selectedAreas.value.length > 0)
      return selectedAreas.value.includes(row.id)
    if (
      selectedZones.value.length > 0 &&
      !selectedZones.value.includes(zoneOf(row) ?? '')
    )
      return false
    if (
      selectedBranches.value.length > 0 &&
      !selectedBranches.value.includes(branchOf(row) ?? '')
    )
      return false
    if (row.kind === 'bsc' && selectedBscs.value.length > 0)
      return selectedBscs.value.includes(row.id)
    if (row.kind === 'conference_centre' && selectedCentres.value.length > 0)
      return selectedCentres.value.includes(row.id)
    if (row.kind === 'household' && selectedHouseholds.value.length > 0)
      return selectedHouseholds.value.includes(row.id)
    if (row.kind === 'person') {
      if (selectedHouseholds.value.length > 0) {
        const household = ancestors(row).find((item) => item.kind === 'household')
        if (!household || !selectedHouseholds.value.includes(household.id)) return false
      }
      if (selectedPersons.value.length > 0 && !selectedPersons.value.includes(row.id))
        return false
    }
    return true
  }),
)

const zoneNameById = computed(() => {
  const map = new Map<string, string>()
  for (const n of nodes.value) if (n.kind === 'zone') map.set(n.id, n.name)
  return map
})
const areaNameById = computed(() => {
  const map = new Map<string, string>()
  for (const n of nodes.value) if (n.kind === 'area') map.set(n.id, n.name)
  return map
})

function zoneAreaOf(row: MapNode): { zone: string | null; area: string | null } {
  const chain = [row, ...ancestors(row)]
  const zone = chain.find((item) => item.kind === 'zone')
  const area = chain.find((item) => item.kind === 'area')
  return {
    zone: zone ? (zoneNameById.value.get(zone.id) ?? zone.name) : null,
    area: area ? (areaNameById.value.get(area.id) ?? area.name) : null,
  }
}

/** Pin name with hierarchy: branches read "Branch · Zone · Area". */
function pinName(row: MapNode): string {
  if (row.kind !== 'branch') return row.name
  const { zone, area } = zoneAreaOf(row)
  return [row.name, zone, area].filter(Boolean).join(' · ')
}

const pins = computed<MapPin[]>(() =>
  visibleNodes.value
    .filter((row: MapNode) => hasCoords(row))
    .map((row: MapNode) => ({
      id: row.id,
      kind: KIND_META[row.kind].pin,
      kindLabel: KIND_META[row.kind].label,
      name: pinName(row),
      code: row.code ?? '',
      address: row.kind === 'branch' ? zoneAreaAddress(row) : null,
      contact: null,
      leader: null,
      lat: Number(row.lat),
      lng: Number(row.lng),
      href: row.href,
      isAreaHq: false,
      isZonalHq: row.kind === 'zone',
    })),
)

/** Popup second line for branches: Zone · Area. */
function zoneAreaAddress(row: MapNode): string | null {
  const { zone, area } = zoneAreaOf(row)
  const line = [zone, area].filter(Boolean).join(' · ')
  return line === '' ? null : line
}

const SPINE_KINDS: ReadonlySet<MapNode['kind']> = new Set([
  'area',
  'zone',
  'branch',
  'bsc',
  'conference_centre',
])

/** One line per spine link only: households and people never draw lines, so
 *  the map reads Area -> zone -> branches -> BSC / Conference Centre. */
interface MapLink {
  from: { lat: number; lng: number }
  to: { lat: number; lng: number }
  parentName: string
  childName: string
  parentKind: string
  childKind: string
}

function shortKind(kind: MapNode['kind']): string {
  if (kind === 'conference_centre') return 'Conference centre'
  if (kind === 'bsc') return 'BSC'
  return kind[0]!.toUpperCase() + kind.slice(1)
}

function linkLabel(link: MapLink): string {
  return `${link.parentName} (${shortKind(link.parentKind as MapNode['kind'])}) → ${link.childName} (${shortKind(link.childKind as MapNode['kind'])})`
}

const links = computed(() => {
  const result: MapLink[] = []
  for (const row of visibleNodes.value) {
    if (!SPINE_KINDS.has(row.kind) || !hasCoords(row)) continue
    const parent = row.parentId ? nodeById.value.get(row.parentId) : undefined
    if (!parent || !SPINE_KINDS.has(parent.kind) || !hasCoords(parent)) continue
    result.push({
      from: { lat: Number(parent.lat), lng: Number(parent.lng) },
      to: { lat: Number(row.lat), lng: Number(row.lng) },
      parentName: parent.name,
      childName: row.name,
      parentKind: parent.kind,
      childKind: row.kind,
    })
  }
  return result
})

function options(kind: MapNode['kind']) {
  return nodes.value
    .filter((row: MapNode) => row.kind === kind)
    .map((row: MapNode) => ({
      label: row.code ? `${row.name} (${row.code})` : row.name,
      value: row.id,
    }))
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<{ data: { nodes: MapNode[] } }>('/api/map')
    nodes.value = response.data.nodes
  } catch (cause) {
    error.value = (cause as ApiRequestError).message ?? 'Could not load the map data.'
  } finally {
    loading.value = false
  }
}

function reset(): void {
  selectedZones.value = []
  selectedBranches.value = []
  selectedBscs.value = []
  selectedAreas.value = []
  selectedCentres.value = []
  selectedHouseholds.value = []
  selectedPersons.value = []
  kinds.value = {
    area: true,
    zone: true,
    branch: true,
    bsc: true,
    conferenceCentre: true,
    household: true,
    person: true,
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div>
    <PageHeader
      title="Map"
      description="Areas, zones, branches, BSCs, conference centres, households and people with the links between them."
    />
    <SectionHubTabs group="office" active="/map" />

    <UCard class="mt-4">
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <UFormField label="Areas">
          <USelectMenu
            v-model="selectedAreas"
            :items="options('area')"
            multiple
            searchable
            value-key="value"
            placeholder="All areas"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Zones">
          <USelectMenu
            v-model="selectedZones"
            :items="options('zone')"
            multiple
            searchable
            value-key="value"
            placeholder="All zones"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Branches">
          <USelectMenu
            v-model="selectedBranches"
            :items="options('branch')"
            multiple
            searchable
            value-key="value"
            placeholder="All branches"
            class="w-full"
          />
        </UFormField>
        <UFormField label="BSCs">
          <USelectMenu
            v-model="selectedBscs"
            :items="options('bsc')"
            multiple
            searchable
            value-key="value"
            placeholder="All BSCs"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Conference centres">
          <USelectMenu
            v-model="selectedCentres"
            :items="options('conference_centre')"
            multiple
            searchable
            value-key="value"
            placeholder="All centres"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Households">
          <USelectMenu
            v-model="selectedHouseholds"
            :items="options('household')"
            multiple
            searchable
            value-key="value"
            placeholder="All households"
            class="w-full"
          />
        </UFormField>
        <UFormField label="People">
          <USelectMenu
            v-model="selectedPersons"
            :items="options('person')"
            multiple
            searchable
            value-key="value"
            placeholder="All people"
            class="w-full"
          />
        </UFormField>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-3">
        <UCheckbox v-model="kinds.area" label="Areas" />
        <UCheckbox v-model="kinds.zone" label="Zones" />
        <UCheckbox v-model="kinds.branch" label="Branches" />
        <UCheckbox v-model="kinds.bsc" label="BSCs" />
        <UCheckbox v-model="kinds.conferenceCentre" label="Conference centres" />
        <UCheckbox v-model="kinds.household" label="Households" />
        <UCheckbox v-model="kinds.person" label="People" />
        <UCheckbox v-model="showLinks" label="Show connection lines" />
        <UButton
          class="ml-auto"
          color="neutral"
          variant="ghost"
          label="Reset"
          @click="reset()"
        />
      </div>
    </UCard>

    <UAlert
      v-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      title="Could not load the map"
      :description="error"
    />

    <UCard class="mt-4">
      <div
        class="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300"
        aria-label="Map legend"
      >
        <span class="inline-flex items-center gap-1"
          ><span
            class="inline-block size-3 rounded-full"
            style="background-color: #b45309"
          />
          Area</span
        >
        <span class="inline-flex items-center gap-1"
          ><span
            class="inline-block size-3 rounded-full"
            style="background-color: #1d4ed8"
          />
          Zone</span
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
            style="background-color: #0d9488"
          />
          Conference centre</span
        >
        <span class="inline-flex items-center gap-1"
          ><span
            class="inline-block size-3 rounded-full"
            style="background-color: #7e22ce"
          />
          Bible Study Centre</span
        >
        <span class="inline-flex items-center gap-1"
          ><span
            class="inline-block size-3 rounded-full"
            style="background-color: #0f766e"
          />
          Family (household)</span
        >
        <span class="inline-flex items-center gap-1"
          ><span
            class="inline-block size-3 rounded-full"
            style="background-color: #b91c1c"
          />
          Person</span
        >
      </div>
      <div class="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <div>
          <div
            v-if="loading"
            role="status"
            aria-live="polite"
            aria-label="Loading"
            class="flex justify-center py-16"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-gray-400"
            />
          </div>
          <ChurchMap v-else :pins="pins" :links="links" :show-links="showLinks" />
          <p v-if="!loading && pins.length === 0" class="mt-3 text-sm text-gray-500">
            No mapped records match these filters. Records without coordinates stay in the
            list on the right.
          </p>
        </div>

        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-base font-semibold">Connections</h2>
              <UBadge color="neutral" variant="subtle">{{ visibleNodes.length }}</UBadge>
            </div>
          </template>
          <ul class="max-h-[520px] space-y-2 overflow-y-auto text-sm">
            <li
              v-for="row in links"
              :key="`${row.from.lat},${row.from.lng}-${row.to.lat},${row.to.lng}`"
              class="rounded-lg border border-gray-100 p-2 dark:border-gray-800"
            >
              <p class="font-medium">
                {{ linkLabel(row) }}
              </p>
              <p class="mt-1 text-xs text-gray-500">
                {{ row.from.lat.toFixed(4) }}, {{ row.from.lng.toFixed(4) }} →
                {{ row.to.lat.toFixed(4) }}, {{ row.to.lng.toFixed(4) }}
              </p>
            </li>
          </ul>
          <p v-if="!loading && links.length === 0" class="mt-3 text-sm text-gray-500">
            No parent-child links among the records on the map. Untick Households/People
            or add coordinates to see the hierarchy lines.
          </p>
        </UCard>
      </div>
    </UCard>
  </div>
</template>
