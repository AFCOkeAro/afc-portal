<script setup lang="ts">
import { COLLECTIONS, isProfileVerificationDue, joinDateOf } from '@afc/shared'
import type { BranchSummary, DepartmentRow, Paginated, PersonRow } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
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
const ageBuckets = ref<string[]>(queryParamArray('age_bucket'))
/** Family link filter (AFC-1403): the route already honours
 * `household=unlinked`; this exposes it beside the other filters. */
const householdFilterOptions = [
  { label: 'All people', value: 'all' },
  { label: 'Not in a family', value: 'unlinked' },
]
const householdFilter = ref(queryParam('household') ?? 'all')
/** Annual profile-check report (AFC-1367 phase 3). */
const profileChecks = ref<string[]>(queryParamArray('profile_verification'))
/** Member-supplied overwrite review queue (member-claim-review). */
const reviewStates = ref<string[]>(queryParamArray('review_pending'))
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
const limit = 25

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
  limit,
  ...(search.value ? { search: search.value } : {}),
  ...(branchIds.value.length > 0 ? { branch: branchIds.value.join(',') } : {}),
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
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const branches = await useAsyncData('people-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

const departments = await useAsyncData('people-departments', () =>
  api.get<{ data: DepartmentRow[] }>('/api/departments'),
)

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

const {
  data: summaryData,
  pending: summaryPending,
  error: summaryError,
} = await useAsyncData('people-summary', () =>
  api.get<{ data: PeopleSummary }>('/api/people/summary'),
)

const summary = computed(() => summaryData.value?.data ?? null)
const ageBucketOrder = ['0-12', '13-17', '18-25', '26-40', '41-60', '60+', 'unknown']
const ageRows = computed(() => {
  const total = summary.value?.total ?? 0
  return ageBucketOrder.map((bucket) => {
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
const genderTotal = computed(() => {
  const g = summary.value?.gender
  return (g?.male ?? 0) + (g?.female ?? 0)
})
const genderMalePct = computed(() =>
  genderTotal.value === 0
    ? 0
    : Math.round(((summary.value?.gender.male ?? 0) / genderTotal.value) * 100),
)
const genderFemalePct = computed(() =>
  genderTotal.value === 0 ? 0 : 100 - genderMalePct.value,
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
  { label: 'Archived', value: 'archived' },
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

const genderOptions = [
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
  { label: 'Not recorded', value: 'unspecified' },
]

const ageBucketOptions = [
  ...ageBucketOrder.map((bucket) => ({
    label: bucket === 'unknown' ? 'Age unknown' : `Age ${bucket}`,
    value: bucket,
  })),
]

const restricted = computed(() => permissions.hiddenFields(COLLECTIONS.people))
const showDob = computed(() =>
  permissions.isFieldVisible(COLLECTIONS.people, 'date_of_birth'),
)

function fullName(person: PersonRow): string {
  return (
    person.preferred_name ||
    [person.first_name, person.last_name].filter(Boolean).join(' ')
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

    <UCard class="mb-4">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-base font-semibold">People dashboard</h2>
        <p class="text-xs text-gray-500 dark:text-gray-400">
          Scoped to the branches this account can see · every figure links to its filtered
          list
        </p>
      </div>

      <div v-if="summaryPending" class="mt-4 flex justify-center py-6">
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
        <div class="grid grid-cols-4 gap-2 sm:gap-3">
          <NuxtLink to="/people?status=active">
            <StatCard
              label="Active members"
              :value="summary.active"
              :hint="`${summary.total} total · ${summary.inactive} archived`"
            />
          </NuxtLink>
          <NuxtLink to="/people?gender=male&status=all">
            <StatCard
              label="Male"
              :value="summary.gender.male"
              hint="Open filtered list"
            />
          </NuxtLink>
          <NuxtLink to="/people?gender=female&status=all">
            <StatCard
              label="Female"
              :value="summary.gender.female"
              hint="Open filtered list"
            />
          </NuxtLink>
          <NuxtLink v-if="summary.households_visible" to="/households">
            <StatCard
              label="Households"
              :value="summary.family.households"
              :hint="`Avg ${summary.family.avg_members} members · ${summary.family.unlinked_people} unlinked`"
            />
          </NuxtLink>
          <StatCard
            v-else
            label="Households"
            value="—"
            hint="Hidden: this account cannot read households"
          />
          <NuxtLink to="/people?profile_verification=due">
            <StatCard
              label="Profile check due"
              :value="summary.profile_check.due"
              :hint="`${summary.profile_check.never} never verified · open the list`"
            />
          </NuxtLink>
        </div>

        <div class="grid gap-6 lg:grid-cols-2">
          <div>
            <h3 class="text-sm font-semibold">Gender</h3>
            <div
              class="mt-2 flex h-3 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
              role="img"
              :aria-label="`${summary.gender.male} male, ${summary.gender.female} female`"
            >
              <div class="bg-sky-500" :style="{ width: `${genderMalePct}%` }" />
              <div class="flex-1 bg-rose-400" />
            </div>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Male {{ genderMalePct }}% · Female {{ genderFemalePct }}%
              <span v-if="summary.gender.not_recorded > 0">
                · {{ summary.gender.not_recorded }} not recorded (data-quality footnote —
                the form defaults to unspecified)
              </span>
            </p>
          </div>

          <div>
            <h3 class="text-sm font-semibold">Age distribution</h3>
            <ul class="mt-2 space-y-1.5">
              <li
                v-for="row in ageRows"
                :key="row.bucket"
                class="flex items-center gap-2 text-sm"
              >
                <NuxtLink
                  :to="`/people?age_bucket=${encodeURIComponent(row.bucket)}&status=all`"
                  class="w-16 shrink-0 font-medium text-gray-700 hover:text-primary-600 dark:text-gray-300"
                >
                  {{ row.bucket === 'unknown' ? 'Unknown' : row.bucket }}
                </NuxtLink>
                <div class="flex-1">
                  <div
                    class="h-2.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                    :style="{ width: `${row.sharePct}%` }"
                    :aria-label="`${row.bucket}: ${row.male} male, ${row.female} female`"
                  >
                    <div class="flex h-full">
                      <div class="bg-sky-500" :style="{ width: `${row.malePct}%` }" />
                      <div class="bg-rose-400" :style="{ width: `${row.femalePct}%` }" />
                    </div>
                  </div>
                  <p class="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                    Male {{ row.malePct }}% · Female {{ row.femalePct }}%
                    <span v-if="row.notRecorded > 0">
                      · {{ row.notRecorded }} not recorded
                    </span>
                  </p>
                </div>
                <span
                  class="w-12 shrink-0 text-right tabular-nums text-gray-600 dark:text-gray-300"
                >
                  {{ row.count }}
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div class="grid gap-6 lg:grid-cols-2">
          <div>
            <h3 class="text-sm font-semibold">Households by branch</h3>
            <p v-if="!summary.households_visible" class="mt-1 text-xs text-gray-500">
              Hidden: this account cannot read households — people counts still hold.
            </p>
            <table
              v-else-if="summary.by_branch.length > 0"
              class="mt-2 min-w-full text-sm"
            >
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th class="py-1 font-medium">Branch</th>
                  <th class="py-1 text-right font-medium">People</th>
                  <th class="py-1 text-right font-medium">Households</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in summary.by_branch" :key="row.branch">
                  <td class="py-1.5 font-medium">
                    {{ row.branch_name ?? 'Unassigned' }}
                  </td>
                  <td class="py-1.5 text-right tabular-nums">
                    <NuxtLink
                      :to="`/people?branch=${encodeURIComponent(row.branch)}&status=all`"
                      class="hover:text-primary-600"
                    >
                      {{ row.people }}
                    </NuxtLink>
                  </td>
                  <td class="py-1.5 text-right tabular-nums">
                    <NuxtLink
                      :to="`/households?branch=${encodeURIComponent(row.branch)}`"
                      class="hover:text-primary-600"
                    >
                      {{ row.households }}
                    </NuxtLink>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="mt-1 text-sm text-gray-500">No scoped records yet.</p>
          </div>

          <div>
            <h3 class="text-sm font-semibold">Households by zone</h3>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Pin map deferred — address text only, so zone counts stand in for the map
              (schemas/household.ts).
            </p>
            <table v-if="summary.by_zone.length > 0" class="mt-2 min-w-full text-sm">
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
                  <td class="py-1.5 text-right tabular-nums">{{ row.households }}</td>
                </tr>
              </tbody>
            </table>
            <p v-else class="mt-1 text-sm text-gray-500">No scoped records yet.</p>
          </div>
        </div>

        <p class="text-xs text-gray-500 dark:text-gray-400">
          <NuxtLink
            to="/people?household=unlinked&status=all"
            class="hover:text-primary-600"
          >
            {{ summary.family.unlinked_people }} people are not linked to any household
          </NuxtLink>
          · aggregates only, no names, birth dates, addresses or contacts in this payload.
        </p>
      </div>
    </UCard>

    <UCard>
      <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SearchInput
          v-model="searchInput"
          placeholder="Search name, phone or email"
          aria-label="Search people"
        />
        <EntitySelect
          v-model="branchIds"
          :items="branchOptions"
          multiple
          placeholder="All branches"
          class="w-full"
          aria-label="Filter by branch"
        />
        <USelectMenu
          v-model="memberships"
          :items="membershipOptions"
          value-key="value"
          multiple
          placeholder="Membership"
          class="w-full"
          aria-label="Filter by membership"
        />
        <EntitySelect
          v-model="departmentIds"
          :items="departmentOptions"
          multiple
          placeholder="All departments"
          class="w-full"
          aria-label="Filter by department"
        />
        <USelectMenu
          v-model="genders"
          :items="genderOptions"
          value-key="value"
          multiple
          placeholder="Gender"
          class="w-full"
          aria-label="Filter by gender"
        />
        <USelectMenu
          v-model="ageBuckets"
          :items="ageBucketOptions"
          value-key="value"
          multiple
          placeholder="Age"
          class="w-full"
          aria-label="Filter by age"
        />
        <USelectMenu
          v-model="profileChecks"
          :items="profileCheckOptions"
          value-key="value"
          multiple
          placeholder="Profile check"
          class="w-full"
          aria-label="Filter by profile check"
        />
        <UInput
          v-model="tagInput"
          placeholder="Tag…"
          class="w-full"
          aria-label="Filter by tag"
        />
        <USelectMenu
          v-model="reviewStates"
          :items="reviewStateOptions"
          value-key="value"
          multiple
          placeholder="Verification review"
          class="w-full"
          aria-label="Filter by verification review"
        />
        <USelectMenu
          v-model="statuses"
          :items="statusOptions"
          value-key="value"
          multiple
          placeholder="Status"
          class="w-full"
          aria-label="Filter by status"
        />
        <USelect
          v-model="householdFilter"
          :items="householdFilterOptions"
          value-key="value"
          placeholder="Family"
          class="w-full"
          aria-label="Filter by family link"
        />
        <UFormField label="Compare with prior year">
          <USwitch v-model="compare" />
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

      <div v-if="pending" class="mt-8 flex justify-center py-10">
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
                label="Person"
                sort-key="person"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                label="Contact"
                sort-key="contact"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                label="Branch"
                sort-key="branch"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                label="Membership"
                sort-key="membership"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                label="Joined"
                sort-key="recent"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                label="Profile check"
                sort-key="profile"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                v-if="showDob"
                label="Age"
                sort-key="age"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
              <SortableTh
                label="Status"
                sort-key="status"
                :active-key="sortKey"
                :direction="sortDir"
                @sort="togglePeopleSort"
              />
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
              <td class="px-3 py-3">
                <div class="flex items-center gap-2">
                  <ProfileAvatar
                    :name="fullName(person)"
                    :photo-url="
                      person.photo_file ? `/api/people/${person.id}/photo` : null
                    "
                    size="sm"
                  />
                  <div class="min-w-0">
                    <NuxtLink
                      :to="`/people/${person.id}`"
                      class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                    >
                      {{ fullName(person) }}
                    </NuxtLink>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      {{ person.gender }}<span v-if="person.is_minor"> · minor</span>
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
              <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                <p>{{ person.phone || '—' }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  {{ person.email || '' }}
                </p>
              </td>
              <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                {{ person.branch_name || '—' }}
              </td>
              <td class="px-3 py-3">
                <UBadge color="neutral" variant="subtle">
                  {{ person.membership_status.replace(/_/g, ' ') }}
                </UBadge>
              </td>
              <td class="px-3 py-3">
                <UBadge :color="profileCheckColor(person)" variant="subtle">
                  {{ profileCheckLabel(person) }}
                </UBadge>
              </td>
              <td class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300">
                {{ joinLabel(person) }}
              </td>
              <td
                v-if="showDob"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ person.age ?? '—' }}
              </td>
              <td class="px-3 py-3">
                <UBadge
                  :color="person.status === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                >
                  {{ person.status }}
                </UBadge>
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

      <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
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
