<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { BranchSummary, HouseholdRow, Paginated } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const showForm = ref(false)
/** AFC-897: the Forms hub links here with ?new=1 to open the create form directly. */
onMounted(() => {
  if (route.query.new !== undefined) showForm.value = true
})
const searchInput = ref('')
const search = ref('')

/** Drill-down contract: branch pages link here with ?branch=. */
function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}
const branch = ref(queryParam('branch') ?? 'all')
const zoneId = ref(queryParam('zone') ?? '')
const areaId = ref(queryParam('area') ?? '')
const page = ref(1)
const limit = 25

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

watch([branch, search, zoneId, areaId], () => {
  page.value = 1
})

let householdCascadeLock = false
function withHouseholdCascadeLock(fn: () => void): void {
  householdCascadeLock = true
  fn()
  void nextTick(() => {
    householdCascadeLock = false
  })
}
watch(areaId, (next: string, prev: string) => {
  if (householdCascadeLock || next === prev) return
  withHouseholdCascadeLock(() => {
    zoneId.value = ''
    branch.value = 'all'
  })
})
watch(zoneId, (next: string, prev: string) => {
  if (householdCascadeLock || next === prev) return
  withHouseholdCascadeLock(() => {
    branch.value = 'all'
  })
})

const query = computed(() => ({
  page: page.value,
  limit,
  ...(search.value ? { search: search.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zoneId.value ? { zone: zoneId.value } : {}),
  ...(areaId.value ? { area: areaId.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'households-list',
  () => api.get<Paginated<HouseholdRow>>('/api/households', { query: query.value }),
  { watch: [query] },
)

const rows = computed(() => data.value?.data ?? [])
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const sortKeys = [
  'name',
  'branch',
  'members',
  'wedding_date',
  'years_married',
  'created',
] as const
const initialSort = typeof route.query.sort === 'string' ? route.query.sort : null
const sortKey = ref<string>(
  (sortKeys as readonly string[]).includes(initialSort ?? '')
    ? (initialSort as string)
    : 'name',
)
/** New households read newest-first; every other key reads A-Z. */
const sortDir = ref<'asc' | 'desc'>(sortKey.value === 'created' ? 'desc' : 'asc')

function toggleSort(key: string): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = key === 'created' ? 'desc' : 'asc'
  }
}

const sortedRows = computed(() => {
  const dir = sortDir.value === 'asc' ? 1 : -1
  const value = (row: HouseholdRow): string | number => {
    switch (sortKey.value) {
      case 'branch':
        return (row.branch_name ?? '').toLowerCase()
      case 'members':
        return Number(row.member_count ?? 0)
      case 'wedding_date':
        return row.wedding_date ?? ''
      case 'years_married':
        return row.years_married ?? -1
      case 'created':
        return row.created_at ?? ''
      default:
        return (row.name ?? '').toLowerCase()
    }
  }
  return [...rows.value].sort((a: HouseholdRow, b: HouseholdRow) => {
    const left = value(a)
    const right = value(b)
    if (typeof left === 'number' && typeof right === 'number') {
      return (left - right) * dir
    }
    return String(left).localeCompare(String(right)) * dir
  })
})

const branches = await useAsyncData('households-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)
const zones = await useAsyncData('households-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)
const areas = await useAsyncData('households-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas'),
)
const zoneOptions = computed(() => [
  { label: 'All zones', value: '' },
  ...(zones.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
const areaOptions = computed(() => [
  { label: 'All areas', value: '' },
  ...(areas.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const showFilters = ref(branch.value !== 'all')
const activeFilterCount = computed(
  () =>
    (branch.value !== 'all' ? 1 : 0) +
    (zoneId.value ? 1 : 0) +
    (areaId.value ? 1 : 0) +
    (search.value ? 1 : 0),
)

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
const householdColumns: TableColumnDef<HouseholdRow>[] = [
  { key: 'household', label: 'Household', value: (r) => r.name ?? '' },
  {
    key: 'surname_mismatch',
    label: 'Surname flag',
    value: (r) => (r.surname_mismatch ? 'Head & spouse surnames differ' : ''),
  },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'members', label: 'Members', value: (r) => r.member_count },
  { key: 'wedding_date', label: 'Wedding date', value: (r) => r.wedding_date ?? '' },
  {
    key: 'years_married',
    label: 'Years married',
    value: (r) => (r.years_married == null ? '' : String(r.years_married)),
  },
  { key: 'created', label: 'Created', value: (r) => r.created_at ?? '' },
]
const {
  visibleKeys: householdVisibleKeys,
  orderedVisibleColumns: householdVisibleColumns,
  isVisible: householdColumnVisible,
} = useColumnVisibility('households', householdColumns)

const exportingHouseholds = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportHouseholdsCsv(): Promise<void> {
  exportingHouseholds.value = true
  try {
    const all = await fetchAllPages<HouseholdRow>((page) =>
      api.get<Paginated<HouseholdRow>>('/api/households', {
        query: { ...query.value, page, limit: 200 },
      }),
    )
    const cols: TableColumnDef<HouseholdRow>[] = householdVisibleColumns.value
    downloadCsv(
      `households-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingHouseholds.value = false
  }
}

const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}
</script>

<template>
  <div>
    <PageHeader
      title="Households"
      description="Family units across the branches this account can see. Members link both ways with the person profile."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.households" action="create">
          <UButton to="/households/new" label="New family" icon="i-lucide-users" />
          <UButton
            to="/households/new?mode=existing"
            label="Add to household"
            icon="i-lucide-user-plus"
            color="neutral"
            variant="outline"
          />
          <UButton
            label="Add household"
            icon="i-lucide-house-plus"
            @click="showForm = true"
          />
        </PermissionGate>
      </template>
    </PageHeader>

    <PeopleHubTabs active="households" />

    <CustomFormRenderer module="households" class="mt-4" />

    <UCard>
      <div class="flex flex-wrap items-center gap-2">
        <SearchInput
          v-model="searchInput"
          placeholder="Search household name"
          aria-label="Search households"
          class="min-w-56 flex-1"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-sliders-horizontal"
          :label="activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'"
          :aria-expanded="showFilters"
          aria-label="Toggle filters"
          @click="showFilters = !showFilters"
        />
        <ColumnVisibilityMenu
          v-model="householdVisibleKeys"
          :columns="householdColumns"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          :loading="exportingHouseholds"
          aria-label="Export filtered households as CSV"
          @click="exportHouseholdsCsv"
        />
      </div>
      <div v-if="showFilters" class="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <UFormField label="Area">
          <EntitySelect
            v-model="areaId"
            :items="areaOptions"
            placeholder="All areas"
            class="w-full"
            aria-label="Filter by area"
          />
        </UFormField>
        <UFormField label="Zone">
          <EntitySelect
            v-model="zoneId"
            :items="zoneOptions"
            placeholder="All zones"
            class="w-full"
            aria-label="Filter by zone"
          />
        </UFormField>
        <UFormField label="Branch">
          <EntitySelect
            v-model="branch"
            :items="branchOptions"
            placeholder="Select branch…"
            class="w-full"
            aria-label="Filter by branch"
          />
        </UFormField>
      </div>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load households"
        :description="error.message"
      />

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
        v-else-if="rows.length === 0"
        title="No households match these filters"
        description="Clear a filter or add the first household for this branch."
      >
        <PermissionGate :collection="COLLECTIONS.households" action="create">
          <UButton class="mt-4" label="Add household" @click="showForm = true" />
        </PermissionGate>
      </EmptyState>

      <div v-else class="relative mt-4 overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <SortableTh
                v-if="householdColumnVisible('household')"
                label="Household"
                sort-key="name"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="toggleSort"
              />
              <th
                v-if="householdColumnVisible('surname_mismatch')"
                class="px-3 py-2 font-medium"
              >
                Reconciliation flags
              </th>
              <SortableTh
                v-if="householdColumnVisible('branch')"
                label="Branch"
                sort-key="branch"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="householdColumnVisible('members')"
                label="Members"
                sort-key="members"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="householdColumnVisible('wedding_date')"
                label="Wedding date"
                sort-key="wedding_date"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="householdColumnVisible('years_married')"
                label="Years married"
                sort-key="years_married"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="householdColumnVisible('created')"
                label="Created"
                sort-key="created"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="toggleSort"
              />
              <th class="px-3 py-2"><span class="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="household in sortedRows"
              :key="household.id"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td v-if="householdColumnVisible('household')" class="px-3 py-3">
                <div class="flex items-center gap-2">
                  <ProfileAvatar
                    :name="household.name || 'Unnamed household'"
                    :photo-url="
                      household.photo_file
                        ? `/api/households/${household.id}/photo`
                        : null
                    "
                    size="sm"
                  />
                  <div class="min-w-0">
                    <span class="flex flex-wrap items-center gap-1.5">
                      <NuxtLink
                        :to="`/households/${household.id}`"
                        class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                      >
                        {{ household.name || 'Unnamed household' }}
                      </NuxtLink>
                      <UBadge
                        v-if="household.surname_mismatch"
                        color="warning"
                        variant="subtle"
                        class="text-[10px]"
                        title="Head and spouse have different surnames"
                      >
                        Different surname
                      </UBadge>
                      <UBadge
                        v-if="household.mixed_branches"
                        color="warning"
                        variant="subtle"
                        class="text-[10px]"
                        :title="`Members span branches: ${(household.branch_names ?? []).join(', ')}`"
                      >
                        Different branches
                      </UBadge>
                      <UBadge
                        v-if="household.single_parent"
                        color="info"
                        variant="subtle"
                        class="text-[10px]"
                      >
                        Single parent
                      </UBadge>
                    </span>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      {{ household.head_name || 'No head set' }} ·
                      {{ household.phone || 'No phone' }}
                    </p>
                    <p
                      v-if="(household.surnames ?? []).length > 1"
                      class="text-xs text-gray-500 dark:text-gray-400"
                    >
                      Surnames: {{ (household.surnames ?? []).join(', ') }}
                    </p>
                  </div>
                </div>
              </td>
              <td
                v-if="householdColumnVisible('surname_mismatch')"
                class="px-3 py-3 text-xs"
              >
                <div class="flex flex-col items-start gap-1">
                  <UBadge
                    v-if="household.surname_mismatch"
                    color="warning"
                    variant="subtle"
                  >
                    Different surname
                  </UBadge>
                  <UBadge
                    v-if="household.mixed_branches"
                    color="warning"
                    variant="subtle"
                    :title="(household.branch_names ?? []).join(', ')"
                  >
                    Different branches
                  </UBadge>
                  <span
                    v-if="!household.surname_mismatch && !household.mixed_branches"
                    class="text-gray-400"
                    >—</span
                  >
                </div>
              </td>
              <td
                v-if="householdColumnVisible('branch')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ household.branch_name || '—' }}
              </td>
              <td
                v-if="householdColumnVisible('members')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ household.member_count }}
              </td>
              <td
                v-if="householdColumnVisible('wedding_date')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ formatDate(household.wedding_date) }}
              </td>
              <td
                v-if="householdColumnVisible('years_married')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                <template v-if="household.years_married != null">
                  {{ household.years_married }} yr{{
                    household.years_married === 1 ? '' : 's'
                  }}
                </template>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td
                v-if="householdColumnVisible('created')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ formatDate(household.created_at) }}
              </td>
              <td class="px-3 py-3 text-right">
                <UButton
                  :to="`/households/${household.id}`"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-arrow-right"
                  aria-label="Open household"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
        <p class="text-gray-500 dark:text-gray-400">
          {{ total }} households · page {{ page }} of {{ pageCount }}
        </p>
        <div class="flex gap-2">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            label="Previous"
            :disabled="page <= 1"
            @click="page -= 1"
          />
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            label="Next"
            :disabled="page >= pageCount"
            @click="page += 1"
          />
        </div>
      </div>
    </UCard>

    <HouseholdFormModal
      v-model:open="showForm"
      :branches="branches.data.value ?? []"
      @saved="refresh()"
    />
  </div>
</template>
