<script setup lang="ts">
/**
 * People dashboard (hub tab 1 of 3): headline figures plus the map.
 *
 * Figures come from the same scoped summary as the people list; the map
 * reuses the /api/map nodes but only plots households and people pins, so
 * the dashboard answers "where is everyone" without the area/zone clutter
 * of the full map page.
 */
import ChurchMap from '~/components/ChurchMap.vue'
import PeopleHubTabs from '~/components/PeopleHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface PeopleSummary {
  total: number
  active: number
  inactive: number
  gender: { male: number; female: number; not_recorded: number }
  family: { households: number; avg_members: number; unlinked_people: number }
}

interface MapNode {
  id: string
  kind: 'area' | 'zone' | 'branch' | 'bsc' | 'household' | 'person'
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
  kind: 'households' | 'persons'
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

const { data: summaryData } = await useAsyncData('people-hub-summary', () =>
  api.get<{ data: PeopleSummary }>('/api/people/summary'),
)
const summary = computed(() => summaryData.value?.data ?? null)

const nodes = ref<MapNode[]>([])
const mapLoading = ref(true)
const mapError = ref('')
const showHouseholds = ref(true)
const showPersons = ref(true)

onMounted(async () => {
  try {
    const response = await api.get<{ data: { nodes: MapNode[] } }>('/api/map')
    nodes.value = response.data.nodes
  } catch (cause) {
    mapError.value =
      (cause as { message?: string }).message ?? 'Could not load the map data.'
  } finally {
    mapLoading.value = false
  }
})

const pins = computed<MapPin[]>(() =>
  nodes.value
    .filter(
      (row: MapNode) =>
        row.lat !== null &&
        row.lng !== null &&
        ((row.kind === 'household' && showHouseholds.value) ||
          (row.kind === 'person' && showPersons.value)),
    )
    .map((row: MapNode) => ({
      id: row.id,
      kind: row.kind === 'household' ? 'households' : 'persons',
      kindLabel: row.kind === 'household' ? 'Household' : 'Person',
      name: row.name,
      code: row.code ?? '',
      address: null,
      contact: null,
      leader: null,
      lat: Number(row.lat),
      lng: Number(row.lng),
      href: row.href,
      isAreaHq: false,
      isZonalHq: false,
    })),
)
</script>

<template>
  <div>
    <PageHeader
      title="People dashboard"
      description="Headline figures and where everyone is. The lists stay one tab away."
    />
    <PeopleHubTabs active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ summary?.total ?? '—' }}</p>
        <p class="text-xs text-gray-500">People on record</p>
        <UButton
          to="/people"
          size="xs"
          variant="ghost"
          label="Open people list"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">
          {{ summary?.family.households ?? '—' }}
        </p>
        <p class="text-xs text-gray-500">
          Households · avg {{ summary?.family.avg_members ?? '—' }} members
        </p>
        <UButton
          to="/households"
          size="xs"
          variant="ghost"
          label="Open household list"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">
          {{ summary?.family.unlinked_people ?? '—' }}
        </p>
        <p class="text-xs text-gray-500">People not in any family</p>
        <UButton
          to="/people?household=unlinked"
          size="xs"
          variant="ghost"
          label="Show them"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ pins.length }}</p>
        <p class="text-xs text-gray-500">Households + people pinned on the map</p>
        <UButton to="/map" size="xs" variant="ghost" label="Open full map" class="mt-2" />
      </UCard>
    </div>

    <UCard class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold">People on the map</h2>
          <div class="flex gap-4 text-sm">
            <label class="flex items-center gap-1.5">
              <UCheckbox v-model="showHouseholds" />
              Households
            </label>
            <label class="flex items-center gap-1.5">
              <UCheckbox v-model="showPersons" />
              People
            </label>
          </div>
        </div>
      </template>
      <div v-if="mapLoading" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <UAlert
        v-else-if="mapError"
        color="error"
        variant="subtle"
        title="Could not load the map"
        :description="mapError"
      />
      <ChurchMap v-else :pins="pins" :show-links="false" />
      <p
        v-if="!mapLoading && !mapError && pins.length === 0"
        class="mt-3 text-sm text-gray-500"
      >
        No households or people carry map coordinates yet — add a map pin on the household
        page to see them here.
      </p>
    </UCard>
  </div>
</template>
