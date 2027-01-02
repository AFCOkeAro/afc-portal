<script setup lang="ts">
import {
  COLLECTIONS,
  isProfileVerificationDue,
  joinDateOf,
  toProperName,
  workerRoleLabelsWithoutYear,
} from '@afc/shared'
import { downloadXlsx, type XlsxSheetInput } from '~/utils/xlsx-writer'
import type {
  BranchSummary,
  BscSummary,
  DepartmentRow,
  Paginated,
  PersonRow,
} from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()
const showForm = ref(false)
/** AFC-897: the Forms hub links here with ?new=1 to open the create form directly. */
onMounted(() => {
  if (route.query.new !== undefined) showForm.value = true
})
const searchInput = ref('')
const search = ref('')
/** Free-text tag filter (comma-separated for several). Debounced like search. */
const tagInput = ref(queryParam('tags') ?? '')
const tagFilter = ref(queryParam('tags') ?? '')
/** Drill-down contract: branch/profile pages link here with ?branch=&status=. */
function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}
function queryParamArray(name: string, fallback: string[] = []): string[] {
  const value = route.query[name]
  const list = (Array.isArray(value) ? value : [value])
    .flatMap((entry) => String(entry ?? '').split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  return [...new Set(list.length > 0 ? list : fallback)]
}
const branchIds = ref<string[]>(queryParamArray('branch'))
const memberships = ref<string[]>(queryParamArray('membership_status'))
const departmentIds = ref<string[]>(queryParamArray('department'))
const statuses = ref<string[]>(queryParamArray('status', ['active']))
/** Dashboard deep-link filters (AFC-576): honoured by the list route. */
const genders = ref<string[]>(queryParamArray('gender'))
const zoneId = ref(queryParam('zone') ?? '')
const areaId = ref(queryParam('area') ?? '')
const ageBuckets = ref<string[]>(queryParamArray('age_bucket'))
/** Family link filter: unlinked shows people with no household, linked
 * shows only people already in a family. */
const householdFilterOptions = [
  { label: 'All people', value: 'all' },
  { label: 'Not in a family', value: 'unlinked' },
  { label: 'In a family', value: 'linked' },
]
const householdFilter = ref(queryParam('household') ?? 'all')
/** Annual profile-check report (AFC-1367 phase 3). */
const profileChecks = ref<string[]>(queryParamArray('profile_verification'))
/** Member-supplied overwrite review queue (member-claim-review). */
const reviewStates = ref<string[]>(queryParamArray('review_pending'))
const bscIds = ref<string[]>(queryParamArray('bsc'))
const contactChecks = ref<string[]>(queryParamArray('contact_verification'))
/** Hard-bounced email accounts (batch 54): find addresses blocked from sends. */
const emailBounceStates = ref<string[]>(queryParamArray('email_bounce'))
/** Multi-select bulk bar (create household, tag, archive). Selection is
 * page-local: changing filters or page clears it so staff never act on
 * rows they can no longer see. */
const selectedIds = ref<string[]>([])
const selectedSet = computed(() => new Set(selectedIds.value))
const pageIds = computed(() => rows.value.map((person: PersonRow) => person.id))
const pageSelected = computed(
  () =>
    pageIds.value.length > 0 &&
    pageIds.value.every((id: string) => selectedSet.value.has(id)),
)
const showBulkHousehold = ref(false)
const showBulkTags = ref(false)
const bulkTagsMode = ref<'add' | 'remove'>('add')
const bulkTagsInput = ref('')
const bulkHouseholdName = ref('')
const bulkHeadId = ref<string | undefined>(undefined)
/* Per-person family roles for the bulk household dialog. The head row is
 * locked to head_of_household; everyone else starts on the same age rule
 * the route applies (under 18 → child, otherwise relative) and stays
 * editable so spouses are named at creation, not on review. */
const bulkRoles = ref<
  Record<string, 'head_of_household' | 'spouse' | 'child' | 'relative'>
>({})
const bulkRoleOptions = [
  { label: 'Spouse', value: 'spouse' },
  { label: 'Child', value: 'child' },
  { label: 'Relative', value: 'relative' },
]
const bulkSelectedPeople = computed(() =>
  rows.value.filter((person: PersonRow) => selectedSet.value.has(person.id)),
)
function bulkDefaultRole(person: PersonRow): 'child' | 'relative' {
  return person.age !== null && person.age < 18 ? 'child' : 'relative'
}
function openBulkHousehold(): void {
  const head =
    bulkHeadId.value && selectedSet.value.has(bulkHeadId.value)
      ? bulkHeadId.value
      : undefined
  const next: Record<string, 'head_of_household' | 'spouse' | 'child' | 'relative'> = {}
  for (const person of rows.value) {
    if (!selectedSet.value.has(person.id)) continue
    next[person.id] = person.id === head ? 'head_of_household' : bulkDefaultRole(person)
  }
  bulkRoles.value = next
  showBulkHousehold.value = true
}
watch(bulkHeadId, (head: string | undefined) => {
  for (const person of rows.value) {
    if (!selectedSet.value.has(person.id)) continue
    if (person.id === head) bulkRoles.value[person.id] = 'head_of_household'
    else if (bulkRoles.value[person.id] === 'head_of_household') {
      bulkRoles.value[person.id] = bulkDefaultRole(person)
    }
  }
})
const bulkBusy = ref(false)
const bulkNotice = ref('')
const bulkError = ref('')
const showBulkArchive = ref(false)
const canBulkEdit = computed(() => permissions.can(COLLECTIONS.people, 'update'))
const canReadHouseholds = computed(() => permissions.can(COLLECTIONS.households, 'read'))
const canBulkHousehold = computed(
  () => canBulkEdit.value && permissions.can(COLLECTIONS.households, 'create'),
)
const bulkHeadOptions = computed(() =>
  rows.value
    .filter((person: PersonRow) => selectedSet.value.has(person.id))
    .map((person: PersonRow) => ({ label: fullName(person), value: person.id })),
)
const PEOPLE_SORT_KEYS = [
  'person',
  'contact',
  'email',
  'branch',
  'membership',
  'profile',
  'age',
  'status',
  'recent',
] as const
type PeopleSortKey = (typeof PEOPLE_SORT_KEYS)[number]
const initialSort = queryParam('sort')
const sortKey = ref<PeopleSortKey>(
  (PEOPLE_SORT_KEYS as readonly string[]).includes(initialSort ?? '')
    ? (initialSort as PeopleSortKey)
    : 'person',
)
/** Recent registrations read newest-first; every other key reads A-Z. */
const sortDir = ref<'asc' | 'desc'>(sortKey.value === 'recent' ? 'desc' : 'asc')
const compare = ref(queryParam('compare_prior_year') === 'true')
const groupBy = ref<'branch' | 'zone'>(
  queryParam('group_by') === 'zone' ? 'zone' : 'branch',
)
const dataYear = ref(queryParam('data_year') ?? String(new Date().getFullYear() - 1))
const page = ref(1)
const PAGE_SIZES = [10, 20, 25, 50, 100] as const
type PageSize = (typeof PAGE_SIZES)[number]
function initialPageSize(): PageSize {
  const wanted = Number(queryParam('limit'))
  return (PAGE_SIZES as readonly number[]).includes(wanted) ? (wanted as PageSize) : 25
}
const limit = ref<PageSize>(initialPageSize())

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

let tagTimer: ReturnType<typeof setTimeout> | undefined
watch(tagInput, (value: string) => {
  clearTimeout(tagTimer)
  tagTimer = setTimeout(() => {
    tagFilter.value = value.trim()
  }, 300)
})

watch(
  [
    branchIds,
    zoneId,
    areaId,
    bscIds,
    contactChecks,
    emailBounceStates,
    memberships,
    departmentIds,
    statuses,
    genders,
    ageBuckets,
    householdFilter,
    profileChecks,
    reviewStates,
    tagFilter,
    selectedIds,
    sortKey,
    sortDir,
    search,
    limit,
  ],
  () => {
    page.value = 1
  },
)

interface PeopleCompareRow {
  group: string
  group_name: string | null
  current: number
  prior: number
  delta: number
}

interface PeopleCompareResponse {
  data: {
    group_by: 'branch' | 'zone'
    data_year: number
    rows: PeopleCompareRow[]
    totals: { current: number; prior: number }
    has_data: boolean
  }
}

const compareQuery = computed(() => ({
  group_by: groupBy.value,
  data_year: dataYear.value,
  ...(compare.value ? { compare_prior_year: 'true' } : {}),
}))

const { data: compareData } = await useAsyncData(
  'people-compare',
  () => {
    if (!compare.value) return Promise.resolve(null)
    const year = Number(dataYear.value)
    if (!Number.isInteger(year)) return Promise.resolve(null)
    return api.get<PeopleCompareResponse>('/api/people/compare', {
      query: { group_by: groupBy.value, data_year: dataYear.value },
    })
  },
  { watch: [compare, compareQuery] },
)

const compareRows = computed(() => compareData.value?.data.rows ?? [])
const compareTotals = computed(() => compareData.value?.data.totals ?? null)
const compareHasData = computed(() => compareData.value?.data.has_data ?? false)
const compareCsvHref = computed(() => {
  const params = new URLSearchParams({
    group_by: groupBy.value,
    data_year: dataYear.value,
  })
  return `/api/people/compare.csv?${params.toString()}`
})

const PEOPLE_SORT_FIELDS: Record<string, string[]> = {
  person: ['last_name', 'first_name'],
  contact: ['phone'],
  email: ['email'],
  branch: ['branch'],
  membership: ['membership_status'],
  profile: ['profile_verified_at'],
  age: ['date_of_birth'],
  status: ['status'],
  recent: ['created_at'],
}

const peopleSortParam = computed(() => {
  const fields = PEOPLE_SORT_FIELDS[sortKey.value] ?? PEOPLE_SORT_FIELDS.person ?? []
  return fields.map((field) => (sortDir.value === 'desc' ? `-${field}` : field)).join(',')
})

function togglePeopleSort(key: string): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key as PeopleSortKey
    sortDir.value = key === 'recent' ? 'desc' : 'asc'
  }
}

function joinLabel(person: PersonRow): string {
  const iso = joinDateOf(person)
  if (!iso) return '—'
  const date = new Date(`${iso}T00:00:00`)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString()
}

const query = computed(() => ({
  page: page.value,
  limit: limit.value,
  ...(search.value ? { search: search.value } : {}),
  ...(branchIds.value.length > 0 ? { branch: branchIds.value.join(',') } : {}),
  ...(zoneId.value ? { zone: zoneId.value } : {}),
  ...(areaId.value ? { area: areaId.value } : {}),
  ...(bscIds.value.length > 0 ? { bsc: bscIds.value.join(',') } : {}),
  ...(memberships.value.length > 0
    ? { membership_status: memberships.value.join(',') }
    : {}),
  ...(departmentIds.value.length > 0
    ? { department: departmentIds.value.join(',') }
    : {}),
  ...(genders.value.length > 0 ? { gender: genders.value.join(',') } : {}),
  ...(tagFilter.value ? { tags: tagFilter.value } : {}),
  ...(ageBuckets.value.length > 0 ? { age_bucket: ageBuckets.value.join(',') } : {}),
  ...(householdFilter.value !== 'all' ? { household: householdFilter.value } : {}),
  ...(profileChecks.value.length > 0
    ? { profile_verification: profileChecks.value.join(',') }
    : {}),
  ...(reviewStates.value.length > 0
    ? { review_pending: reviewStates.value.join(',') }
    : {}),
  ...(contactChecks.value.length > 0
    ? { contact_verification: contactChecks.value.join(',') }
    : {}),
  ...(emailBounceStates.value.length > 0
    ? { email_bounce: emailBounceStates.value.join(',') }
    : {}),
  sort: peopleSortParam.value,
  ...(statuses.value.length > 0 ? { status: statuses.value.join(',') } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'people-list',
  () => api.get<Paginated<PersonRow>>('/api/people', { query: query.value }),
  { watch: [query] },
)

const rows = computed(() => data.value?.data ?? [])
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))

watch(limit, (size: PageSize) => {
  const next = { ...route.query, limit: String(size) }
  router.replace({ query: next })
})

const branches = await useAsyncData('people-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)
const zones = await useAsyncData('people-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)
const areas = await useAsyncData('people-areas', () =>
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

const departments = await useAsyncData('people-departments', () =>
  api.get<{ data: DepartmentRow[] }>('/api/departments'),
)

const departmentOptions = computed(() => [
  ...(departments.data.value?.data ?? []).map((row) => ({
    label: row.branch_name ? `${row.name} (${row.branch_name})` : row.name,
    value: row.id,
  })),
])

const branchOptions = computed(() => [
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
const bscs = await useAsyncData('people-bscs', () => api.get<BscSummary[]>('/api/bscs'))
const bscOptions = computed(() => [
  ...(bscs.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
const pageSizeOptions = computed(() =>
  PAGE_SIZES.map((size) => ({ label: String(size), value: size })),
)

const membershipOptions = [
  { label: 'Member', value: 'member' },
  { label: 'Regular attendee', value: 'regular_attendee' },
  { label: 'Visitor', value: 'visitor' },
  { label: 'Youth', value: 'youth' },
  { label: 'Child', value: 'child' },
  { label: 'Staff', value: 'staff' },
  { label: 'Inactive', value: 'inactive' },
]

const statusOptions = [
  { label: 'Active', value: 'active' },
  { label: 'Retired', value: 'retired' },
  { label: 'Archived', value: 'archived' },
  { label: 'Deceased', value: 'deceased' },
  { label: 'Left', value: 'left' },
  { label: 'Unknown', value: 'unknown' },
  { label: 'Disciplined', value: 'disciplined' },
]

const profileCheckOptions = [
  { label: 'Due / never verified', value: 'due' },
  { label: 'Verified this year', value: 'verified' },
  { label: 'Never verified', value: 'never' },
]

const reviewStateOptions = [
  { label: 'Pending office check', value: 'pending' },
  { label: 'Reviewed', value: 'reviewed' },
]

const contactCheckOptions = [
  { label: 'Email on record, unverified', value: 'unverified_email' },
  { label: 'Phone on record, unverified', value: 'unverified_phone' },
  { label: 'Verified (email or phone)', value: 'verified' },
]

const emailBounceOptions = [
  { label: 'Bounced — sending blocked', value: 'bounced' },
  { label: 'Not bounced', value: 'not_bounced' },
]

const genderOptions = [
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
  { label: 'Not recorded', value: 'unspecified' },
]

const ageBucketOrder = ['0-12', '13-17', '18-25', '26-40', '41-60', '60+', 'unknown']
const ageBucketOptions = [
  ...ageBucketOrder.map((bucket) => ({
    label: bucket === 'unknown' ? 'Age unknown' : `Age ${bucket}`,
    value: bucket,
  })),
]

const FILTER_QUERY_KEYS = [
  'branch',
  'zone',
  'area',
  'bsc',
  'gender',
  'age_bucket',
  'membership_status',
  'department',
  'household',
  'tags',
  'profile_verification',
  'review_pending',
  'contact_verification',
  'email_bounce',
]
/** Deep links (dashboard cards) open the panel so the applied filters show. */
const showFilters = ref(
  FILTER_QUERY_KEYS.some(
    (key) => route.query[key] !== undefined && route.query[key] !== '',
  ),
)

function optionLabels(
  options: Array<{ label: string; value: string }>,
  values: string[],
): string {
  const labels = options
    .filter((option) => values.includes(option.value))
    .map((option) => option.label)
  if (labels.length === 0) return values.join(', ')
  return labels.length > 1 ? `${labels[0]} +${labels.length - 1}` : (labels[0] as string)
}

interface ActiveFilterChip {
  key: string
  label: string
}

const activeFilterChips = computed<ActiveFilterChip[]>(() => {
  const chips: ActiveFilterChip[] = []
  const push = (key: string, label: string) => chips.push({ key, label })
  if (areaId.value) {
    const name = areaOptions.value.find(
      (o: { value: string }) => o.value === areaId.value,
    )?.label
    push('area', `Area: ${name ?? 'selected'}`)
  }
  if (zoneId.value) {
    const name = zoneOptions.value.find(
      (o: { value: string }) => o.value === zoneId.value,
    )?.label
    push('zone', `Zone: ${name ?? 'selected'}`)
  }
  if (branchIds.value.length > 0)
    push('branch', `Branch: ${optionLabels(branchOptions.value, branchIds.value)}`)
  if (bscIds.value.length > 0)
    push('bsc', `Bible Study Centre: ${optionLabels(bscOptions.value, bscIds.value)}`)
  if (genders.value.length > 0)
    push('gender', `Gender: ${optionLabels(genderOptions, genders.value)}`)
  if (ageBuckets.value.length > 0)
    push('age', `Age: ${optionLabels(ageBucketOptions, ageBuckets.value)}`)
  if (
    statuses.value.length > 0 &&
    !(statuses.value.length === 1 && statuses.value[0] === 'active')
  )
    push('status', `Status: ${optionLabels(statusOptions, statuses.value)}`)
  if (memberships.value.length > 0)
    push(
      'membership',
      `Membership: ${optionLabels(membershipOptions, memberships.value)}`,
    )
  if (departmentIds.value.length > 0)
    push(
      'department',
      `Department: ${optionLabels(departmentOptions.value, departmentIds.value)}`,
    )
  if (householdFilter.value !== 'all') {
    const name = householdFilterOptions.find(
      (o) => o.value === householdFilter.value,
    )?.label
    push('household', `Family: ${name ?? householdFilter.value}`)
  }
  if (tagFilter.value) push('tags', `Tag: ${tagFilter.value}`)
  if (profileChecks.value.length > 0)
    push(
      'profileCheck',
      `Profile check: ${optionLabels(profileCheckOptions, profileChecks.value)}`,
    )
  if (reviewStates.value.length > 0)
    push(
      'review',
      `Verification review: ${optionLabels(reviewStateOptions, reviewStates.value)}`,
    )
  if (contactChecks.value.length > 0)
    push(
      'contact',
      `Contact verification: ${optionLabels(contactCheckOptions, contactChecks.value)}`,
    )
  if (emailBounceStates.value.length > 0)
    push(
      'emailBounce',
      `Email status: ${optionLabels(emailBounceOptions, emailBounceStates.value)}`,
    )
  return chips
})

const activeFilterCount = computed(() => activeFilterChips.value.length)

function clearOneFilter(key: string): void {
  switch (key) {
    case 'area':
      areaId.value = ''
      break
    case 'zone':
      zoneId.value = ''
      break
    case 'branch':
      branchIds.value = []
      break
    case 'bsc':
      bscIds.value = []
      break
    case 'gender':
      genders.value = []
      break
    case 'age':
      ageBuckets.value = []
      break
    case 'status':
      statuses.value = ['active']
      break
    case 'membership':
      memberships.value = []
      break
    case 'department':
      departmentIds.value = []
      break
    case 'household':
      householdFilter.value = 'all'
      break
    case 'tags':
      tagInput.value = ''
      tagFilter.value = ''
      break
    case 'profileCheck':
      profileChecks.value = []
      break
    case 'review':
      reviewStates.value = []
      break
    case 'contact':
      contactChecks.value = []
      break
    case 'emailBounce':
      emailBounceStates.value = []
      break
  }
}

/** Reset every filter dimension to the page defaults (status: active only). */
function clearAllFilters(): void {
  for (const chip of activeFilterChips.value) clearOneFilter(chip.key)
}

/**
 * Location cascade (board Dec 2026): a BSC pick fills its Branch -> Zone ->
 * Area ancestors; picking a higher field clears the lower ones. Guarded by
 * a lock held until the next tick so programmatic fills don't retrigger.
 */
let cascadeLock = false
function withCascadeLock(fn: () => void): void {
  cascadeLock = true
  fn()
  void nextTick(() => {
    cascadeLock = false
  })
}
watch(areaId, (next: string, prev: string) => {
  if (cascadeLock || next === prev) return
  withCascadeLock(() => {
    zoneId.value = ''
    branchIds.value = []
    bscIds.value = []
  })
})
watch(zoneId, (next: string, prev: string) => {
  if (cascadeLock || next === prev) return
  withCascadeLock(() => {
    branchIds.value = []
    bscIds.value = []
  })
})
watch(branchIds, () => {
  if (cascadeLock || bscIds.value.length === 0) return
  withCascadeLock(() => {
    bscIds.value = []
  })
})
watch(bscIds, (vals: string[]) => {
  if (cascadeLock || vals.length !== 1) return
  const bsc = bscs.data.value?.find((row) => row.id === vals[0])
  const branchId = bsc?.parent_branch
  if (!branchId) return
  withCascadeLock(() => {
    branchIds.value = [String(branchId)]
    const branch = branches.data.value?.find((row) => row.id === String(branchId))
    if (branch?.zone) zoneId.value = String(branch.zone)
    if (branch?.area) areaId.value = String(branch.area)
  })
})

const restricted = computed(() => permissions.hiddenFields(COLLECTIONS.people))

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
function zoneNameForPerson(person: PersonRow): string {
  if (!person.branch) return ''
  const branch = branches.data.value?.find((b) => b.id === person.branch)
  if (!branch?.zone) return ''
  return zones.data.value?.find((z) => z.id === branch.zone)?.name ?? ''
}

/**
 * Column catalogue (board Dec 2026): defaults show on screen; the rest are
 * addable from the Columns menu and included in downloads when shown.
 * Phone and Email are separate columns (table + export).
 */
const peopleColumns: TableColumnDef<PersonRow>[] = [
  { key: 'person', label: 'Person', value: (r) => fullName(r) },
  { key: 'phone', label: 'Phone', value: (r) => r.phone ?? '' },
  { key: 'email', label: 'Email', value: (r) => r.email ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'membership', label: 'Membership', value: (r) => r.membership_status },
  { key: 'joined', label: 'Joined', value: (r) => joinDateOf(r) ?? '' },
  { key: 'profileCheck', label: 'Profile check', value: (r) => profileCheckLabel(r) },
  { key: 'age', label: 'Age', value: (r) => r.age ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
  {
    key: 'zone',
    label: 'Zone',
    defaultVisible: false,
    value: (r) => zoneNameForPerson(r),
  },
  {
    key: 'departments',
    label: 'Department',
    defaultVisible: false,
    value: (r) => (r.department_names ?? []).join(', '),
  },
  {
    key: 'workerId',
    label: 'Worker ID',
    defaultVisible: false,
    value: (r) => r.hq_worker_id ?? '',
  },
  {
    key: 'recordId',
    label: 'Record ID',
    defaultVisible: false,
    value: (r) => r.id,
  },
  {
    key: 'gender',
    label: 'Gender',
    defaultVisible: false,
    value: (r) => r.gender ?? '',
  },
  {
    key: 'tags',
    label: 'Tags',
    defaultVisible: false,
    value: (r) => personTags(r).join(', '),
  },
  {
    key: 'dob',
    label: 'Date of birth',
    defaultVisible: false,
    value: (r) => r.date_of_birth ?? '',
  },
]
const {
  visibleKeys: peopleVisibleKeys,
  orderedVisibleColumns: peopleVisibleColumns,
  isVisible: personColumnVisible,
} = useColumnVisibility('people', peopleColumns)

const exportingPeople = ref(false)

/** Fetch exactly the filtered set (all pages) through the scoped API. */
async function fetchFilteredPeopleRows(): Promise<PersonRow[]> {
  return fetchAllPages<PersonRow>((page) =>
    api.get<Paginated<PersonRow>>('/api/people', {
      query: { ...query.value, page, limit: 200 },
    }),
  )
}

interface CalcEntry {
  name: string
  count: number
}
interface CalcGroup {
  title: string
  entries: CalcEntry[]
}

const WORKER_RULES: Array<{ label: string; match: RegExp }> = [
  { label: 'Ministers', match: /^minister(\s|$|\()/i },
  { label: 'Teachers', match: /^teacher/i },
  { label: 'Ushers', match: /^usher/i },
  { label: 'Choristers', match: /^chorister/i },
  { label: 'Altar Workers', match: /^altar\s+worker/i },
  { label: 'Pastors', match: /^pastor/i },
  { label: 'AVS workers', match: /^avs(\s|$|\()/i },
]

function countPeopleBy(rows: PersonRow[], key: (r: PersonRow) => string): CalcEntry[] {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const name = key(row) || '—'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/**
 * Calculations over a people set (board Dec 2026): headcounts by
 * membership/gender/status/branch/zone and worker units (Ministers etc.,
 * matched on the free-text worker_roles the same way profile totals do).
 */
function buildCalculations(rows: PersonRow[]): CalcGroup[] {
  const workers = WORKER_RULES.map((rule) => ({
    name: rule.label,
    count: rows.filter((r) =>
      (r.worker_roles ?? []).some((role) => rule.match.test(String(role).trimStart())),
    ).length,
  })).filter((entry) => entry.count > 0)
  return [
    {
      title: 'Membership',
      entries: countPeopleBy(rows, (r) =>
        String(r.membership_status ?? '').replace(/_/g, ' '),
      ),
    },
    { title: 'Gender', entries: countPeopleBy(rows, (r) => String(r.gender ?? '')) },
    { title: 'Status', entries: countPeopleBy(rows, (r) => String(r.status ?? '')) },
    ...(workers.length > 0 ? [{ title: 'Workers', entries: workers }] : []),
    {
      title: 'Branch',
      entries: countPeopleBy(rows, (r) => r.branch_name ?? 'No branch'),
    },
    {
      title: 'Zone',
      entries: countPeopleBy(rows, (r) => zoneNameForPerson(r) || 'No zone'),
    },
  ]
}

const showCalculations = ref(false)
const calcRows = ref<PersonRow[] | null>(null)
const calcLoading = ref(false)
const calcGroups = computed<CalcGroup[]>(() => buildCalculations(calcRows.value ?? []))

watch(query, () => {
  calcRows.value = null
})

async function loadCalculations(force = false): Promise<void> {
  if (calcLoading.value) return
  if (calcRows.value && !force) return
  calcLoading.value = true
  try {
    calcRows.value = await fetchFilteredPeopleRows()
  } finally {
    calcLoading.value = false
  }
}

function toggleCalculations(): void {
  showCalculations.value = !showCalculations.value
  if (showCalculations.value) void loadCalculations()
}

/** Flat CSV of the filtered set (visible columns) + calculation footer. */
async function exportPeopleCsv(): Promise<void> {
  exportingPeople.value = true
  exportOpen.value = false
  try {
    const all = await fetchFilteredPeopleRows()
    const cols: TableColumnDef<PersonRow>[] = peopleVisibleColumns.value
    const footer: Array<Array<string | number>> = [
      [],
      ['CALCULATIONS (filtered set)'],
      ['Total people', all.length],
    ]
    for (const group of buildCalculations(all)) {
      for (const entry of group.entries) {
        footer.push([`${group.title} — ${entry.name}`, entry.count])
      }
    }
    downloadCsv(
      `people-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      [...all.map((r) => cols.map((c) => c.value?.(r) ?? '')), ...footer],
    )
  } finally {
    exportingPeople.value = false
  }
}

const exportOpen = ref(false)

/** Grouped workbook: one sheet per branch/zone (or a single All sheet),
 *  plus a Calculations sheet. Sheet names are sanitised in the writer. */
async function exportPeopleXlsx(groupBy: 'all' | 'branch' | 'zone'): Promise<void> {
  exportingPeople.value = true
  exportOpen.value = false
  try {
    const all = await fetchFilteredPeopleRows()
    const cols: TableColumnDef<PersonRow>[] = peopleVisibleColumns.value
    const headers = cols.map((c) => c.label)
    const toSheetRows = (rows: PersonRow[]) =>
      rows.map((r) => cols.map((c) => String(c.value?.(r) ?? '')))
    let sheets: XlsxSheetInput[]
    if (groupBy === 'all') {
      sheets = [{ name: 'All', header: headers, rows: toSheetRows(all) }]
    } else {
      const keyOf = (r: PersonRow) =>
        groupBy === 'branch'
          ? r.branch_name || 'No branch'
          : zoneNameForPerson(r) || 'No zone'
      const groups = new Map<string, PersonRow[]>()
      for (const row of all) {
        const key = keyOf(row)
        const list = groups.get(key) ?? []
        list.push(row)
        groups.set(key, list)
      }
      sheets = [...groups.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, rows]) => ({ name, header: headers, rows: toSheetRows(rows) }))
    }
    sheets.unshift({
      name: 'Calculations',
      header: ['Group', 'Item', 'Count'],
      rows: buildCalculations(all).flatMap((group) =>
        group.entries.map((entry) => [group.title, entry.name, String(entry.count)]),
      ),
    })
    downloadXlsx(
      `people-${groupBy}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheets,
    )
  } finally {
    exportingPeople.value = false
  }
}
const showDob = computed(() =>
  permissions.isFieldVisible(COLLECTIONS.people, 'date_of_birth'),
)

function fullName(person: PersonRow): string {
  return (
    toProperName(
      [person.last_name, person.preferred_name || person.first_name]
        .filter(Boolean)
        .join(' '),
    ) || 'Unnamed'
  )
}

function toggleOne(id: string): void {
  selectedIds.value = selectedSet.value.has(id)
    ? selectedIds.value.filter((entry: string) => entry !== id)
    : [...selectedIds.value, id]
}

function togglePage(): void {
  const ids: string[] = pageSelected.value
    ? selectedIds.value.filter((id: string) => !pageIds.value.includes(id))
    : [...new Set([...selectedIds.value, ...pageIds.value])]
  selectedIds.value = ids
}

function personTags(person: PersonRow): string[] {
  return Array.isArray(person.tags)
    ? person.tags.filter((tag): tag is string => typeof tag === 'string')
    : []
}

function clearSelection(): void {
  selectedIds.value = []
}

function openBulkTags(mode: 'add' | 'remove'): void {
  bulkTagsMode.value = mode
  bulkError.value = ''
  showBulkTags.value = true
}

function bulkResultMessage(result: {
  acted: string[]
  skipped: Array<{ id: string; reason: string }>
}): string {
  const parts = [`${result.acted.length} updated`]
  if (result.skipped.length > 0) {
    const reasons = [
      ...new Set(result.skipped.map((entry: { reason: string }) => entry.reason)),
    ]
    parts.push(`${result.skipped.length} skipped (${reasons.join('; ')})`)
  }
  return parts.join(' · ')
}

async function runBulk(body: Record<string, unknown>): Promise<boolean> {
  bulkBusy.value = true
  bulkError.value = ''
  try {
    const result = await api.post<{
      data: {
        acted: string[]
        skipped: Array<{ id: string; reason: string }>
        household_id?: string
      }
    }>('/api/people/bulk', body)
    bulkNotice.value = bulkResultMessage(result.data)
    clearSelection()
    await refresh()
    return true
  } catch (cause) {
    bulkError.value = (cause as { message?: string }).message ?? 'Bulk update failed'
    return false
  } finally {
    bulkBusy.value = false
  }
}

async function submitBulkHousehold(): Promise<void> {
  bulkError.value = ''
  if (!bulkHeadId.value || !selectedSet.value.has(bulkHeadId.value)) {
    bulkError.value = 'Pick the head from the selected people'
    return
  }
  const roles: Record<string, string> = {}
  for (const id of selectedIds.value) {
    const role = bulkRoles.value[id]
    if (role) roles[id] = role
  }
  const ok = await runBulk({
    action: 'create-household',
    person_ids: [...selectedIds.value],
    head_id: bulkHeadId.value,
    ...(bulkHouseholdName.value.trim()
      ? { household_name: bulkHouseholdName.value.trim() }
      : {}),
    ...(Object.keys(roles).length > 0 ? { roles } : {}),
  })
  if (ok) {
    showBulkHousehold.value = false
    bulkHouseholdName.value = ''
    bulkHeadId.value = undefined
    bulkRoles.value = {}
  }
}

async function submitBulkTags(): Promise<void> {
  bulkError.value = ''
  if (!bulkTagsInput.value.trim()) {
    bulkError.value = 'Type at least one tag'
    return
  }
  const ok = await runBulk({
    action: bulkTagsMode.value === 'add' ? 'add-tags' : 'remove-tags',
    person_ids: [...selectedIds.value],
    tags: bulkTagsInput.value
      .split(',')
      .map((tag: string) => tag.trim())
      .filter((tag: string) => tag.length > 0),
  })
  if (ok) {
    showBulkTags.value = false
    bulkTagsInput.value = ''
  }
}

async function confirmBulkArchive(): Promise<void> {
  const ok = await runBulk({ action: 'archive', person_ids: [...selectedIds.value] })
  if (ok) showBulkArchive.value = false
}

function profileCheckLabel(person: PersonRow): string {
  if (!person.profile_verified_at) return 'Never verified'
  return isProfileVerificationDue(person.profile_verified_at) ? 'Due' : 'Verified'
}

function profileCheckColor(person: PersonRow): 'success' | 'warning' | 'neutral' {
  if (!person.profile_verified_at) return 'neutral'
  return isProfileVerificationDue(person.profile_verified_at) ? 'warning' : 'success'
}
</script>

<template>
  <div>
    <PageHeader
      title="People"
      description="Members, visitors, youth and children across the branches this account can see."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.people" action="create">
          <UButton
            label="Add person"
            icon="i-lucide-user-plus"
            @click="showForm = true"
          />
        </PermissionGate>
      </template>
    </PageHeader>

    <PeopleHubTabs active="people" />

    <CustomFormRenderer module="people" class="mt-4" />

    <UAlert
      v-if="restricted.length"
      class="mb-4"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      title="Restricted on this account"
      :description="`Not shown here: ${restricted.join(', ')}. Access is limited to branch, area and super administrators (data-model §10.1).`"
    />

    <UCard>
      <!-- Single filter: search + one Filters panel grouping every
           dimension (location, demographics, status, membership, records).
           Applied dimensions also show as removable chips. -->
      <div class="flex flex-wrap items-center gap-2">
        <SearchInput
          v-model="searchInput"
          placeholder="Search name, phone or email"
          aria-label="Search people"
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
        <ColumnVisibilityMenu v-model="peopleVisibleKeys" :columns="peopleColumns" />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-calculator"
          label="Calculate"
          :aria-expanded="showCalculations"
          aria-label="Toggle calculations for the filtered set"
          @click="toggleCalculations"
        />
        <UPopover v-model:open="exportOpen">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export"
            :loading="exportingPeople"
            aria-label="Export filtered people"
          />
          <template #content>
            <div class="w-72 p-2">
              <p
                class="px-2 pb-1 text-xs font-bold uppercase tracking-wide text-gray-500"
              >
                Download filtered people
              </p>
              <UButton
                block
                variant="ghost"
                class="justify-start"
                icon="i-lucide-file-spreadsheet"
                label="CSV (flat, shown columns + totals)"
                @click="exportPeopleCsv"
              />
              <UButton
                block
                variant="ghost"
                class="justify-start"
                icon="i-lucide-table-properties"
                label="Excel — one sheet (All)"
                @click="exportPeopleXlsx('all')"
              />
              <UButton
                block
                variant="ghost"
                class="justify-start"
                icon="i-lucide-table-properties"
                label="Excel — sheets by Branch"
                @click="exportPeopleXlsx('branch')"
              />
              <UButton
                block
                variant="ghost"
                class="justify-start"
                icon="i-lucide-table-properties"
                label="Excel — sheets by Zone"
                @click="exportPeopleXlsx('zone')"
              />
            </div>
          </template>
        </UPopover>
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
        class="mt-4 space-y-5 rounded-lg border border-gray-200 p-4 dark:border-gray-800"
      >
        <section>
          <h3
            class="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400"
          >
            Location
          </h3>
          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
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
                v-model="branchIds"
                :items="branchOptions"
                multiple
                placeholder="All branches"
                class="w-full"
                aria-label="Filter by branch"
              />
            </UFormField>
            <UFormField label="Bible Study Centre">
              <EntitySelect
                v-model="bscIds"
                :items="bscOptions"
                multiple
                placeholder="All centres"
                class="w-full"
                aria-label="Filter by Bible Study Centre"
              />
            </UFormField>
          </div>
        </section>

        <section>
          <h3
            class="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400"
          >
            Demographics
          </h3>
          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
            <UFormField label="Gender">
              <USelectMenu
                v-model="genders"
                :items="genderOptions"
                value-key="value"
                multiple
                placeholder="Gender"
                class="w-full"
                aria-label="Filter by gender"
              />
            </UFormField>
            <UFormField label="Age">
              <USelectMenu
                v-model="ageBuckets"
                :items="ageBucketOptions"
                value-key="value"
                multiple
                placeholder="Age"
                class="w-full"
                aria-label="Filter by age"
              />
            </UFormField>
          </div>
        </section>

        <section>
          <h3
            class="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400"
          >
            Status & membership
          </h3>
          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
            <UFormField label="Status">
              <USelectMenu
                v-model="statuses"
                :items="statusOptions"
                value-key="value"
                multiple
                placeholder="Status"
                class="w-full"
                aria-label="Filter by status"
              />
            </UFormField>
            <UFormField label="Membership">
              <USelectMenu
                v-model="memberships"
                :items="membershipOptions"
                value-key="value"
                multiple
                placeholder="Membership"
                class="w-full"
                aria-label="Filter by membership"
              />
            </UFormField>
            <UFormField label="Department">
              <EntitySelect
                v-model="departmentIds"
                :items="departmentOptions"
                multiple
                placeholder="All departments"
                class="w-full"
                aria-label="Filter by department"
              />
            </UFormField>
            <UFormField label="Family">
              <USelect
                v-model="householdFilter"
                :items="householdFilterOptions"
                value-key="value"
                placeholder="Family"
                class="w-full"
                aria-label="Filter by family link"
              />
            </UFormField>
          </div>
        </section>

        <section>
          <h3
            class="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400"
          >
            Records
          </h3>
          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
            <UFormField label="Tag">
              <UInput
                v-model="tagInput"
                placeholder="Tag…"
                class="w-full"
                aria-label="Filter by tag"
              />
            </UFormField>
            <UFormField label="Profile check">
              <USelectMenu
                v-model="profileChecks"
                :items="profileCheckOptions"
                value-key="value"
                multiple
                placeholder="Profile check"
                class="w-full"
                aria-label="Filter by profile check"
              />
            </UFormField>
            <UFormField label="Verification review">
              <USelectMenu
                v-model="reviewStates"
                :items="reviewStateOptions"
                value-key="value"
                multiple
                placeholder="Verification review"
                class="w-full"
                aria-label="Filter by verification review"
              />
            </UFormField>
            <UFormField label="Contact verification">
              <USelectMenu
                v-model="contactChecks"
                :items="contactCheckOptions"
                value-key="value"
                multiple
                placeholder="Contact verification"
                class="w-full"
                aria-label="Filter by contact verification"
              />
            </UFormField>
            <UFormField label="Email status">
              <USelectMenu
                v-model="emailBounceStates"
                :items="emailBounceOptions"
                value-key="value"
                multiple
                placeholder="Bounced / not bounced"
                class="w-full"
                aria-label="Filter by email bounce status"
              />
            </UFormField>
          </div>
        </section>

        <section>
          <h3
            class="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400"
          >
            Compare with prior year
          </h3>
          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
            <UFormField label="Compare">
              <USwitch v-model="compare" aria-label="Compare with prior year" />
            </UFormField>
            <UFormField v-if="compare" label="Group by">
              <USelect
                v-model="groupBy"
                :items="[
                  { label: 'By branch', value: 'branch' },
                  { label: 'By zone', value: 'zone' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField v-if="compare" label="Prior-year snapshot (YYYY)">
              <UInput
                v-model="dataYear"
                inputmode="numeric"
                class="w-full"
                aria-label="Prior-year snapshot"
              />
            </UFormField>
          </div>
        </section>
      </div>

      <div
        v-if="showCalculations"
        class="mt-4 rounded-lg border border-gray-200 p-4 dark:border-gray-800"
        aria-label="Calculations for the filtered people set"
      >
        <div class="flex items-center justify-between">
          <h3
            class="text-sm font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200"
          >
            Calculations — filtered set
            <span v-if="calcRows" class="font-medium text-gray-500">
              ({{ calcRows.length }} people)
            </span>
          </h3>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-refresh-cw"
            label="Recount"
            :loading="calcLoading"
            aria-label="Recount calculations"
            @click="loadCalculations(true)"
          />
        </div>
        <p
          v-if="calcLoading"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="mt-3 flex items-center gap-2 text-sm text-gray-500"
        >
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          Counting the filtered set…
        </p>
        <div v-else-if="calcRows" class="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <section v-for="group in calcGroups" :key="group.title">
            <h4
              class="mb-1 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              {{ group.title }}
            </h4>
            <ul class="space-y-0.5 text-sm">
              <li
                v-for="entry in group.entries"
                :key="entry.name"
                class="flex items-center justify-between gap-3"
              >
                <span class="truncate">{{ entry.name }}</span>
                <span class="tabular-nums text-gray-600 dark:text-gray-300">
                  {{ formatInt(entry.count) }}
                  <span class="text-xs text-gray-400">
                    ({{
                      calcRows.length > 0
                        ? Math.round((entry.count / calcRows.length) * 100)
                        : 0
                    }}%)
                  </span>
                </span>
              </li>
            </ul>
          </section>
        </div>
      </div>

      <div v-if="compare" class="mt-4">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-semibold">
            Prior-year compare ·
            {{
              compareTotals
                ? `${compareTotals.current} now vs ${compareTotals.prior} in ${dataYear}`
                : `snapshot ${dataYear}`
            }}
          </h2>
          <UButton
            :to="compareCsvHref"
            external
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-lucide-download"
            label="Export compare CSV"
          />
        </div>
        <p v-if="compareData && !compareHasData" class="mt-2 text-sm text-gray-500">
          No prior-year snapshot for {{ dataYear }} yet — current headcounts only.
        </p>
        <div v-else-if="compareRows.length > 0" class="mt-2 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-3 py-2 font-medium">Group</th>
                <th class="px-3 py-2 font-medium">Current</th>
                <th class="px-3 py-2 font-medium">Prior ({{ dataYear }})</th>
                <th class="px-3 py-2 font-medium">Delta</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in compareRows" :key="row.group">
                <td class="px-3 py-2 font-medium">{{ row.group_name ?? row.group }}</td>
                <td class="px-3 py-2 tabular-nums">{{ row.current }}</td>
                <td class="px-3 py-2 tabular-nums">{{ row.prior }}</td>
                <td class="px-3 py-2 font-semibold tabular-nums">
                  {{ row.delta >= 0 ? `+${row.delta}` : row.delta }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load people"
        :description="error.message"
      />

      <UAlert
        v-if="bulkNotice"
        class="mt-4"
        color="success"
        variant="subtle"
        :description="bulkNotice"
      />

      <div
        v-if="canBulkEdit && selectedIds.length > 0"
        class="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
      >
        <span class="text-sm font-medium"> {{ selectedIds.length }} selected </span>
        <UButton
          v-if="canBulkHousehold"
          size="sm"
          label="New household"
          icon="i-lucide-house-plus"
          @click="openBulkHousehold()"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          label="Add tags"
          icon="i-lucide-tags"
          @click="openBulkTags('add')"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          label="Remove tags"
          icon="i-lucide-tag"
          @click="openBulkTags('remove')"
        />
        <UButton
          size="sm"
          color="error"
          variant="outline"
          label="Archive"
          icon="i-lucide-archive"
          @click="showBulkArchive = true"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          label="Clear"
          @click="clearSelection"
        />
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
        v-else-if="rows.length === 0"
        title="No people match these filters"
        description="Clear a filter or add the first person for this branch."
      >
        <PermissionGate :collection="COLLECTIONS.people" action="create">
          <UButton class="mt-4" label="Add person" @click="showForm = true" />
        </PermissionGate>
      </EmptyState>

      <div v-else class="mt-4 overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th v-if="canBulkEdit" class="w-10 px-3 py-2">
                <UCheckbox
                  :model-value="pageSelected"
                  aria-label="Select everyone on this page"
                  @update:model-value="togglePage"
                />
              </th>
              <SortableTh
                v-if="personColumnVisible('person')"
                label="Person"
                column-key="person"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="personColumnVisible('phone')"
                label="Phone"
                column-key="contact"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="personColumnVisible('email')"
                label="Email"
                column-key="email"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="personColumnVisible('branch')"
                label="Branch"
                column-key="branch"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="personColumnVisible('membership')"
                label="Membership"
                column-key="membership"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="personColumnVisible('joined')"
                label="Joined"
                column-key="recent"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="personColumnVisible('profileCheck')"
                label="Profile check"
                column-key="profile"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="showDob && personColumnVisible('age')"
                label="Age"
                column-key="age"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="personColumnVisible('status')"
                label="Status"
                column-key="status"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="togglePeopleSort"
              />
              <th v-if="personColumnVisible('zone')" class="px-3 py-2 font-medium">
                Zone
              </th>
              <th v-if="personColumnVisible('departments')" class="px-3 py-2 font-medium">
                Department
              </th>
              <th v-if="personColumnVisible('workerId')" class="px-3 py-2 font-medium">
                Worker ID
              </th>
              <th v-if="personColumnVisible('recordId')" class="px-3 py-2 font-medium">
                Record ID
              </th>
              <th v-if="personColumnVisible('gender')" class="px-3 py-2 font-medium">
                Gender
              </th>
              <th v-if="personColumnVisible('tags')" class="px-3 py-2 font-medium">
                Tags
              </th>
              <th
                v-if="showDob && personColumnVisible('dob')"
                class="px-3 py-2 font-medium"
              >
                Date of birth
              </th>
              <th class="px-3 py-2"><span class="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="person in rows"
              :key="person.id"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td v-if="canBulkEdit" class="w-10 px-3 py-3">
                <UCheckbox
                  :model-value="selectedSet.has(person.id)"
                  :aria-label="`Select ${fullName(person)}`"
                  @update:model-value="toggleOne(person.id)"
                />
              </td>
              <td v-if="personColumnVisible('person')" class="px-3 py-3">
                <div class="flex items-center gap-2">
                  <ProfileAvatar
                    :name="fullName(person)"
                    :photo-url="
                      person.photo_file ? `/api/people/${person.id}/photo` : null
                    "
                    size="sm"
                  />
                  <div class="min-w-0">
                    <span class="flex flex-wrap items-center gap-1.5">
                      <NuxtLink
                        :to="`/people/${person.id}`"
                        class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                      >
                        {{ fullName(person) }}
                      </NuxtLink>
                      <NuxtLink
                        v-if="person.household && canReadHouseholds"
                        :to="`/households/${person.household}`"
                        class="inline-flex text-primary-600 hover:text-primary-700"
                        title="Listed in a household"
                        aria-label="Listed in a household — open household"
                        @click.stop
                      >
                        <UIcon name="i-lucide-house" class="size-3.5" />
                      </NuxtLink>
                      <span
                        v-else-if="person.household"
                        class="inline-flex text-primary-600"
                        title="Listed in a household"
                        aria-label="Listed in a household"
                      >
                        <UIcon name="i-lucide-house" class="size-3.5" />
                      </span>
                      <UBadge
                        v-if="workerRoleLabelsWithoutYear(person.worker_roles).length > 0"
                        color="warning"
                        variant="subtle"
                        size="xs"
                        :title="`Missing appointment year: ${workerRoleLabelsWithoutYear(person.worker_roles).join(', ')}`"
                      >
                        Worker year missing
                      </UBadge>
                      <UBadge
                        v-if="person.email_bounced"
                        color="error"
                        variant="subtle"
                        size="xs"
                        :title="`Email bounced ${person.email_bounced_at ?? ''}${person.email_bounce_reason ? ` — ${person.email_bounce_reason}` : ''}. Sending is blocked until the address is corrected.`"
                      >
                        Email bounced
                      </UBadge>
                    </span>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      {{ person.gender }} · {{ person.branch_name || 'No branch'
                      }}<span v-if="person.is_minor"> · minor</span>
                    </p>
                    <p
                      v-if="personTags(person).length > 0"
                      class="mt-1 flex max-w-56 flex-wrap gap-1"
                    >
                      <UBadge
                        v-for="tag in personTags(person).slice(0, 3)"
                        :key="tag"
                        color="neutral"
                        variant="subtle"
                        size="xs"
                      >
                        {{ tag }}
                      </UBadge>
                      <span
                        v-if="personTags(person).length > 3"
                        class="text-xs text-gray-500"
                      >
                        +{{ personTags(person).length - 3 }}
                      </span>
                    </p>
                  </div>
                </div>
              </td>
              <td
                v-if="personColumnVisible('phone')"
                class="px-3 py-3 whitespace-nowrap text-gray-600 dark:text-gray-300"
              >
                <ContactLinks :phone="person.phone" />
              </td>
              <td
                v-if="personColumnVisible('email')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                <span v-if="person.email" class="flex flex-wrap items-center gap-1.5">
                  <a
                    :href="`mailto:${person.email}`"
                    class="underline-offset-2 hover:underline"
                    :class="
                      person.email_bounced
                        ? 'text-red-700 line-through dark:text-red-300'
                        : ''
                    "
                  >
                    {{ person.email }}
                  </a>
                  <UBadge
                    v-if="person.email_bounced"
                    color="error"
                    variant="subtle"
                    size="xs"
                    :title="
                      person.email_bounce_reason || 'Hard bounce — sending is blocked'
                    "
                  >
                    bounced
                  </UBadge>
                </span>
                <span v-else>—</span>
              </td>
              <td
                v-if="personColumnVisible('branch')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ person.branch_name || '—' }}
              </td>
              <td v-if="personColumnVisible('membership')" class="px-3 py-3">
                <UBadge color="neutral" variant="subtle">
                  {{ person.membership_status.replace(/_/g, ' ') }}
                </UBadge>
              </td>
              <td
                v-if="personColumnVisible('joined')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ joinLabel(person) }}
              </td>
              <td v-if="personColumnVisible('profileCheck')" class="px-3 py-3">
                <UBadge :color="profileCheckColor(person)" variant="subtle">
                  {{ profileCheckLabel(person) }}
                </UBadge>
              </td>
              <td
                v-if="showDob && personColumnVisible('age')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ person.age ?? '—' }}
              </td>
              <td v-if="personColumnVisible('status')" class="px-3 py-3">
                <UBadge
                  :color="person.status === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                >
                  {{ person.status }}
                </UBadge>
              </td>
              <td
                v-if="personColumnVisible('zone')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ zoneNameForPerson(person) || '—' }}
              </td>
              <td
                v-if="personColumnVisible('departments')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ (person.department_names ?? []).join(', ') || '—' }}
              </td>
              <td
                v-if="personColumnVisible('workerId')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ person.hq_worker_id ?? '—' }}
              </td>
              <td
                v-if="personColumnVisible('recordId')"
                class="px-3 py-3 font-mono text-xs break-all text-gray-500 dark:text-gray-400"
              >
                {{ person.id }}
              </td>
              <td
                v-if="personColumnVisible('gender')"
                class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
              >
                {{ person.gender || '—' }}
              </td>
              <td
                v-if="personColumnVisible('tags')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ personTags(person).join(', ') || '—' }}
              </td>
              <td
                v-if="showDob && personColumnVisible('dob')"
                class="px-3 py-3 whitespace-nowrap text-gray-600 dark:text-gray-300"
              >
                {{ person.date_of_birth?.slice(0, 10) || '—' }}
              </td>
              <td class="px-3 py-3 text-right">
                <UButton
                  :to="`/people/${person.id}`"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-arrow-right"
                  aria-label="Open person"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div
        v-if="total > limit"
        class="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm"
      >
        <div class="flex items-center gap-2">
          <span class="text-gray-500 dark:text-gray-400">Show</span>
          <USelect
            v-model="limit"
            :items="pageSizeOptions"
            size="xs"
            class="w-20"
            aria-label="Rows per page"
          />
        </div>
        <p class="text-gray-500 dark:text-gray-400">
          {{ total }} people · page {{ page }} of {{ pageCount }}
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

    <UModal
      :dismissible="false"
      v-model:open="showBulkHousehold"
      title="New household from selected"
      description="The head leads the family. Everyone else starts on the age rule (under 18 → child, otherwise relative) — set spouses here so nothing waits for review."
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            v-if="bulkError"
            color="error"
            variant="subtle"
            :description="bulkError"
          />
          <UFormField label="Head of household" required>
            <USelect
              v-model="bulkHeadId"
              :items="bulkHeadOptions"
              value-key="value"
              placeholder="Pick the head…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Household name (optional)">
            <UInput
              v-model="bulkHouseholdName"
              class="w-full"
              placeholder="Defaults to “<Head surname> family”"
            />
          </UFormField>
          <UFormField label="Roles in the family">
            <ul class="space-y-2">
              <li
                v-for="person in bulkSelectedPeople"
                :key="person.id"
                class="flex items-center gap-2"
              >
                <span class="min-w-0 flex-1 truncate text-sm">{{
                  fullName(person)
                }}</span>
                <USelect
                  v-if="person.id !== bulkHeadId"
                  v-model="bulkRoles[person.id]"
                  :items="bulkRoleOptions"
                  value-key="value"
                  class="w-36 shrink-0"
                  :aria-label="`Role for ${fullName(person)}`"
                />
                <span v-else class="w-36 shrink-0 text-sm text-gray-500">
                  Head of household
                </span>
              </li>
            </ul>
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showBulkHousehold = false"
          />
          <UButton
            label="Create household"
            :loading="bulkBusy"
            @click="submitBulkHousehold"
          />
        </div>
      </template>
    </UModal>

    <UModal
      :dismissible="false"
      v-model:open="showBulkTags"
      :title="bulkTagsMode === 'add' ? 'Add tags' : 'Remove tags'"
      description="Comma-separated. Tags are lowercase free text shared across the portal."
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            v-if="bulkError"
            color="error"
            variant="subtle"
            :description="bulkError"
          />
          <UFormField label="Tags" required>
            <UInput
              v-model="bulkTagsInput"
              class="w-full"
              placeholder="usher, choir, welfare"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showBulkTags = false"
          />
          <UButton
            :label="bulkTagsMode === 'add' ? 'Add tags' : 'Remove tags'"
            :loading="bulkBusy"
            @click="submitBulkTags"
          />
        </div>
      </template>
    </UModal>

    <UModal
      :dismissible="false"
      v-model:open="showBulkArchive"
      title="Archive selected people"
      :description="`Archive ${selectedIds.length} people? Their records stay for history and consent evidence, and the office can restore them. Member logins keep working.`"
    >
      <template #body>
        <UAlert
          v-if="bulkError"
          color="error"
          variant="subtle"
          :description="bulkError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showBulkArchive = false"
          />
          <UButton
            color="error"
            label="Archive"
            :loading="bulkBusy"
            @click="confirmBulkArchive"
          />
        </div>
      </template>
    </UModal>

    <PeopleFormModal
      v-model:open="showForm"
      :branches="branches.data.value ?? []"
      :show-dob="showDob"
      @saved="refresh()"
    />
  </div>
</template>
