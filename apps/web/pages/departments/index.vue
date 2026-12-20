<script setup lang="ts">
import type { BranchSummary, DepartmentRow, Paginated } from '~/types/portal'
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import { departmentScopeLabel } from '~/utils/format'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const searchInput = ref('')
const search = ref('')

/** Drill-down contract: branch pages link here with ?branch=. */
function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}
const branch = ref(queryParam('branch') ?? 'all')
const zone = ref(queryParam('zone') ?? 'all')
const area = ref(queryParam('area') ?? 'all')
const statusFilter = ref(queryParam('status') ?? 'active')
const typeFilter = ref(queryParam('department_type') ?? 'all')
const page = ref(Number(queryParam('page')) || 1)
const viewMode = ref<'table' | 'tree'>(route.query.view === 'tree' ? 'tree' : 'table')
const PAGE_SIZES = [10, 25, 50, 100] as const
type PageSize = (typeof PAGE_SIZES)[number]
function initialPageSize(): PageSize {
  const wanted = Number(queryParam('limit'))
  return (PAGE_SIZES as readonly number[]).includes(wanted) ? (wanted as PageSize) : 25
}
const limit = ref<PageSize>(initialPageSize())

/** Same-page strip navigation (AFC-588): query-only link, sync the filter. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const branchNext = typeof next.branch === 'string' ? next.branch : null
    branch.value = branchNext ?? 'all'
    const zoneNext = typeof next.zone === 'string' ? next.zone : null
    zone.value = zoneNext ?? 'all'
    const areaNext = typeof next.area === 'string' ? next.area : null
    area.value = areaNext ?? 'all'
  },
)

watch([search, branch, zone, area, limit, statusFilter, typeFilter], () => {
  page.value = 1
})

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

const query = computed(() => ({
  page: page.value,
  limit: limit.value,
  ...(search.value ? { search: search.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zone.value !== 'all' ? { zone: zone.value } : {}),
  ...(area.value !== 'all' ? { area: area.value } : {}),
  status: statusFilter.value,
  ...(typeFilter.value !== 'all' ? { department_type: typeFilter.value } : {}),
}))

const {
  data,
  pending,
  error,
  refresh: refreshDepartments,
} = await useAsyncData(
  'departments-list',
  () =>
    api.get<{
      data: DepartmentRow[]
      meta: { total: number; page: number; limit: number }
    }>('/api/departments', { query: query.value }),
  { watch: [query] },
)

const rows = computed(() => data.value?.data ?? [])
const total = computed(() => data.value?.meta.total ?? 0)

/** Tree view loads every department matching the active filters so
 *  parent -> child links are never cut off by pagination. */
const {
  data: treeData,
  pending: treePending,
  error: treeError,
} = await useAsyncData(
  'departments-tree',
  async () => {
    if (viewMode.value !== 'tree') return [] as DepartmentRow[]
    return await fetchAllPages<DepartmentRow>((treePage) =>
      api.get<Paginated<DepartmentRow>>('/api/departments', {
        query: { ...query.value, page: treePage, limit: 200 },
      }),
    )
  },
  { watch: [query, viewMode] },
)

interface DepartmentTreeItem {
  row: DepartmentRow
  depth: number
}
function departmentLevelRank(row: DepartmentRow): number {
  return row.branch ? 2 : row.zone ? 1 : 0
}
const treeRows = computed<DepartmentTreeItem[]>(() => {
  const all = treeData.value ?? []
  if (all.length === 0) return []
  const byId = new Map(all.map((row) => [row.id, row]))
  const children = new Map<string, DepartmentRow[]>()
  const roots: DepartmentRow[] = []
  for (const row of all) {
    const parentId =
      row.parent_department &&
      row.parent_department !== row.id &&
      byId.has(row.parent_department)
        ? row.parent_department
        : null
    if (parentId) {
      const list = children.get(parentId) ?? []
      list.push(row)
      children.set(parentId, list)
    } else {
      roots.push(row)
    }
  }
  const sortRows = (a: DepartmentRow, b: DepartmentRow) =>
    departmentLevelRank(a) - departmentLevelRank(b) || a.name.localeCompare(b.name)
  roots.sort(sortRows)
  for (const list of children.values()) list.sort(sortRows)
  const out: DepartmentTreeItem[] = []
  const visited = new Set<string>()
  const walk = (row: DepartmentRow, depth: number): void => {
    if (visited.has(row.id)) return
    visited.add(row.id)
    out.push({ row, depth })
    for (const child of children.get(row.id) ?? []) walk(child, depth + 1)
  }
  for (const root of roots) walk(root, 0)
  for (const row of all) {
    if (!visited.has(row.id)) out.push({ row, depth: 0 })
  }
  return out
})
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const pageSizeOptions = computed(() =>
  PAGE_SIZES.map((size) => ({ label: String(size), value: size })),
)

const branches = await useAsyncData('departments-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)
const zones = await useAsyncData('departments-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)
const zoneOptions = computed(() => [
  { label: 'All zones', value: 'all' },
  ...(zones.data.value ?? []).map((row) => ({ label: row.name, value: String(row.id) })),
])
const areaFilterOptions = computed(() => [
  { label: 'All areas', value: 'all' },
  ...areaOptions.value,
])

/** Dashboard strip (AFC-588): figures from one unfiltered fetch, no new backend. */
const { data: stripAll } = await useAsyncData('departments-strip', () =>
  api.get<{ data: DepartmentRow[] }>('/api/departments'),
)

const stripItems = computed(() => {
  const all = stripAll.value?.data ?? []
  const areaWide = all.filter((row: DepartmentRow) => !row.branch_name).length
  return [
    {
      label: 'Departments',
      value: all.length,
      to: '/departments?branch=all',
      hint: 'Open filtered list',
    },
    {
      label: 'Area-wide',
      value: areaWide,
      to: null,
      hint: 'No branch set, all departments',
    },
  ]
})

const permissions = usePermissions()
const canCreateGroup = computed(() => permissions.can(COLLECTIONS.departments, 'create'))
const createKind = ref<'ministry' | 'group'>('group')
const createTitle = computed(() =>
  createKind.value === 'ministry' ? 'New ministry unit' : 'New group',
)
const ministryBlurb =
  'A ministry unit is one of the fixed board ministries — Worship, Ushering, Children, Media, Welfare, Outreach, Admin, Teens or Youth. The area team seeds each one once (at branch, zone or area level); leaders then manage its members.'
const groupBlurb =
  'A group is a member subset like Groups 1-4 — people grouped at branch, zone or area level with a leader, assistant, treasurer and secretary. Create the same group at each level and link them with Parent department.'
function openCreate(kind: 'ministry' | 'group'): void {
  createKind.value = kind
  groupMessage.value = ''
  showCreate.value = true
}
const isAreaTeam = computed(() => {
  const role = (useAuth().user.value as { staffRole?: string } | null)?.staffRole
  return role === 'area_admin' || role === 'super_admin'
})
const seedSaving = ref(false)
async function seedMinistries(): Promise<void> {
  seedSaving.value = true
  groupMessage.value = ''
  try {
    const areaId =
      groupArea.value !== ''
        ? groupArea.value
        : ((areaOptions.value[0]?.value as string | undefined) ?? '')
    const res = await api.post<{
      data: Array<{ unit: string; linked: number; skipped: number }>
    }>('/api/departments/seed-ministries', {}, { query: areaId ? { area: areaId } : {} })
    const parts = (res.data ?? []).map(
      (r: { unit: string; linked: number }) => `${r.unit}: ${r.linked} linked`,
    )
    groupIsError.value = false
    groupMessage.value = `Seeded ministry units — ${parts.join(', ')}.`
    await refreshDepartments()
  } catch (cause) {
    groupIsError.value = true
    groupMessage.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not seed ministry units.'
  } finally {
    seedSaving.value = false
  }
}
const { personOptions, personPending, onPersonSearch } = usePersonSearch()
const showCreate = ref(false)
const groupName = ref('')
const groupCode = ref('')
const groupDescription = ref('')
const groupBranch = ref('')
const groupZone = ref('')
const groupArea = ref('')
const groupParent = ref('')
const { data: parentOptionRows } = await useAsyncData('departments-parent-options', () =>
  api.get<{ data: Array<Record<string, unknown>> }>('/api/departments?limit=100'),
)
const parentOptions = computed(() =>
  (parentOptionRows.value?.data ?? []).map((row) => ({
    label: `${String(row.name ?? '')} (${String(row.department_type ?? '')})`,
    value: String(row.id),
  })),
)
const createZoneOptions = computed(() =>
  (zones.data.value ?? []).map((row) => ({ label: row.name, value: String(row.id) })),
)
const groupType = ref('worship')
const groupLeader = ref('')
const groupSaving = ref(false)
const groupMessage = ref('')
const groupIsError = ref(false)
const ministryTypeOptions = [
  { label: 'Worship', value: 'worship' },
  { label: 'Welfare', value: 'welfare' },
  { label: 'Outreach', value: 'outreach' },
  { label: 'Children', value: 'children' },
  { label: 'Media', value: 'media' },
  { label: 'Ushering', value: 'ushering' },
  { label: 'Admin', value: 'admin' },
  { label: 'Teens', value: 'teens' },
  { label: 'Youth', value: 'youth' },
]
const { data: areaRows } = await useAsyncData('departments-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas'),
)
const areaOptions = computed(() =>
  (areaRows.value ?? []).map((row) => ({ label: row.name, value: String(row.id) })),
)
async function submitGroup(): Promise<void> {
  groupMessage.value = ''
  const kind = createKind.value
  if (groupName.value.trim() === '' || groupCode.value.trim() === '') {
    groupIsError.value = true
    groupMessage.value =
      'Name and code are required — every ' +
      (kind === 'group' ? 'group' : 'ministry') +
      ' needs a short code (capitals, digits, dashes).'
    return
  }
  if (
    kind === 'group' &&
    groupArea.value === '' &&
    groupBranch.value === '' &&
    groupZone.value === ''
  ) {
    groupIsError.value = true
    groupMessage.value =
      'Choose a placement for this group: a branch, a zone, or an area.'
    return
  }
  groupSaving.value = true
  try {
    await api.post('/api/departments', {
      name: groupName.value.trim(),
      code: groupCode.value.trim().toUpperCase(),
      department_type: kind === 'group' ? 'group' : groupType.value,
      ...(kind === 'group'
        ? {
            ...(groupBranch.value !== ''
              ? { branch: groupBranch.value }
              : groupZone.value !== ''
                ? { zone: groupZone.value }
                : { area: groupArea.value }),
          }
        : {
            ...(groupBranch.value !== '' ? { branch: groupBranch.value } : {}),
            ...(groupZone.value !== '' ? { zone: groupZone.value } : {}),
            ...(groupArea.value !== '' ? { area: groupArea.value } : {}),
          }),
      ...(groupParent.value !== '' ? { parent_department: groupParent.value } : {}),
      description:
        groupDescription.value.trim() === '' ? null : groupDescription.value.trim(),
      leader_person: groupLeader.value === '' ? null : groupLeader.value,
    })
    groupIsError.value = false
    groupMessage.value = `${kind === 'group' ? 'Group' : 'Ministry'} created.`
    groupName.value = ''
    groupCode.value = ''
    groupDescription.value = ''
    groupBranch.value = ''
    groupZone.value = ''
    groupArea.value = ''
    groupParent.value = ''
    groupLeader.value = ''
    showCreate.value = false
    await refreshDepartments()
  } catch (cause) {
    groupIsError.value = true
    groupMessage.value =
      cause instanceof ApiRequestError
        ? cause.status === 409
          ? 'That code is already in use.'
          : cause.message
        : `Could not create the ${kind}.`
  } finally {
    groupSaving.value = false
  }
}

/** Filters panel (People pattern): every dimension in one panel, with
 *  active chips. The status select was previously unbound in the template
 *  (no state, no query) — it is wired to the API status param now. */
const statusOptions = [
  { label: 'Active only', value: 'active' },
  { label: 'Inactive only', value: 'inactive' },
  { label: 'All statuses', value: 'all' },
]
const typeOptions = computed(() => [
  { label: 'All types', value: 'all' },
  { label: 'Groups', value: 'group' },
  ...ministryTypeOptions.map((option) => ({
    label: option.label,
    value: option.value,
  })),
])
const showFilters = ref(
  branch.value !== 'all' ||
    zone.value !== 'all' ||
    area.value !== 'all' ||
    typeFilter.value !== 'all' ||
    statusFilter.value !== 'active',
)
const activeFilterCount = computed(
  () =>
    (branch.value !== 'all' ? 1 : 0) +
    (zone.value !== 'all' ? 1 : 0) +
    (area.value !== 'all' ? 1 : 0) +
    (typeFilter.value !== 'all' ? 1 : 0) +
    (statusFilter.value !== 'active' ? 1 : 0) +
    (search.value ? 1 : 0),
)
const activeFilterChips = computed<Array<{ key: string; label: string }>>(() => {
  const chips: Array<{ key: string; label: string }> = []
  const labelOf = (options: Array<{ label: string; value: string }>, value: string) =>
    options.find((o) => o.value === value)?.label ?? value
  if (area.value !== 'all')
    chips.push({ key: 'area', label: `Area: ${labelOf(areaOptions.value, area.value)}` })
  if (zone.value !== 'all')
    chips.push({ key: 'zone', label: `Zone: ${labelOf(zoneOptions.value, zone.value)}` })
  if (branch.value !== 'all')
    chips.push({
      key: 'branch',
      label: `Branch: ${labelOf(branchOptions.value, branch.value)}`,
    })
  if (typeFilter.value !== 'all')
    chips.push({
      key: 'type',
      label: `Type: ${labelOf(typeOptions.value, typeFilter.value)}`,
    })
  if (statusFilter.value !== 'active')
    chips.push({
      key: 'status',
      label: `Status: ${labelOf(statusOptions, statusFilter.value)}`,
    })
  if (search.value) chips.push({ key: 'search', label: `Search: ${search.value}` })
  return chips
})
function clearOneFilter(key: string): void {
  if (key === 'area') area.value = 'all'
  else if (key === 'zone') zone.value = 'all'
  else if (key === 'branch') branch.value = 'all'
  else if (key === 'type') typeFilter.value = 'all'
  else if (key === 'status') statusFilter.value = 'active'
  else if (key === 'search') {
    search.value = ''
    searchInput.value = ''
  }
}
function clearAllFilters(): void {
  area.value = 'all'
  zone.value = 'all'
  branch.value = 'all'
  typeFilter.value = 'all'
  statusFilter.value = 'active'
  search.value = ''
  searchInput.value = ''
}

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
const departmentColumns: TableColumnDef<DepartmentRow>[] = [
  { key: 'department', label: 'Department', value: (r) => r.name ?? '' },
  { key: 'code', label: 'Code', defaultVisible: false, value: (r) => r.code ?? '' },
  {
    key: 'type',
    label: 'Type',
    defaultVisible: false,
    value: (r) => r.department_type ?? '',
  },
  { key: 'placement', label: 'Placement', value: (r) => departmentScopeLabel(r) },
  { key: 'leader', label: 'Leader', value: (r) => r.leader_name ?? '' },
  { key: 'members', label: 'Members', value: (r) => r.member_count },
  {
    key: 'status',
    label: 'Status',
    defaultVisible: false,
    value: (r) => r.status ?? '',
  },
  {
    key: 'parent',
    label: 'Level above',
    defaultVisible: false,
    value: (r) => r.parent_name ?? '',
  },
]
const {
  visibleKeys: departmentVisibleKeys,
  orderedVisibleColumns: departmentVisibleColumns,
  isVisible: departmentColumnVisible,
} = useColumnVisibility('departments', departmentColumns)

const exportingDepartments = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportDepartmentsCsv(): Promise<void> {
  exportingDepartments.value = true
  try {
    const all = await fetchAllPages<DepartmentRow>((page) =>
      api.get<Paginated<DepartmentRow>>('/api/departments', {
        query: { ...query.value, page, limit: 200 },
      }),
    )
    const cols: TableColumnDef<DepartmentRow>[] = departmentVisibleColumns.value
    downloadCsv(
      `departments-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingDepartments.value = false
  }
}

const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
const createBranchOptions = computed(() => [
  { label: 'Area-wide (no branch)', value: '' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
</script>

<template>
  <div>
    <PageHeader
      title="Departments"
      description="Ministry units, area Groups and Sunday School classes — with their members, within the branches this account can see."
    />
    <SectionHubTabs group="office" active="/departments" />

    <DashboardStrip :items="stripItems" />

    <UCard>
      <div class="flex flex-wrap items-center gap-2">
        <UInput
          v-model="searchInput"
          icon="i-lucide-search"
          placeholder="Search department name"
          aria-label="Search departments"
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
        <UButton
          v-if="activeFilterCount > 0"
          color="neutral"
          variant="ghost"
          icon="i-lucide-x"
          label="Clear all"
          aria-label="Clear all filters"
          @click="clearAllFilters"
        />
        <ColumnVisibilityMenu
          v-model="departmentVisibleKeys"
          :columns="departmentColumns"
        />
        <div
          class="inline-flex rounded-lg border border-gray-200 p-0.5 dark:border-gray-800"
          role="group"
          aria-label="Department view"
        >
          <UButton
            size="xs"
            :color="viewMode === 'table' ? 'primary' : 'neutral'"
            :variant="viewMode === 'table' ? 'solid' : 'ghost'"
            icon="i-lucide-table"
            label="Table"
            @click="viewMode = 'table'"
          />
          <UButton
            size="xs"
            :color="viewMode === 'tree' ? 'primary' : 'neutral'"
            :variant="viewMode === 'tree' ? 'solid' : 'ghost'"
            icon="i-lucide-list-tree"
            label="Tree"
            @click="viewMode = 'tree'"
          />
        </div>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          :loading="exportingDepartments"
          aria-label="Export filtered departments as CSV"
          @click="exportDepartmentsCsv"
        />
        <USelect
          v-model="limit"
          :items="pageSizeOptions"
          class="w-28"
          aria-label="Rows per page"
        />
      </div>

      <div
        v-if="activeFilterChips.length > 0"
        class="mt-3 flex flex-wrap gap-1.5"
        aria-label="Active filters"
      >
        <span
          v-for="chip in activeFilterChips"
          :key="chip.key"
          class="inline-flex items-center rounded-full bg-afc-50 px-2.5 py-1 text-xs font-medium text-afc-800 ring-1 ring-afc-200 dark:bg-afc-900 dark:text-afc-200"
        >
          <button
            type="button"
            class="inline-flex items-center gap-1"
            :aria-label="`Remove filter ${chip.label}`"
            @click="clearOneFilter(chip.key)"
          >
            {{ chip.label }}
            <UIcon name="i-lucide-x" class="size-3" />
          </button>
        </span>
      </div>

      <div
        v-if="showFilters"
        class="mt-3 rounded-lg border border-gray-200 p-4 dark:border-gray-800"
      >
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <UFormField label="Type">
            <USelect
              v-model="typeFilter"
              :items="typeOptions"
              class="w-full"
              aria-label="Filter by type"
            />
          </UFormField>
          <UFormField label="Status">
            <USelect
              v-model="statusFilter"
              :items="statusOptions"
              class="w-full"
              aria-label="Filter by status"
            />
          </UFormField>
          <UFormField label="Area">
            <EntitySelect
              v-model="area"
              :items="areaFilterOptions"
              placeholder="All areas…"
              class="w-full"
              aria-label="Filter by area"
            />
          </UFormField>
          <UFormField label="Zone">
            <EntitySelect
              v-model="zone"
              :items="zoneOptions"
              placeholder="All zones…"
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
      </div>

      <div v-if="canCreateGroup" class="mt-3 flex flex-wrap justify-end gap-2">
        <UButton
          v-if="isAreaTeam"
          label="Seed ministry units"
          icon="i-lucide-sprout"
          color="neutral"
          variant="outline"
          :loading="seedSaving"
          @click="seedMinistries"
        />
        <UButton
          label="New ministry"
          icon="i-lucide-plus"
          @click="openCreate('ministry')"
        />
        <UButton
          label="New group"
          icon="i-lucide-users"
          color="neutral"
          variant="outline"
          @click="openCreate('group')"
        />
      </div>

      <UModal :dismissible="false" v-model:open="showCreate" :title="createTitle">
        <p class="text-sm text-gray-500">
          {{ createKind === 'ministry' ? ministryBlurb : groupBlurb }}
        </p>
        <div class="mt-4 grid gap-3 sm:grid-cols-2">
          <UFormField label="Name" required>
            <UInput v-model="groupName" class="w-full" />
          </UFormField>
          <UFormField label="Code" required hint="Capitals, digits, dashes">
            <UInput v-model="groupCode" class="w-full" placeholder="USHERS" />
          </UFormField>
          <UFormField v-if="createKind === 'ministry'" label="Ministry type" required>
            <USelect v-model="groupType" :items="ministryTypeOptions" class="w-full" />
          </UFormField>
          <UFormField label="Branch" :required="false" hint="Blank = zone or area-wide">
            <EntitySelect
              v-model="groupBranch"
              :items="createBranchOptions"
              placeholder="No branch (zone/area-wide)"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="groupBranch === ''"
            label="Zone"
            hint="Zone placement spans this zone's branches. Blank = area-wide."
          >
            <EntitySelect
              v-model="groupZone"
              :items="createZoneOptions"
              placeholder="No zone (area-wide)"
              class="w-full"
              aria-label="Department zone"
            />
          </UFormField>
          <UFormField
            v-if="createKind === 'group' && groupZone === ''"
            label="Area"
            hint="Required only when no branch or zone is chosen (area-wide)"
          >
            <EntitySelect
              v-model="groupArea"
              :items="areaOptions"
              placeholder="Select area…"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-else-if="groupBranch === '' && groupZone === ''"
            label="Area"
            hint="Optional when a branch or zone is set"
          >
            <EntitySelect
              v-model="groupArea"
              :items="areaOptions"
              placeholder="Select area…"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Parent department (level above)"
            hint="Optional — link a branch group to its zone group, and a zone group to the area group."
          >
            <EntitySelect
              v-model="groupParent"
              :items="parentOptions"
              placeholder="No parent department"
              class="w-full"
              aria-label="Parent department"
            />
          </UFormField>
          <UFormField
            :label="createKind === 'ministry' ? 'Ministry leader' : 'Group leader'"
            hint="Optional — member of the church database"
          >
            <EntitySelect
              v-model="groupLeader"
              :items="personOptions"
              placeholder="Type a name to search…"
              :loading="personPending"
              server-search
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Description" class="sm:col-span-2">
            <UTextarea v-model="groupDescription" class="w-full" :rows="2" />
          </UFormField>
        </div>
        <p
          v-if="groupMessage !== ''"
          class="mt-3 text-sm"
          :class="groupIsError ? 'text-red-600' : 'text-green-700'"
        >
          {{ groupMessage }}
        </p>
        <template #footer>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showCreate = false"
            />
            <UButton
              :label="createKind === 'ministry' ? 'Create ministry' : 'Create group'"
              icon="i-lucide-plus"
              :loading="groupSaving"
              @click="submitGroup"
            />
          </div>
        </template>
      </UModal>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load departments"
        :description="error.message"
      />

      <UAlert
        v-if="viewMode === 'tree' && treeError"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load the department tree"
        :description="treeError.message"
      />

      <div
        v-if="viewMode === 'table' ? pending : treePending"
        class="mt-8 flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <EmptyState
        v-else-if="viewMode === 'table' ? rows.length === 0 : treeRows.length === 0"
        title="No departments match these filters"
        description="Clear a filter. Departments themselves are board-shaped data — membership is managed on the department page."
      />

      <div
        v-else-if="viewMode === 'tree'"
        class="mt-4 rounded-xl border border-gray-200 p-3 dark:border-gray-800"
        role="tree"
        aria-label="Department hierarchy tree"
      >
        <p class="mb-2 text-xs text-gray-500 dark:text-gray-400">
          Hierarchy tree — departments nested under their linked level above (Area → Zone
          → Branch), with placement shown on each row.
        </p>
        <ul class="space-y-1">
          <li
            v-for="item in treeRows"
            :key="item.row.id"
            role="treeitem"
            :aria-level="item.depth + 1"
            :aria-expanded="true"
          >
            <div
              class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg py-1.5 pr-2 hover:bg-gray-50 dark:hover:bg-gray-900/60"
              :style="{ paddingLeft: `${8 + item.depth * 24}px` }"
            >
              <UIcon
                :name="
                  item.depth > 0 ? 'i-lucide-corner-down-right' : 'i-lucide-building-2'
                "
                class="size-3.5 shrink-0 text-gray-400"
              />
              <NuxtLink
                :to="`/departments/${item.row.id}`"
                class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
              >
                {{ item.row.name }}
              </NuxtLink>
              <UBadge color="neutral" variant="subtle" size="xs" class="capitalize">
                {{ item.row.department_type }}
              </UBadge>
              <span class="text-xs text-gray-500 dark:text-gray-400">
                {{ departmentScopeLabel(item.row) }}
              </span>
              <span
                v-if="item.row.leader_name"
                class="text-xs text-gray-500 dark:text-gray-400"
              >
                · Leader: {{ item.row.leader_name }}
              </span>
              <span class="text-xs text-gray-500 dark:text-gray-400">
                · {{ item.row.member_count }} member{{
                  item.row.member_count === 1 ? '' : 's'
                }}
              </span>
              <span
                v-if="item.row.status !== 'active'"
                class="text-xs capitalize text-amber-600 dark:text-amber-400"
              >
                · {{ item.row.status }}
              </span>
            </div>
          </li>
        </ul>
      </div>

      <div v-else class="mt-4 overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th
                v-if="departmentColumnVisible('department')"
                class="px-3 py-2 font-medium"
              >
                Department
              </th>
              <th v-if="departmentColumnVisible('code')" class="px-3 py-2 font-medium">
                Code
              </th>
              <th v-if="departmentColumnVisible('type')" class="px-3 py-2 font-medium">
                Type
              </th>
              <th
                v-if="departmentColumnVisible('placement')"
                class="px-3 py-2 font-medium"
              >
                Placement
              </th>
              <th v-if="departmentColumnVisible('leader')" class="px-3 py-2 font-medium">
                Leader
              </th>
              <th v-if="departmentColumnVisible('members')" class="px-3 py-2 font-medium">
                Members
              </th>
              <th v-if="departmentColumnVisible('status')" class="px-3 py-2 font-medium">
                Status
              </th>
              <th v-if="departmentColumnVisible('parent')" class="px-3 py-2 font-medium">
                Level above
              </th>
              <th class="px-3 py-2"><span class="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="department in rows"
              :key="department.id"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td v-if="departmentColumnVisible('department')" class="px-3 py-3">
                <NuxtLink
                  :to="`/departments/${department.id}`"
                  class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                >
                  {{ department.name }}
                </NuxtLink>
                <p class="text-xs capitalize text-gray-500 dark:text-gray-400">
                  {{ department.department_type }}
                </p>
              </td>
              <td
                v-if="departmentColumnVisible('code')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ department.code || '—' }}
              </td>
              <td
                v-if="departmentColumnVisible('type')"
                class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
              >
                {{ department.department_type }}
              </td>
              <td
                v-if="departmentColumnVisible('placement')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ departmentScopeLabel(department) }}
              </td>
              <td
                v-if="departmentColumnVisible('leader')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                <span>{{ department.leader_name || '—' }}</span>
                <span
                  v-if="department.leader_name"
                  class="block text-xs text-gray-500 dark:text-gray-400"
                >
                  {{ departmentScopeLabel(department) }} leader
                </span>
              </td>
              <td
                v-if="departmentColumnVisible('members')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ department.member_count }}
              </td>
              <td v-if="departmentColumnVisible('status')" class="px-3 py-3">
                <UBadge
                  :color="department.status === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                  class="capitalize"
                >
                  {{ department.status }}
                </UBadge>
              </td>
              <td
                v-if="departmentColumnVisible('parent')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                <NuxtLink
                  v-if="department.parent_department"
                  :to="`/departments/${department.parent_department}`"
                  class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                >
                  {{ department.parent_name || 'Linked' }}
                </NuxtLink>
                <span v-else>—</span>
              </td>
              <td class="px-3 py-3 text-right">
                <UButton
                  :to="`/departments/${department.id}`"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-arrow-right"
                  aria-label="Open department"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div
        v-if="viewMode === 'table' && total > limit"
        class="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm"
      >
        <p class="text-gray-500 dark:text-gray-400">
          {{ total }} departments · page {{ page }} of {{ pageCount }}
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
  </div>
</template>
