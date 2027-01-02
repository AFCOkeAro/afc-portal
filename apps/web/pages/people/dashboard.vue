<script setup lang="ts">
/**
 * People dashboard (hub tab 1 of 3): headline figures plus the map.
 *
 * Figures come from the same scoped summary as the people list; the map
 * reuses the /api/map nodes but only plots households and people pins, so
 * the dashboard answers "where is everyone" without the area/zone clutter
 * of the full map page.
 */
import { COLLECTIONS } from '@afc/shared'
import ChurchMap from '~/components/ChurchMap.vue'
import PeopleHubTabs from '~/components/PeopleHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface PeopleSummaryBranchRow {
  branch: string
  branch_name: string | null
  people: number
  households: number
}

interface PeopleSummaryZoneRow {
  zone: string
  zone_name: string | null
  households: number
  people: number
}

interface PeopleSummary {
  total: number
  active: number
  inactive: number
  gender: { male: number; female: number; not_recorded: number }
  age_buckets: Record<string, number>
  age_gender: Record<string, { male: number; female: number; not_recorded: number }>
  profile_check: { due: number; verified: number; never: number }
  family: { households: number; avg_members: number; unlinked_people: number }
  by_branch: PeopleSummaryBranchRow[]
  by_zone: PeopleSummaryZoneRow[]
  households_visible: boolean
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

/**
 * Dashboard scope filter: narrows the map and the recent lists to the
 * selected areas / zones / branches (conference centres imply their
 * branch; halls follow their branch). Headline figures stay account-scoped.
 */
const dashboardScope = ref({
  areas: [] as string[],
  zones: [] as string[],
  branches: [] as string[],
  bscs: [] as string[],
  centres: [] as string[],
})

interface ScopeBranchRow {
  id: string
  zone: string | null
  area: string | null
}
interface ScopeCentreRow {
  id: string
  branch: string | null
}

const { data: scopeBranchesData } = await useAsyncData('dashboard-scope-branches', () =>
  api.get<ScopeBranchRow[]>('/api/branches'),
)
const { data: scopeCentresData } = await useAsyncData('dashboard-scope-centres', () =>
  api.get<ScopeCentreRow[]>('/api/conference-centres'),
)
const scopeBranchRows = computed(() => scopeBranchesData.value ?? [])
const scopeCentreRows = computed(() => scopeCentresData.value ?? [])

const scopeActive = computed(() => {
  const scope = dashboardScope.value
  return (
    scope.areas.length > 0 ||
    scope.zones.length > 0 ||
    scope.branches.length > 0 ||
    scope.bscs.length > 0 ||
    scope.centres.length > 0
  )
})

/** Branch ids that survive the scope, or null when nothing is selected. */
const allowedBranchIds = computed((): Set<string> | null => {
  const scope = dashboardScope.value
  if (!scopeActive.value) return null
  const byId = new Map<string, ScopeBranchRow>(
    scopeBranchRows.value.map((row: ScopeBranchRow): [string, ScopeBranchRow] => [
      String(row.id),
      row,
    ]),
  )
  const centreBranches = new Set(
    scopeCentreRows.value
      .filter(
        (row: ScopeCentreRow) => scope.centres.includes(String(row.id)) && row.branch,
      )
      .map((row: ScopeCentreRow) => String(row.branch)),
  )
  let ids = new Set<string>(Array.from(byId.keys()))
  if (scope.branches.length > 0) {
    ids = new Set(scope.branches.filter((id: string) => ids.has(id)))
  } else if (scope.centres.length > 0) {
    ids = new Set([...ids].filter((id: string) => centreBranches.has(id)))
  }
  if (scope.zones.length > 0) {
    ids = new Set(
      [...ids].filter((id: string) => {
        const zone = byId.get(id)?.zone
        return !zone || scope.zones.includes(String(zone))
      }),
    )
  }
  if (scope.areas.length > 0) {
    ids = new Set(
      [...ids].filter((id: string) => {
        const area = byId.get(id)?.area
        return !area || scope.areas.includes(String(area))
      }),
    )
  }
  return ids
})

const {
  data: summaryData,
  pending: summaryPending,
  error: summaryError,
} = await useAsyncData(
  'people-summary',
  () =>
    api.get<{ data: PeopleSummary }>('/api/people/summary', {
      query: {
        ...(allowedBranchIds.value
          ? { branches: [...allowedBranchIds.value].join(',') }
          : {}),
        ...(dashboardScope.value.bscs.length > 0
          ? { bscs: dashboardScope.value.bscs.join(',') }
          : {}),
      },
    }),
  { watch: [allowedBranchIds, () => dashboardScope.value.bscs] },
)

const PEOPLE_BLOCKS = [
  { key: 'scorecards', label: 'Headline figures' },
  { key: 'gender', label: 'Gender chart' },
  { key: 'annual-check', label: 'Annual profile check' },
  { key: 'age', label: 'Age distribution' },
  { key: 'households-branch', label: 'Households by branch' },
  { key: 'households-zone', label: 'Households by zone' },
  { key: 'recent-people', label: 'Recent people' },
  { key: 'recent-households', label: 'Recent households' },
  { key: 'map', label: 'People on the map' },
]
const peopleLayout = useDashboardLayout(
  PEOPLE_BLOCKS.map((b) => b.key),
  'people',
)
const customizing = ref(false)

const summary = computed(() => summaryData.value?.data ?? null)
const ageBucketOrder = ['0-12', '13-17', '18-25', '26-40', '41-60', '60+', 'unknown']
const ageRows = computed(() => {
  const total = summary.value?.total ?? 0
  return ageBucketOrder.map((bucket: string) => {
    const count = summary.value?.age_buckets[bucket] ?? 0
    const gender = summary.value?.age_gender?.[bucket] ?? {
      male: 0,
      female: 0,
      not_recorded: 0,
    }
    const known = gender.male + gender.female
    const malePct = known === 0 ? 0 : Math.round((gender.male / known) * 100)
    const femalePct = known === 0 ? 0 : 100 - malePct
    const sharePct = total === 0 ? 0 : Math.round((count / total) * 100)
    return {
      bucket,
      count,
      male: gender.male,
      female: gender.female,
      notRecorded: gender.not_recorded,
      malePct,
      femalePct,
      sharePct: count > 0 ? Math.max(2, sharePct) : 0,
    }
  })
})
const genderSegments = computed(() => {
  const g = summary.value?.gender
  return [
    { label: 'Male', value: g?.male ?? 0, accent: 'blue' as const },
    { label: 'Female', value: g?.female ?? 0, accent: 'rose' as const },
    { label: 'Not recorded', value: g?.not_recorded ?? 0, accent: 'slate' as const },
  ]
})
const profileSegments = computed(() => {
  const check = summary.value?.profile_check
  return [
    { label: 'Verified', value: check?.verified ?? 0, accent: 'green' as const },
    { label: 'Due', value: check?.due ?? 0, accent: 'amber' as const },
    { label: 'Never', value: check?.never ?? 0, accent: 'slate' as const },
  ]
})
const ageItems = computed((): Array<{ label: string; value: number; to: string }> => {
  const items: Array<{ label: string; value: number; to: string }> = []
  for (const row of ageRows.value) {
    items.push({
      label: row.bucket === 'unknown' ? 'Unknown' : row.bucket,
      value: row.count,
      to: `/people?age_bucket=${encodeURIComponent(row.bucket)}&status=all`,
    })
  }
  return items
})
const branchItems = computed((): Array<{ label: string; value: number; to: string }> => {
  const items: Array<{ label: string; value: number; to: string }> = []
  for (const row of byBranchRows.value) {
    items.push({
      label: row.branch_name ?? 'Unassigned',
      value: row.people,
      to: `/people?branch=${encodeURIComponent(row.branch)}&status=all`,
    })
  }
  return items
})

const limitOptions = [10, 20, 50, 100].map((n: number) => ({
  label: String(n),
  value: n,
}))
const recentPeopleLimit = ref(10)
const recentHouseholdsLimit = ref(10)

interface RecentPerson {
  id: string
  preferred_name?: string | null
  first_name: string
  last_name: string
  branch?: string | null
  branch_name?: string | null
  created_at?: string | null
}

interface RecentHousehold {
  id: string
  name: string | null
  head_name?: string | null
  member_count?: number | null
  branch?: string | null
  created_at?: string | null
}

function recentPersonName(row: RecentPerson): string {
  return (
    row.preferred_name ||
    [row.first_name, row.last_name].filter(Boolean).join(' ') ||
    'Unnamed person'
  )
}

function recentDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString()
}

const { data: recentPeopleData, pending: recentPeoplePending } = await useAsyncData(
  'people-hub-recent-people',
  () =>
    api.get<{ data: RecentPerson[] }>('/api/people', {
      query: { page: 1, limit: recentPeopleLimit.value, sort: 'recent', status: 'all' },
    }),
  { watch: [recentPeopleLimit] },
)
const recentPeople = computed(() => recentPeopleData.value?.data ?? [])

const { data: recentHouseholdsData, pending: recentHouseholdsPending } =
  await useAsyncData('people-hub-recent-households', () =>
    api.get<{ data: RecentHousehold[] }>('/api/households', {
      query: { page: 1, limit: 100 },
    }),
  )
const recentHouseholds = computed(() =>
  [...(recentHouseholdsData.value?.data ?? [])]
    .sort((a: RecentHousehold, b: RecentHousehold) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
    )
    .slice(0, recentHouseholdsLimit.value),
)

/** Households-by-branch table pages five rows at a time. */
const byBranchPage = ref(1)
const BY_BRANCH_PAGE_SIZE = 5
const byBranchPageCount = computed(() =>
  Math.max(1, Math.ceil((summary.value?.by_branch.length ?? 0) / BY_BRANCH_PAGE_SIZE)),
)
const byBranchRows = computed(() => {
  const start = (byBranchPage.value - 1) * BY_BRANCH_PAGE_SIZE
  return (summary.value?.by_branch ?? []).slice(start, start + BY_BRANCH_PAGE_SIZE)
})
watch(byBranchPageCount, (pages: number) => {
  if (byBranchPage.value > pages) byBranchPage.value = pages
})

const nodeById = computed(
  () =>
    new Map<string, MapNode>(
      nodes.value.map((row: MapNode): [string, MapNode] => [row.id, row]),
    ),
)

function nodeAncestorId(row: MapNode, kind: MapNode['kind']): string | null {
  let current: MapNode | undefined = row
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.kind === kind) return current.id
    current = current.parentId ? nodeById.value.get(current.parentId) : undefined
  }
  return null
}

function nodeInScope(row: MapNode): boolean {
  const scope = dashboardScope.value
  const areaId = nodeAncestorId(row, 'area')
  if (scope.areas.length > 0 && areaId && !scope.areas.includes(areaId)) return false
  const zoneId = nodeAncestorId(row, 'zone')
  if (scope.zones.length > 0 && zoneId && !scope.zones.includes(zoneId)) return false
  const branchId = nodeAncestorId(row, 'branch')
  if (allowedBranchIds.value && branchId && !allowedBranchIds.value.has(branchId)) {
    return false
  }
  if (row.kind === 'bsc' && scope.bscs.length > 0 && !scope.bscs.includes(row.id)) {
    return false
  }
  return true
}

const filteredRecentPeople = computed(() => {
  if (!allowedBranchIds.value) return recentPeople.value
  return recentPeople.value.filter(
    (row: RecentPerson) => !row.branch || allowedBranchIds.value!.has(String(row.branch)),
  )
})
const filteredRecentHouseholds = computed(() => {
  if (!allowedBranchIds.value) return recentHouseholds.value
  return recentHouseholds.value.filter(
    (row: RecentHousehold) =>
      !row.branch || allowedBranchIds.value!.has(String(row.branch)),
  )
})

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
        !(Number(row.lat) === 0 && Number(row.lng) === 0) &&
        ((row.kind === 'household' && showHouseholds.value) ||
          (row.kind === 'person' && showPersons.value)) &&
        nodeInScope(row),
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
  <div
    v-show="!peopleLayout.isHidden('households-zone')"
    :style="{ order: peopleLayout.rankOf('households-zone', 5) }"
  >
    <PageHeader
      title="People dashboard"
      description="Headline figures and where everyone is. The lists stay one tab away."
    >
      <template #actions>
        <UButton
          size="sm"
          :color="customizing ? 'primary' : 'neutral'"
          variant="soft"
          icon="i-lucide-layout-dashboard"
          :label="customizing ? 'Done' : 'Customize'"
          @click="customizing = !customizing"
        />
      </template>
    </PageHeader>
    <PeopleHubTabs active="dashboard" />

    <div class="mb-4 flex flex-wrap gap-2" aria-label="People quick actions">
      <UButton to="/people" size="sm" icon="i-lucide-list" label="People list" />
      <PermissionGate :collection="COLLECTIONS.households" action="read">
        <UButton
          to="/households"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-home"
          label="Households"
        />
      </PermissionGate>
      <PermissionGate :collection="COLLECTIONS.people" action="create">
        <UButton
          to="/people?new=1"
          size="sm"
          icon="i-lucide-user-plus"
          label="Add new person"
        />
      </PermissionGate>
      <PermissionGate :collection="COLLECTIONS.households" action="create">
        <UButton
          to="/households/new"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-users"
          label="New household"
        />
      </PermissionGate>
    </div>

    <ScopeFilter v-model="dashboardScope" class="mb-4" />

    <DashboardCustomizePanel
      v-if="customizing"
      dashboard-key="people"
      :blocks="PEOPLE_BLOCKS"
    />

    <UCard class="mb-4">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-base font-semibold">People dashboard</h2>
        <p class="text-xs text-gray-500 dark:text-gray-400">
          Scoped to the branches this account can see · every figure links to its filtered
          list
        </p>
      </div>

      <div
        v-if="summaryPending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="mt-4 flex justify-center py-6"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <UAlert
        v-else-if="summaryError"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load the dashboard"
        :description="summaryError.message"
      />

      <div v-else-if="summary" class="mt-4 space-y-6">
        <div
          v-show="!peopleLayout.isHidden('scorecards')"
          :style="{ order: peopleLayout.rankOf('scorecards', 0) }"
          class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          <ScoreCard
            label="Active members"
            :value="summary.active"
            :hint="`${summary.total} total · ${summary.inactive} archived`"
            accent="blue"
            to="/people?status=active"
          />
          <ScoreCard
            v-if="summary.households_visible"
            label="Households"
            :value="summary.family.households"
            :hint="`Avg ${Math.round(summary.family.avg_members)} members`"
            accent="green"
            to="/households"
          />
          <ScoreCard
            v-else
            label="Households"
            value="—"
            hint="Hidden: this account cannot read households"
            accent="slate"
          />
          <ScoreCard
            v-if="summary.households_visible"
            label="Not in a family"
            :value="summary.family.unlinked_people"
            hint="Open the list"
            accent="amber"
            to="/people?household=unlinked&status=all"
          />
          <ScoreCard
            label="Profile check due"
            :value="summary.profile_check.due"
            :hint="`${summary.profile_check.never} never verified`"
            accent="rose"
            to="/people?profile_verification=due"
          />
        </div>

        <div class="grid gap-6 lg:grid-cols-2">
          <UCard
            v-show="!peopleLayout.isHidden('gender')"
            :style="{ order: peopleLayout.rankOf('gender', 1) }"
          >
            <template #header>
              <h3 class="text-sm font-semibold">Gender</h3>
            </template>
            <DonutChart
              :segments="genderSegments"
              :center-label="String(summary.total)"
            />
            <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">
              Tap a scorecard above for the filtered list. Not recorded is a data-quality
              footnote — the form defaults to unspecified.
            </p>
          </UCard>
          <UCard
            v-show="!peopleLayout.isHidden('annual-check')"
            :style="{ order: peopleLayout.rankOf('annual-check', 2) }"
          >
            <template #header>
              <h3 class="text-sm font-semibold">Annual profile check</h3>
            </template>
            <ProgressMeter
              :segments="profileSegments"
              :headline="String(summary.profile_check.due)"
              hint="due for verification"
            />
            <UButton
              to="/people?profile_verification=due"
              size="xs"
              variant="ghost"
              label="Open the due list"
              class="mt-3"
            />
          </UCard>

          <UCard
            class="lg:col-span-2"
            v-show="!peopleLayout.isHidden('age')"
            :style="{ order: peopleLayout.rankOf('age', 3) }"
          >
            <template #header>
              <h3 class="text-sm font-semibold">Age distribution</h3>
            </template>
            <BarChart :items="ageItems" />
          </UCard>
        </div>

        <div class="grid gap-6 lg:grid-cols-2">
          <div
            v-show="!peopleLayout.isHidden('households-branch')"
            :style="{ order: peopleLayout.rankOf('households-branch', 4) }"
          >
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">Households by branch</h3>
              <div
                v-if="byBranchPageCount > 1"
                class="flex items-center gap-1 text-xs text-gray-500"
              >
                <UButton
                  icon="i-lucide-chevron-left"
                  variant="ghost"
                  size="xs"
                  :disabled="byBranchPage <= 1"
                  aria-label="Previous branch page"
                  @click="byBranchPage = Math.max(1, byBranchPage - 1)"
                />
                <span class="tabular-nums"
                  >{{ byBranchPage }} / {{ byBranchPageCount }}</span
                >
                <UButton
                  icon="i-lucide-chevron-right"
                  variant="ghost"
                  size="xs"
                  :disabled="byBranchPage >= byBranchPageCount"
                  aria-label="Next branch page"
                  @click="byBranchPage = Math.min(byBranchPageCount, byBranchPage + 1)"
                />
              </div>
            </div>
            <p v-if="!summary.households_visible" class="mt-1 text-xs text-gray-500">
              Hidden: this account cannot read households — people counts still hold.
            </p>
            <BarChart
              v-else-if="summary.by_branch.length > 0"
              :items="branchItems"
              class="mt-2"
            />
            <p v-else class="mt-1 text-sm text-gray-500">No scoped records yet.</p>
          </div>

          <div>
            <h3 class="text-sm font-semibold">Households by zone</h3>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Pin map deferred — address text only, so zone counts stand in for the map
              (schemas/household.ts).
            </p>
            <div v-if="summary.by_zone.length > 0" class="mt-2 overflow-x-auto">
              <table v-table-standard class="min-w-full text-sm">
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th class="py-1 font-medium">Zone</th>
                    <th class="py-1 text-right font-medium">People</th>
                    <th class="py-1 text-right font-medium">Households</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="row in summary.by_zone" :key="row.zone">
                    <td class="py-1.5 font-medium">
                      <NuxtLink
                        v-if="row.zone !== 'unassigned'"
                        :to="`/zones/${encodeURIComponent(row.zone)}`"
                        class="hover:text-primary-600"
                      >
                        {{ row.zone_name ?? row.zone }}
                      </NuxtLink>
                      <span v-else>Unassigned</span>
                    </td>
                    <td class="py-1.5 text-right tabular-nums">{{ row.people }}</td>
                    <td class="py-1.5 text-right tabular-nums">
                      {{ row.households }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="mt-1 text-sm text-gray-500">No scoped records yet.</p>
          </div>
        </div>

        <p class="text-xs text-gray-500 dark:text-gray-400">
          Aggregates only, no names, birth dates, addresses or contacts in this payload.
        </p>
      </div>
    </UCard>

    <div class="mt-4 grid gap-4 lg:grid-cols-2">
      <UCard
        v-show="!peopleLayout.isHidden('recent-people')"
        :style="{ order: peopleLayout.rankOf('recent-people', 6) }"
      >
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">Recent people</h2>
            <USelect
              v-model="recentPeopleLimit"
              :items="limitOptions"
              size="xs"
              class="w-24"
              aria-label="How many recent people to show"
            />
          </div>
        </template>
        <div
          v-if="recentPeoplePending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-6"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-5 animate-spin text-gray-400"
          />
        </div>
        <ul
          v-else-if="filteredRecentPeople.length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="person in filteredRecentPeople"
            :key="person.id"
            class="flex items-center justify-between gap-2 py-2 text-sm"
          >
            <NuxtLink
              :to="`/people/${person.id}`"
              class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
            >
              {{ recentPersonName(person) }}
            </NuxtLink>
            <span class="shrink-0 text-xs text-gray-500">
              {{ person.branch_name || '—' }} · {{ recentDate(person.created_at) }}
            </span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">
          No people on record yet — or none in the selected scope.
        </p>
        <UButton
          to="/people?sort=recent"
          size="xs"
          variant="ghost"
          label="See all people"
          class="mt-2"
        />
      </UCard>

      <UCard
        v-show="!peopleLayout.isHidden('recent-households')"
        :style="{ order: peopleLayout.rankOf('recent-households', 7) }"
      >
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">Recent households</h2>
            <USelect
              v-model="recentHouseholdsLimit"
              :items="limitOptions"
              size="xs"
              class="w-24"
              aria-label="How many recent households to show"
            />
          </div>
        </template>
        <div
          v-if="recentHouseholdsPending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-6"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-5 animate-spin text-gray-400"
          />
        </div>
        <ul
          v-else-if="filteredRecentHouseholds.length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="household in filteredRecentHouseholds"
            :key="household.id"
            class="flex items-center justify-between gap-2 py-2 text-sm"
          >
            <NuxtLink
              :to="`/households/${household.id}`"
              class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
            >
              {{ household.name || 'Unnamed household' }}
            </NuxtLink>
            <span class="shrink-0 text-xs text-gray-500">
              {{ household.head_name || 'No head' }} ·
              {{ household.member_count ?? 0 }} members ·
              {{ recentDate(household.created_at) }}
            </span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">
          No households on record yet — or none in the selected scope.
        </p>
        <UButton
          to="/households?sort=created"
          size="xs"
          variant="ghost"
          label="See all households"
          class="mt-2"
        />
      </UCard>
    </div>

    <UCard
      class="mt-4"
      v-show="!peopleLayout.isHidden('map')"
      :style="{ order: peopleLayout.rankOf('map', 8) }"
    >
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
      <div
        v-if="mapLoading"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-10"
      >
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
