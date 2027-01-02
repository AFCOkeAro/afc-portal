<script setup lang="ts">
import {
  COLLECTIONS,
  OUTREACH_LOCATION_CATEGORIES,
  OUTREACH_LOCATION_CATEGORY_LABELS,
  OUTREACH_LOCATION_OWNERSHIP,
  OUTREACH_VISITING_DAYS,
} from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * AVS — outreach mission fields (AFC-841) with AFC-900 tabs.
 *
 * Bible Study Centres are the wrong register for this surface (and /bscs
 * has no index page), so AVS lists mission fields — schools
 * (primary/secondary, private or government), prisons, skills centres,
 * hospitals and other fields — each with its contact person and visiting
 * days. Two tabs share the one page: Outreach List (the visited-locations
 * register — not the /visitors newcomer route) and Secretaries (the AVS
 * secretary table — one row per assigned secretary with their visited
 * schools, AFC-913 — not the departments register). Tab is
 * `?tab=` so each tab deep-links (events detail precedent). Data paths
 * are unchanged: GET /api/outreach-locations plus the scoped secretary
 * junction endpoints, now including GET /api/outreach-secretaries for the
 * whole-table read.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()
const { branchOptions } = useBranchOptions()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

const TABS = [
  { id: 'locations', label: 'Outreach List', icon: 'i-lucide-list-plus' },
  { id: 'secretaries', label: 'Secretaries', icon: 'i-lucide-clipboard-list' },
  { id: 'weekly', label: 'Weekly Reports', icon: 'i-lucide-clipboard-check' },
  { id: 'quarterly', label: 'Quarterly Report', icon: 'i-lucide-file-text' },
] as const

type TabId = (typeof TABS)[number]['id']

const tab = computed<TabId>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return TABS.some((entry) => entry.id === value) ? (value as TabId) : 'locations'
})

function goTab(next: TabId): void {
  void router.replace({ query: { ...route.query, tab: next } })
}

interface OutreachLocationSecretary {
  id: string
  person: string | null
  name: string | null
}

interface OutreachLocation {
  id: string
  branch: string | null
  branch_name?: string | null
  name: string
  category: string
  address: string | null
  geo_lat?: number | null
  geo_lng?: number | null
  ownership: string
  contact_name: string | null
  contact_phone: string | null
  visiting_days: string | null
  status?: string
  notes: string | null
  created_at?: string | null
  secretaries?: OutreachLocationSecretary[]
}

interface SecretaryAssignment {
  id: string
  person: string | null
  name: string | null
}

interface SecretarySchool {
  id: string
  name: string
}

interface SecretaryRow {
  person: string
  name: string
  schools: SecretarySchool[]
}

const canManage = computed(() => permissions.can(COLLECTIONS.outreachLocations, 'create'))
const canUpdateLocation = computed(() =>
  permissions.can(COLLECTIONS.outreachLocations, 'update'),
)
const canDeleteLocation = computed(() =>
  permissions.can(COLLECTIONS.outreachLocations, 'delete'),
)

const CATEGORY_LABELS: Record<string, string> = OUTREACH_LOCATION_CATEGORY_LABELS

const categoryFilter = ref('all')
const statusFilter = ref('all')
const searchTerm = ref('')
const branchFilter = ref('all')
const sortField = ref<
  'name' | 'category' | 'ownership' | 'branch' | 'contact' | 'visiting' | 'status'
>('name')
const sortDirection = ref<'asc' | 'desc'>('asc')
const statusFilterItems = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
]
const branchFilterOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...branchOptions.value,
])
const sortOptions = [
  { label: 'Location A–Z', value: 'name' },
  { label: 'Category', value: 'category' },
  { label: 'Type', value: 'ownership' },
  { label: 'Branch', value: 'branch' },
  { label: 'Contact', value: 'contact' },
  { label: 'Visiting days', value: 'visiting' },
  { label: 'Status', value: 'status' },
]
function toggleSort(field: typeof sortField.value): void {
  if (sortField.value === field) {
    sortDirection.value = sortDirection.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortField.value = field
    sortDirection.value = 'asc'
  }
}
const visibleLocations = computed<OutreachLocation[]>(() => {
  const needle = searchTerm.value.trim().toLowerCase()
  const rows = locations.value.filter((location: OutreachLocation) => {
    if (branchFilter.value !== 'all' && (location.branch ?? '') !== branchFilter.value) {
      return false
    }
    if (!needle) return true
    const secretaryText =
      assignments.value[location.id]
        ?.map((entry: SecretaryAssignment) => entry.name ?? '')
        .join(' ') ?? ''
    return [
      location.name,
      location.category,
      categoryLabel(location.category),
      location.address,
      location.branch_name,
      location.contact_name,
      location.contact_phone,
      location.visiting_days,
      location.ownership,
      secretaryText,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle))
  })
  const direction = sortDirection.value === 'asc' ? 1 : -1
  return [...rows].sort((a: OutreachLocation, b: OutreachLocation) => {
    const access = (row: OutreachLocation): string => {
      switch (sortField.value) {
        case 'category':
          return categoryLabel(row.category)
        case 'ownership':
          return row.ownership === 'public' ? 'Government' : 'Private'
        case 'branch':
          return row.branch_name ?? 'Area-wide'
        case 'contact':
          return row.contact_name ?? ''
        case 'visiting':
          return row.visiting_days ?? ''
        case 'status':
          return row.status ?? 'active'
        default:
          return row.name
      }
    }
    return access(a).localeCompare(access(b)) * direction
  })
})
const locations = ref<OutreachLocation[]>([])
const locationsPending = ref(false)
const locationsError = ref('')
const openLocation = ref<string | null>(null)
const assignments = ref<Record<string, SecretaryAssignment[]>>({})
const showLocationModal = ref(false)
const editingLocationId = ref<string | null>(null)
const locationForm = ref({
  branch: '',
  name: '',
  category: 'primary_school',
  address: '',
  ownership: 'private',
  contact_name: '',
  contact_phone: '',
  visiting_days: [] as string[],
  notes: '',
  status: 'active',
})
const locationSaving = ref(false)
const locationError = ref('')
const editingLocation = computed(
  () =>
    locations.value.find((row: OutreachLocation) => row.id === editingLocationId.value) ??
    null,
)
async function onSchoolLocationSaved(): Promise<void> {
  await loadLocations()
}

function parseVisitingDays(value: string | null | undefined): string[] {
  if (!value) return []
  const raw = String(value)
  return OUTREACH_VISITING_DAYS.filter((day) => {
    const prefix = day.slice(0, 3)
    const re = new RegExp(`\\b${prefix}[a-z]*\\b`, 'i')
    return raw.split(',').some((part) => re.test(part.trim()))
  })
}

function toggleVisitDay(day: string): void {
  const current = locationForm.value.visiting_days
  locationForm.value.visiting_days = current.includes(day)
    ? current.filter((entry: string) => entry !== day)
    : [...current, day]
}

function openCreateLocation(): void {
  editingLocationId.value = null
  locationForm.value = {
    branch: '',
    name: '',
    category: 'primary_school',
    address: '',
    ownership: 'private',
    contact_name: '',
    contact_phone: '',
    visiting_days: [],
    notes: '',
    status: 'active',
  }
  locationError.value = ''
  showLocationModal.value = true
}

function openEditLocation(row: OutreachLocation): void {
  editingLocationId.value = row.id
  locationForm.value = {
    branch: row.branch ?? '',
    name: row.name,
    category: row.category,
    address: row.address ?? '',
    ownership: row.ownership,
    contact_name: row.contact_name ?? '',
    contact_phone: row.contact_phone ?? '',
    visiting_days: parseVisitingDays(row.visiting_days),
    notes: row.notes ?? '',
    status: row.status ?? 'active',
  }
  locationError.value = ''
  showLocationModal.value = true
}
const assignPerson = ref<Record<string, string>>({})
const assignSaving = ref(false)
const assignError = ref('')
const secretaryLocationId = ref('all')
const newSecretaryLocation = ref('')
const secretaryTable = ref<SecretaryRow[]>([])
const secretaryTablePending = ref(false)
const rowSchool = ref<Record<string, string>>({})

const categoryItems = computed(() => [
  { label: 'All categories', value: 'all' },
  ...OUTREACH_LOCATION_CATEGORIES.map((category: string) => ({
    label: CATEGORY_LABELS[category] ?? category,
    value: category,
  })),
])

const secretaryLocationOptions = computed(() => [
  { label: 'All secretaries', value: 'all' },
  ...locations.value.map((location: OutreachLocation) => ({
    label: location.name,
    value: location.id,
  })),
])

const assignLocationOptions = computed(() =>
  locations.value.map((location: OutreachLocation) => ({
    label: location.name,
    value: location.id,
  })),
)

const secretaryLocation = computed(
  () =>
    locations.value.find(
      (location: OutreachLocation) => location.id === secretaryLocationId.value,
    ) ?? null,
)

const secretaryTableRows = computed(() =>
  secretaryLocationId.value === 'all'
    ? secretaryTable.value
    : secretaryTable.value.filter((row: SecretaryRow) =>
        row.schools.some(
          (school: SecretarySchool) => school.id === secretaryLocationId.value,
        ),
      ),
)

function unassignedLocations(row: SecretaryRow): { label: string; value: string }[] {
  return locations.value
    .filter(
      (location: OutreachLocation) =>
        !row.schools.some((school: SecretarySchool) => school.id === location.id),
    )
    .map((location: OutreachLocation) => ({
      label: location.name,
      value: location.id,
    }))
}

async function loadLocations(): Promise<void> {
  locationsPending.value = true
  locationsError.value = ''
  try {
    const query: Record<string, string> = {}
    if (categoryFilter.value !== 'all') query.category = categoryFilter.value
    if (statusFilter.value !== 'all') query.status = statusFilter.value
    const res = await api.get<{ data: OutreachLocation[] }>('/api/outreach-locations', {
      query,
    })
    locations.value = res.data ?? []
    const loadedAssignments: Record<string, SecretaryAssignment[]> = {}
    for (const location of locations.value) {
      loadedAssignments[location.id] = (location.secretaries ?? []).map(
        (secretary: OutreachLocationSecretary) => ({
          id: secretary.id,
          person: secretary.person,
          name: secretary.name,
        }),
      )
    }
    assignments.value = loadedAssignments
  } catch (cause) {
    locationsError.value =
      (cause as { message?: string }).message ?? 'Could not load locations'
  } finally {
    locationsPending.value = false
  }
}

async function loadSecretaryTable(): Promise<void> {
  secretaryTablePending.value = true
  try {
    const res = await api.get<{ data: SecretaryRow[] }>('/api/outreach-secretaries')
    secretaryTable.value = res.data ?? []
  } catch (cause) {
    assignError.value =
      (cause as { message?: string }).message ?? 'Could not load secretaries'
  } finally {
    secretaryTablePending.value = false
  }
}

async function loadAssignments(id: string): Promise<void> {
  try {
    const res = await api.get<{ data: { secretaries: SecretaryAssignment[] } }>(
      `/api/outreach-locations/${id}`,
    )
    assignments.value = { ...assignments.value, [id]: res.data.secretaries ?? [] }
  } catch (cause) {
    assignError.value =
      (cause as { message?: string }).message ?? 'Could not load secretaries'
  }
}

async function saveLocation(): Promise<void> {
  if (locationForm.value.name.trim() === '') {
    locationError.value = 'Name the location.'
    return
  }
  locationSaving.value = true
  locationError.value = ''
  const form = locationForm.value
  const payload = {
    ...(form.branch === '' ? { branch: null } : { branch: form.branch }),
    name: form.name.trim(),
    category: form.category,
    address: form.address.trim() === '' ? null : form.address.trim(),
    ownership: form.ownership,
    contact_name: form.contact_name.trim() === '' ? null : form.contact_name.trim(),
    contact_phone: form.contact_phone.trim() === '' ? null : form.contact_phone.trim(),
    visiting_days: form.visiting_days.length > 0 ? form.visiting_days.join(', ') : null,
    notes: form.notes.trim() === '' ? null : form.notes.trim(),
    status: form.status,
  }
  try {
    if (editingLocationId.value) {
      await api.patch(`/api/outreach-locations/${editingLocationId.value}`, payload)
    } else {
      // Create accepts the same shape; branch omitted/nullable is handled server-side.
      await api.post('/api/outreach-locations', payload)
    }
    showLocationModal.value = false
    editingLocationId.value = null
    await loadLocations()
  } catch (cause) {
    locationError.value =
      (cause as { message?: string }).message ?? 'Could not save the location'
  } finally {
    locationSaving.value = false
  }
}

async function toggleLocationStatus(row: OutreachLocation): Promise<void> {
  locationsError.value = ''
  try {
    await api.patch(`/api/outreach-locations/${row.id}`, {
      status: (row.status ?? 'active') === 'active' ? 'inactive' : 'active',
    })
    await loadLocations()
  } catch (cause) {
    locationsError.value =
      (cause as { message?: string }).message ?? 'Could not update the location status'
  }
}

async function deleteLocation(row: OutreachLocation): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Delete “${row.name}”? Its secretary assignments are removed too.`)
  ) {
    return
  }
  locationsError.value = ''
  try {
    await api.remove(`/api/outreach-locations/${row.id}`)
    if (openLocation.value === row.id) openLocation.value = null
    await loadLocations()
    await loadSecretaryTable()
  } catch (cause) {
    locationsError.value =
      (cause as { message?: string }).message ?? 'Could not delete the location'
  }
}

async function assignSecretary(locationId: string): Promise<void> {
  const person = assignPerson.value[locationId] ?? ''
  if (person === '') {
    assignError.value = 'Choose the secretary to assign.'
    return
  }
  if (locationId === '' || locationId === 'all') {
    assignError.value = 'Choose the location to assign to.'
    return
  }
  assignSaving.value = true
  assignError.value = ''
  try {
    await api.post(`/api/outreach-locations/${locationId}/secretaries`, { person })
    assignPerson.value = { ...assignPerson.value, [locationId]: '' }
    await loadAssignments(locationId)
    await loadSecretaryTable()
  } catch (cause) {
    assignError.value =
      (cause as { message?: string }).message ?? 'Could not assign the secretary'
  } finally {
    assignSaving.value = false
  }
}

async function assignSchoolToPerson(person: string): Promise<void> {
  const locationId = rowSchool.value[person] ?? ''
  if (locationId === '') {
    assignError.value = 'Choose the school to add.'
    return
  }
  assignSaving.value = true
  assignError.value = ''
  try {
    await api.post(`/api/outreach-locations/${locationId}/secretaries`, { person })
    rowSchool.value = { ...rowSchool.value, [person]: '' }
    await loadAssignments(locationId)
    await loadSecretaryTable()
  } catch (cause) {
    assignError.value =
      (cause as { message?: string }).message ?? 'Could not assign the secretary'
  } finally {
    assignSaving.value = false
  }
}

async function unassignSecretary(
  locationId: string,
  person: string | null,
): Promise<void> {
  if (!person) return
  assignError.value = ''
  try {
    await api.remove(`/api/outreach-locations/${locationId}/secretaries`, {
      query: { person },
    })
    await loadAssignments(locationId)
    await loadSecretaryTable()
  } catch (cause) {
    assignError.value =
      (cause as { message?: string }).message ?? 'Could not unassign the secretary'
  }
}

function manageSecretaries(id: string): void {
  secretaryLocationId.value = id
  newSecretaryLocation.value = id
  goTab('secretaries')
}

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category
}

function secretaryNames(id: string): string {
  const rows = assignments.value[id] ?? []
  if (rows.length === 0) return 'No secretary assigned yet.'
  return rows.map((row: SecretaryAssignment) => row.name ?? 'Unknown').join(', ')
}

/* ---- AVS quarterly report ---- */
interface AvsQuarterlyReport {
  period: string
  period_label: string
  scope_key: string
  metrics: {
    new_schools_centres: number
    minister_count: number
    new_secretaries: number
    sunday_school_teachers: number
    secretaries_avs_members: number
    active_secretaries: number
    schools_with_secretaries: number
  }
  new_schools: Array<{
    id: string
    name: string
    category_label: string
    branch_name: string | null
    created_at: string | null
  }>
  new_secretary_names: string[]
  avs_secretary_names: string[]
  schools_with_secretaries: Array<{
    id: string
    name: string
    category_label: string
    branch_name: string | null
    contact_name: string | null
    contact_phone: string | null
    visiting_days: string | null
    secretary_names: string[]
  }>
  challenges: string
  victory_testimony: string
  branch_narratives?: Array<{
    branch: string
    branch_name: string | null
    challenges: string
    victory_testimony: string
  }>
  saved_at: string | null
}

const nowDate = new Date()
const quarterYear = ref(String(nowDate.getFullYear()))
const quarterNumber = ref(String(Math.floor(nowDate.getUTCMonth() / 3) + 1))
const quarterBranch = ref('')
const quarterZone = ref('')
const quarterArea = ref('')
const { data: zonesData } = await useAsyncData('avs-quarter-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones').catch(() => []),
)
const { data: areasData } = await useAsyncData('avs-quarter-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas').catch(() => []),
)
const quarterZoneOptions = computed(() => [
  { label: 'All zones', value: '' },
  ...(zonesData.value ?? []).map((zone) => ({ label: zone.name, value: zone.id })),
])
const quarterAreaOptions = computed(() => [
  { label: 'All areas', value: '' },
  ...(areasData.value ?? []).map((area) => ({ label: area.name, value: area.id })),
])
const quarterYearOptions = computed(() => {
  const current = new Date().getFullYear()
  return [0, 1, 2, 3].map((offset) => {
    const year = String(current - offset)
    return { label: year, value: year }
  })
})
const quarterNumberOptions = [
  { label: 'Q1 (Jan–Mar)', value: '1' },
  { label: 'Q2 (Apr–Jun)', value: '2' },
  { label: 'Q3 (Jul–Sep)', value: '3' },
  { label: 'Q4 (Oct–Dec)', value: '4' },
]
const quarterBranchOptions = computed(() => [
  { label: 'All branches (area-wide)', value: '' },
  ...branchOptions.value,
])
const quarterPeriod = computed(() => `${quarterYear.value}-Q${quarterNumber.value}`)
const quarterly = ref<AvsQuarterlyReport | null>(null)
const quarterlyPending = ref(false)
const quarterlyError = ref('')
const quarterlySaving = ref(false)
const quarterlyDone = ref('')
const quarterlyForm = ref({ challenges: '', victory_testimony: '' })

async function loadQuarterly(): Promise<void> {
  quarterlyPending.value = true
  quarterlyError.value = ''
  quarterlyDone.value = ''
  try {
    const res = await api.get<{ data: AvsQuarterlyReport }>(
      '/api/reports/avs-quarterly',
      {
        query: {
          quarter: quarterPeriod.value,
          ...(quarterBranch.value ? { branch: quarterBranch.value } : {}),
          ...(quarterZone.value ? { zone: quarterZone.value } : {}),
          ...(quarterArea.value ? { area: quarterArea.value } : {}),
        },
      },
    )
    quarterly.value = res.data
    quarterlyForm.value = {
      challenges: res.data.challenges ?? '',
      victory_testimony: res.data.victory_testimony ?? '',
    }
  } catch (cause) {
    quarterlyError.value =
      (cause as { message?: string }).message ?? 'Could not build the quarterly report'
  } finally {
    quarterlyPending.value = false
  }
}

async function saveQuarterly(): Promise<void> {
  quarterlySaving.value = true
  quarterlyError.value = ''
  quarterlyDone.value = ''
  try {
    await api.post('/api/reports/avs-quarterly', {
      quarter: quarterPeriod.value,
      ...(quarterBranch.value ? { branch: quarterBranch.value } : {}),
      ...(quarterZone.value ? { zone: quarterZone.value } : {}),
      ...(quarterArea.value ? { area: quarterArea.value } : {}),
      challenges: quarterlyForm.value.challenges,
      victory_testimony: quarterlyForm.value.victory_testimony,
    })
    quarterlyDone.value = 'Quarterly report narrative saved.'
    await loadQuarterly()
  } catch (cause) {
    quarterlyError.value =
      (cause as { message?: string }).message ?? 'Could not save the quarterly report'
  } finally {
    quarterlySaving.value = false
  }
}

onMounted(() => {
  void loadLocations()
  void loadSecretaryTable()
  if (tab.value === 'quarterly') void loadQuarterly()
})

watch([quarterYear, quarterNumber, quarterBranch, quarterZone, quarterArea], () => {
  if (tab.value === 'quarterly') void loadQuarterly()
})
function quarterlyExportUrl(format: 'docx' | 'pdf'): string {
  const params = new URLSearchParams()
  params.set('quarter', quarterPeriod.value)
  params.set('format', format)
  if (quarterBranch.value) params.set('branch', quarterBranch.value)
  if (quarterZone.value) params.set('zone', quarterZone.value)
  if (quarterArea.value) params.set('area', quarterArea.value)
  return `/api/reports/avs-quarterly-export?${params.toString()}`
}
function downloadQuarterly(format: 'docx' | 'pdf'): void {
  if (typeof window !== 'undefined') window.location.href = quarterlyExportUrl(format)
}
watch(tab, (value: TabId) => {
  if (value === 'quarterly' && !quarterly.value) void loadQuarterly()
})

watch([categoryFilter, statusFilter], () => {
  void loadLocations()
})

watch(
  locations,
  (rows: OutreachLocation[]) => {
    if (newSecretaryLocation.value === '' && rows.length > 0) {
      newSecretaryLocation.value = rows[0]?.id ?? ''
    }
    if (
      newSecretaryLocation.value !== '' &&
      !rows.some((row: OutreachLocation) => row.id === newSecretaryLocation.value)
    ) {
      newSecretaryLocation.value = rows[0]?.id ?? ''
    }
    if (
      secretaryLocationId.value !== 'all' &&
      !rows.some((row: OutreachLocation) => row.id === secretaryLocationId.value)
    ) {
      secretaryLocationId.value = 'all'
    }
  },
  { immediate: true },
)

watch(secretaryLocationId, (id: string) => {
  if (id !== '' && id !== 'all' && !assignments.value[id]) void loadAssignments(id)
})
</script>

<template>
  <div>
    <PageHeader
      title="AVS"
      description="Outreach mission fields — the Outreach List of visited locations plus their assigned secretaries."
    >
      <template #actions>
        <UButton
          to="/avs-weekly-report"
          target="_blank"
          size="sm"
          icon="i-lucide-clipboard-check"
          label="Record weekly report"
        />
        <UButton
          to="/reports/outreach"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-chart-column"
          label="Outreach & AVS report"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="outreach" active="/avs" />
    <nav aria-label="AVS sections" class="mt-4">
      <div
        class="flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
      >
        <button
          v-for="entry in TABS"
          :key="entry.id"
          type="button"
          :aria-current="tab === entry.id ? 'page' : undefined"
          :class="[
            'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm',
            tab === entry.id
              ? 'bg-primary-950 font-medium text-white'
              : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
          ]"
          @click="goTab(entry.id)"
        >
          <UIcon :name="entry.icon" class="size-4" />{{ entry.label }}
        </button>
      </div>
    </nav>

    <!-- OUTREACH LIST: the visited-locations register (not /visitors). -->
    <section v-if="tab === 'locations'" aria-label="Outreach List" class="mt-4">
      <UCard>
        <div class="flex flex-wrap items-end gap-2">
          <UFormField label="Search" class="min-w-56 flex-1">
            <UInput
              v-model="searchTerm"
              icon="i-lucide-search"
              placeholder="Location, contact, secretary, days…"
              aria-label="Search outreach locations"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Category" class="w-52">
            <USelect v-model="categoryFilter" :items="categoryItems" class="w-full" />
          </UFormField>
          <UFormField label="Branch" class="w-52">
            <USelect
              v-model="branchFilter"
              :items="branchFilterOptions"
              class="w-full"
              aria-label="Filter by branch"
            />
          </UFormField>
          <UFormField label="Status" class="w-36">
            <USelect
              v-model="statusFilter"
              :items="statusFilterItems"
              class="w-full"
              aria-label="Filter by status"
            />
          </UFormField>
          <UFormField label="Sort by" class="w-44">
            <USelect
              v-model="sortField"
              :items="sortOptions"
              class="w-full"
              aria-label="Sort outreach list"
            />
          </UFormField>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            :icon="
              sortDirection === 'asc'
                ? 'i-lucide-arrow-up-a-z'
                : 'i-lucide-arrow-down-z-a'
            "
            :label="sortDirection === 'asc' ? 'Asc' : 'Desc'"
            aria-label="Toggle sort direction"
            @click="sortDirection = sortDirection === 'asc' ? 'desc' : 'asc'"
          />
          <UButton
            v-if="canManage"
            class="ml-auto"
            label="Add location"
            icon="i-lucide-plus"
            @click="openCreateLocation"
          />
        </div>
        <p class="mt-2 text-xs text-gray-500">
          {{ visibleLocations.length }} of {{ locations.length }} location(s) shown
        </p>

        <p
          v-if="locationsPending"
          role="status"
          aria-live="polite"
          class="mt-4 text-sm text-gray-500"
        >
          Loading locations…
        </p>
        <p v-else-if="locationsError !== ''" class="mt-4 text-sm text-red-600">
          {{ locationsError }}
        </p>
        <div v-else-if="visibleLocations.length === 0" class="mt-4">
          <EmptyState
            title="No outreach locations match these filters"
            description="Clear the search or filters, or add the first mission field — a school, prison, skills centre or hospital."
          />
        </div>
        <div v-else class="mt-4 overflow-x-auto">
          <table
            v-table-standard
            class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
          >
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-3 py-2 font-medium">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800 dark:hover:text-gray-200"
                    @click="toggleSort('name')"
                  >
                    Location<span v-if="sortField === 'name'"
                      >{ sortDirection === 'asc' ? '▲' : '▼' }</span
                    >
                  </button>
                </th>
                <th class="px-3 py-2 font-medium">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800 dark:hover:text-gray-200"
                    @click="toggleSort('category')"
                  >
                    Category<span v-if="sortField === 'category'"
                      >{ sortDirection === 'asc' ? '▲' : '▼' }</span
                    >
                  </button>
                </th>
                <th class="px-3 py-2 font-medium">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800 dark:hover:text-gray-200"
                    @click="toggleSort('ownership')"
                  >
                    Type<span v-if="sortField === 'ownership'"
                      >{ sortDirection === 'asc' ? '▲' : '▼' }</span
                    >
                  </button>
                </th>
                <th class="px-3 py-2 font-medium">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800 dark:hover:text-gray-200"
                    @click="toggleSort('branch')"
                  >
                    Branch<span v-if="sortField === 'branch'"
                      >{ sortDirection === 'asc' ? '▲' : '▼' }</span
                    >
                  </button>
                </th>
                <th class="px-3 py-2 font-medium">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800 dark:hover:text-gray-200"
                    @click="toggleSort('contact')"
                  >
                    Contact<span v-if="sortField === 'contact'"
                      >{ sortDirection === 'asc' ? '▲' : '▼' }</span
                    >
                  </button>
                </th>
                <th class="px-3 py-2 font-medium">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800 dark:hover:text-gray-200"
                    @click="toggleSort('visiting')"
                  >
                    Visiting days<span v-if="sortField === 'visiting'"
                      >{ sortDirection === 'asc' ? '▲' : '▼' }</span
                    >
                  </button>
                </th>
                <th class="px-3 py-2 font-medium">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-800 dark:hover:text-gray-200"
                    @click="toggleSort('status')"
                  >
                    Status<span v-if="sortField === 'status'"
                      >{ sortDirection === 'asc' ? '▲' : '▼' }</span
                    >
                  </button>
                </th>
                <th class="px-3 py-2 font-medium">
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="location in visibleLocations"
                :key="location.id"
                class="align-top hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td class="px-3 py-3">
                  <p class="font-medium text-gray-900 dark:text-white">
                    {{ location.name }}
                  </p>
                  <p v-if="location.address" class="text-xs text-gray-500">
                    {{ location.address }}
                  </p>
                  <p class="text-xs text-gray-500">
                    Secretaries: {{ secretaryNames(location.id) }}
                  </p>
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{ categoryLabel(location.category) }}
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{ location.ownership === 'public' ? 'Government' : 'Private' }}
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{ location.branch_name || 'Area-wide' }}
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  <span>{{ location.contact_name || '—' }}</span>
                  <span v-if="location.contact_phone" class="block text-xs text-gray-500">
                    {{ location.contact_phone }}
                  </span>
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{ location.visiting_days || '—' }}
                </td>
                <td class="px-3 py-3">
                  <UBadge
                    :color="
                      (location.status ?? 'active') === 'active' ? 'success' : 'neutral'
                    "
                    variant="subtle"
                  >
                    {{ location.status ?? 'active' }}
                  </UBadge>
                </td>
                <td class="px-3 py-3">
                  <div class="flex flex-wrap justify-end gap-1">
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-clipboard-list"
                      label="Secretaries"
                      @click="manageSecretaries(location.id)"
                    />
                    <UButton
                      v-if="canUpdateLocation"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-pencil"
                      :aria-label="`Edit ${location.name}`"
                      @click="openEditLocation(location)"
                    />
                    <UButton
                      v-if="canUpdateLocation"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :icon="
                        (location.status ?? 'active') === 'active'
                          ? 'i-lucide-toggle-right'
                          : 'i-lucide-toggle-left'
                      "
                      :aria-label="`Set ${location.name} ${
                        (location.status ?? 'active') === 'active' ? 'inactive' : 'active'
                      }`"
                      @click="toggleLocationStatus(location)"
                    />
                    <UButton
                      v-if="canDeleteLocation"
                      size="xs"
                      color="error"
                      variant="ghost"
                      icon="i-lucide-trash-2"
                      :aria-label="`Delete ${location.name}`"
                      @click="deleteLocation(location)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UModal
        v-model:open="showLocationModal"
        :title="editingLocationId ? 'Edit location' : 'Add a location'"
        :dismissible="false"
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Name" class="sm:col-span-2" required>
              <UInput
                v-model="locationForm.name"
                placeholder="e.g. St Mary Primary School"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Category">
              <USelect
                v-model="locationForm.category"
                :items="
                  OUTREACH_LOCATION_CATEGORIES.map((category: string) => ({
                    label: categoryLabel(category),
                    value: category,
                  }))
                "
                class="w-full"
              />
            </UFormField>
            <UFormField label="Type">
              <USelect
                v-model="locationForm.ownership"
                :items="
                  OUTREACH_LOCATION_OWNERSHIP.map((ownership: string) => ({
                    label: ownership === 'public' ? 'Government (public)' : 'Private',
                    value: ownership,
                  }))
                "
                class="w-full"
              />
            </UFormField>
            <UFormField label="Branch">
              <USelect
                v-model="locationForm.branch"
                :items="branchOptions"
                placeholder="Area-wide"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Status">
              <USelect
                v-model="locationForm.status"
                :items="[
                  { label: 'Active', value: 'active' },
                  { label: 'Inactive', value: 'inactive' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Visiting days" class="sm:col-span-2">
              <div class="flex flex-wrap gap-1.5" role="group" aria-label="Visiting days">
                <UButton
                  v-for="day in OUTREACH_VISITING_DAYS"
                  :key="day"
                  size="xs"
                  :color="
                    locationForm.visiting_days.includes(day) ? 'primary' : 'neutral'
                  "
                  :variant="
                    locationForm.visiting_days.includes(day) ? 'solid' : 'outline'
                  "
                  :label="day"
                  :aria-pressed="locationForm.visiting_days.includes(day)"
                  @click="toggleVisitDay(day)"
                />
              </div>
            </UFormField>
            <UFormField label="Contact name">
              <UInput
                v-model="locationForm.contact_name"
                placeholder="e.g. Mrs Ade"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Contact phone">
              <PhoneInput
                v-model="locationForm.contact_phone"
                name="contact_phone"
                placeholder="803 123 4567"
              />
            </UFormField>
            <UFormField label="Address" class="sm:col-span-2">
              <UInput
                v-model="locationForm.address"
                placeholder="Street address"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Notes" class="sm:col-span-2">
              <UTextarea v-model="locationForm.notes" :rows="2" class="w-full" />
            </UFormField>
            <div
              v-if="editingLocationId"
              class="rounded-lg border border-gray-200 p-3 dark:border-gray-800 sm:col-span-2"
            >
              <p class="text-xs text-gray-500">
                <template
                  v-if="
                    editingLocation?.geo_lat != null && editingLocation?.geo_lng != null
                  "
                >
                  Map pin: {{ editingLocation.geo_lat }}, {{ editingLocation.geo_lng }}
                </template>
                <template v-else>No map pin set yet.</template>
              </p>
              <PhoneLocationButton
                class="mt-2"
                kind="school"
                :id="editingLocationId"
                :overwrite="true"
                label="Set school location from my phone"
                @saved="onSchoolLocationSaved"
              />
            </div>
          </div>
          <p v-if="locationError !== ''" class="mt-2 text-sm text-red-600">
            {{ locationError }}
          </p>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showLocationModal = false"
            />
            <UButton
              :label="editingLocationId ? 'Save changes' : 'Add location'"
              icon="i-lucide-save"
              :loading="locationSaving"
              @click="saveLocation"
            />
          </div>
        </template>
      </UModal>
    </section>

    <!-- SECRETARIES: AVS secretary table (AFC-913, not the departments register). -->
    <section v-else-if="tab === 'secretaries'" aria-label="Secretaries" class="mt-4">
      <UCard>
        <template #header>
          <h3 class="font-semibold">Secretaries</h3>
        </template>
        <p
          v-if="locationsPending || secretaryTablePending"
          role="status"
          aria-live="polite"
          class="text-sm text-gray-500"
        >
          Loading secretaries…
        </p>
        <p v-else-if="locations.length === 0" class="text-sm text-gray-500">
          Add a location on the Outreach List tab first, then assign its secretaries here.
        </p>
        <div v-else>
          <UFormField label="Location" class="max-w-md">
            <USelect
              v-model="secretaryLocationId"
              :items="secretaryLocationOptions"
              class="w-full"
            />
          </UFormField>
          <div v-if="secretaryLocation" class="mt-3 text-sm">
            <p v-if="secretaryLocation.contact_name || secretaryLocation.contact_phone">
              Contact: {{ secretaryLocation.contact_name ?? '—' }}
              <span v-if="secretaryLocation.contact_phone">
                · {{ secretaryLocation.contact_phone }}
              </span>
            </p>
            <p v-if="secretaryLocation.visiting_days" class="mt-1 text-gray-600">
              Visiting days: {{ secretaryLocation.visiting_days }}
            </p>
          </div>
          <p v-if="secretaryTableRows.length === 0" class="mt-3 text-sm text-gray-500">
            {{
              secretaryTable.length === 0
                ? 'No secretary assigned yet — add the first one below.'
                : 'No secretaries assigned to this location yet.'
            }}
          </p>
          <div v-else class="mt-3 overflow-x-auto">
            <table v-table-standard class="w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th scope="col" class="py-2 pr-3 font-medium">Secretary</th>
                  <th scope="col" class="py-2 pr-3 font-medium">Schools visited</th>
                  <th v-if="canManage" scope="col" class="py-2 font-medium">
                    Add a school
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in secretaryTableRows"
                  :key="row.person"
                  class="border-b border-gray-100 align-top last:border-0 dark:border-gray-800"
                >
                  <td class="py-2 pr-3 font-medium">
                    <span class="inline-flex items-center gap-2">
                      <PersonAvatar :name="row.name" size="xs" />
                      <span>{{ row.name }}</span>
                    </span>
                  </td>
                  <td class="py-2 pr-3">
                    <ul class="flex flex-wrap gap-1.5">
                      <li
                        v-for="school in row.schools"
                        :key="school.id"
                        class="flex items-center gap-1 rounded-full bg-gray-100 py-0.5 pl-2.5 pr-1 dark:bg-gray-900"
                      >
                        <span>{{ school.name }}</span>
                        <UButton
                          v-if="canManage"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-x"
                          class="rounded-full"
                          :aria-label="`Unassign ${row.name} from ${school.name}`"
                          @click="unassignSecretary(school.id, row.person)"
                        />
                      </li>
                    </ul>
                  </td>
                  <td v-if="canManage" class="py-2">
                    <div class="flex min-w-52 flex-wrap items-end gap-2">
                      <USelect
                        v-model="rowSchool[row.person]"
                        :items="unassignedLocations(row)"
                        placeholder="Choose a school…"
                        class="min-w-40 flex-1"
                      />
                      <UButton
                        size="sm"
                        label="Add"
                        icon="i-lucide-plus"
                        :loading="assignSaving"
                        @click="assignSchoolToPerson(row.person)"
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div
            v-if="canManage"
            class="mt-4 border-t border-gray-200 pt-3 dark:border-gray-800"
          >
            <h4 class="text-sm font-semibold">Add a secretary</h4>
            <p class="mt-0.5 text-xs text-gray-500">
              Anyone in the directory can be assigned — people with no school yet are
              added here.
            </p>
            <div class="mt-2 flex max-w-2xl flex-wrap items-end gap-2">
              <UFormField label="Secretary" class="min-w-52 flex-1">
                <EntitySelect
                  v-model="assignPerson[newSecretaryLocation]"
                  :items="personOptions"
                  placeholder="Type a name to search…"
                  :loading="personPending"
                  server-search
                  class="w-full"
                  @update:search-term="onPersonSearch"
                />
              </UFormField>
              <UFormField label="Location" class="min-w-52 flex-1">
                <USelect
                  v-model="newSecretaryLocation"
                  :items="assignLocationOptions"
                  placeholder="Choose a location…"
                  class="w-full"
                />
              </UFormField>
              <UButton
                label="Assign"
                icon="i-lucide-user-plus"
                :loading="assignSaving"
                @click="assignSecretary(newSecretaryLocation)"
              />
            </div>
          </div>
        </div>
      </UCard>
      <p v-if="assignError !== ''" class="mt-3 text-sm text-red-600">{{ assignError }}</p>
    </section>

    <section
      v-else-if="tab === 'weekly'"
      aria-label="Secretary weekly outreach reports"
      class="mt-4"
    >
      <div
        class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100"
      >
        <div>
          <p class="font-medium">Public secretary weekly report</p>
          <p class="text-xs opacity-80">
            Secretaries can fill this report from a public link without logging in, or
            from Telegram. Share this link: /avs-weekly-report
          </p>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-external-link"
          label="Open public form"
          to="/avs-weekly-report"
          target="_blank"
        />
      </div>
      <OutreachWeeklyReports />
    </section>

    <section
      v-else-if="tab === 'quarterly'"
      aria-label="AVS quarterly report"
      class="mt-4"
    >
      <UCard class="mb-4">
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Year">
            <USelect
              v-model="quarterYear"
              :items="quarterYearOptions"
              class="w-28"
              aria-label="Report year"
            />
          </UFormField>
          <UFormField label="Quarter">
            <USelect
              v-model="quarterNumber"
              :items="quarterNumberOptions"
              class="w-44"
              aria-label="Report quarter"
            />
          </UFormField>
          <UFormField label="Zone">
            <USelect
              v-model="quarterZone"
              :items="quarterZoneOptions"
              class="w-56"
              aria-label="Report zone"
            />
          </UFormField>
          <UFormField label="Area">
            <USelect
              v-model="quarterArea"
              :items="quarterAreaOptions"
              class="w-56"
              aria-label="Report area"
            />
          </UFormField>
          <UFormField label="Branch">
            <USelect
              v-model="quarterBranch"
              :items="quarterBranchOptions"
              class="w-56"
              aria-label="Report branch"
            />
          </UFormField>
          <UBadge color="info" variant="subtle" class="mb-1">
            {{ quarterPeriod }}
          </UBadge>
          <div class="mb-0.5 flex flex-wrap gap-2 sm:ml-auto">
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-down"
              label="DOCX"
              :disabled="quarterlyPending || !quarterly"
              @click="downloadQuarterly('docx')"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-down"
              label="PDF"
              :disabled="quarterlyPending || !quarterly"
              @click="downloadQuarterly('pdf')"
            />
          </div>
        </div>
      </UCard>

      <p v-if="quarterlyPending" class="text-sm text-gray-500">
        Building the quarterly report…
      </p>
      <UAlert
        v-else-if="quarterlyError"
        color="error"
        variant="subtle"
        title="Could not load the quarterly report"
        :description="quarterlyError"
      />
      <template v-else-if="quarterly">
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ScoreCard
            label="New schools / centres"
            :value="String(quarterly.metrics.new_schools_centres)"
            accent="blue"
          />
          <ScoreCard
            label="Ministers"
            :value="String(quarterly.metrics.minister_count)"
            accent="green"
          />
          <ScoreCard
            label="New secretaries"
            :value="String(quarterly.metrics.new_secretaries)"
            accent="violet"
          />
          <ScoreCard
            label="Sunday School teachers"
            :value="String(quarterly.metrics.sunday_school_teachers)"
            accent="teal"
          />
          <ScoreCard
            label="Secretaries (AVS members)"
            :value="String(quarterly.metrics.secretaries_avs_members)"
            accent="amber"
          />
          <ScoreCard
            label="Active secretaries"
            :value="String(quarterly.metrics.active_secretaries)"
            accent="rose"
          />
          <ScoreCard
            label="Schools/vocationals with secretaries"
            :value="String(quarterly.metrics.schools_with_secretaries)"
            accent="blue"
          />
        </div>

        <div class="mt-4 grid gap-4 lg:grid-cols-2">
          <UCard>
            <template #header>
              <h3 class="font-semibold">New schools &amp; centres</h3>
            </template>
            <p v-if="quarterly.new_schools.length === 0" class="text-sm text-gray-500">
              No new schools or centres were opened this quarter.
            </p>
            <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
              <li
                v-for="school in quarterly.new_schools"
                :key="school.id"
                class="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span class="font-medium">{{ school.name }}</span>
                <span class="text-xs text-gray-500">
                  {{ school.category_label }}
                  <template v-if="school.branch_name">
                    · {{ school.branch_name }}</template
                  >
                </span>
              </li>
            </ul>
          </UCard>
          <UCard>
            <template #header>
              <h3 class="font-semibold">Secretaries</h3>
            </template>
            <div class="space-y-3 text-sm">
              <div>
                <p class="text-xs uppercase tracking-wide text-gray-500">
                  New this quarter ({{ quarterly.new_secretary_names.length }})
                </p>
                <p class="mt-1 text-gray-700 dark:text-gray-300">
                  {{
                    quarterly.new_secretary_names.length > 0
                      ? quarterly.new_secretary_names.join(', ')
                      : 'None'
                  }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase tracking-wide text-gray-500">
                  Active secretaries who are AVS members ({{
                    quarterly.avs_secretary_names.length
                  }})
                </p>
                <p class="mt-1 text-gray-700 dark:text-gray-300">
                  {{
                    quarterly.avs_secretary_names.length > 0
                      ? quarterly.avs_secretary_names.join(', ')
                      : 'None'
                  }}
                </p>
              </div>
            </div>
          </UCard>
        </div>

        <UCard class="mt-4">
          <template #header>
            <h3 class="font-semibold">
              Schools &amp; vocationals with secretaries ({{
                quarterly.schools_with_secretaries.length
              }})
            </h3>
          </template>
          <p
            v-if="quarterly.schools_with_secretaries.length === 0"
            class="text-sm text-gray-500"
          >
            No schools or vocationals have assigned secretaries yet.
          </p>
          <div v-else class="overflow-x-auto">
            <table
              v-table-standard
              class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
            >
              <thead>
                <tr
                  class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  <th class="px-3 py-2 font-medium">School / vocational</th>
                  <th class="px-3 py-2 font-medium">Category</th>
                  <th class="px-3 py-2 font-medium">Branch</th>
                  <th class="px-3 py-2 font-medium">School contact</th>
                  <th class="px-3 py-2 font-medium">Visiting days</th>
                  <th class="px-3 py-2 font-medium">Secretaries</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="school in quarterly.schools_with_secretaries" :key="school.id">
                  <td class="px-3 py-2 font-medium">{{ school.name }}</td>
                  <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {{ school.category_label }}
                  </td>
                  <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {{ school.branch_name || 'Area-wide' }}
                  </td>
                  <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {{ school.contact_name || '—' }}
                    <span v-if="school.contact_phone" class="block text-xs text-gray-500">
                      {{ school.contact_phone }}
                    </span>
                  </td>
                  <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {{ school.visiting_days || '—' }}
                  </td>
                  <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {{ school.secretary_names.join(', ') }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <UCard class="mt-4">
          <template #header>
            <h3 class="font-semibold">Challenges &amp; victory experience / testimony</h3>
          </template>
          <div class="grid gap-3 lg:grid-cols-2">
            <UFormField label="Challenges">
              <UTextarea
                v-model="quarterlyForm.challenges"
                :rows="4"
                class="w-full"
                placeholder="Challenges faced this quarter…"
              />
            </UFormField>
            <UFormField label="Victory experience / testimony">
              <UTextarea
                v-model="quarterlyForm.victory_testimony"
                :rows="4"
                class="w-full"
                placeholder="Victories, experiences and testimonies…"
              />
            </UFormField>
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <UButton
              label="Save quarterly narrative"
              icon="i-lucide-save"
              :loading="quarterlySaving"
              :disabled="!canUpdateLocation"
              @click="saveQuarterly"
            />
            <span v-if="quarterlyDone" class="text-sm text-green-700">
              {{ quarterlyDone }}
            </span>
            <span v-if="quarterly.saved_at" class="text-xs text-gray-500">
              Last saved {{ new Date(quarterly.saved_at).toLocaleString() }}
            </span>
          </div>
        </UCard>
      </template>
    </section>
  </div>
</template>
