<script setup lang="ts">
/**
 * Workers directory (restructure Phase 2 Workers hub).
 *
 * Directory of people carrying church worker offices (Pastor, Minister,
 * Teacher, Chorister, Usher, AVS, Altar Worker or custom labels) with
 * search, office/branch/status filters, summary counts and CSV export.
 * The review queue is the Claims tab; the public claim form stays
 * /workers/claim.
 */
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import WorkersHubTabs from '~/components/WorkersHubTabs.vue'

definePageMeta({ middleware: 'staff' })

interface WorkerRole {
  label: string
  office: string
  year: number | null
}

interface WorkerRow {
  id: string
  display_name: string
  first_name: string | null
  last_name: string | null
  preferred_name: string | null
  phone: string | null
  email: string | null
  branch: string | null
  branch_name: string | null
  hq_worker_id: number | null
  membership_status: string | null
  status: string | null
  photo_file: string | null
  worker_roles: string[]
  roles: WorkerRole[]
  offices: string[]
  has_year_gap: boolean
  appointed_year: number | null
}

interface WorkerSummary {
  total: number
  without_year: number
  offices: string[]
  by_office: Array<{ office: string; count: number }>
  by_branch: Array<{ branch: string | null; branch_name: string; count: number }>
}

const api = useApi()
const { branchOptions } = useBranchOptions()

const search = ref('')
const office = ref('all')
const branch = ref('all')
const status = ref('active')

const branchFilterOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...branchOptions.value,
])
const statusOptions = [
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
  { label: 'Archived', value: 'archived' },
  { label: 'All statuses', value: 'all' },
]

const query = computed(() => ({
  ...(search.value.trim() ? { search: search.value.trim() } : {}),
  ...(office.value !== 'all' ? { office: office.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(status.value !== 'active' ? { status: status.value } : {}),
}))

const { data, pending, error } = await useAsyncData(
  'workers-directory',
  () =>
    api.get<{
      data: WorkerRow[]
      summary: WorkerSummary
      office_options: string[]
    }>('/api/workers/directory', {
      query: query.value,
    }),
  { watch: [query] },
)

const officeOptions = computed(() => [
  { label: 'All offices', value: 'all' },
  ...((data.value?.office_options ?? []).map((name: string) => ({
    label: name,
    value: name,
  })) as Array<{ label: string; value: string }>),
])
const rows = computed(() => data.value?.data ?? [])
const summary = computed(
  (): WorkerSummary =>
    data.value?.summary ?? {
      total: 0,
      without_year: 0,
      offices: [],
      by_office: [],
      by_branch: [],
    },
)
const errorMessage = computed(() => {
  const cause = error.value as { data?: { message?: string }; message?: string } | null
  return (
    cause?.data?.message ??
    cause?.message ??
    (error.value ? 'Could not load the worker directory.' : '')
  )
})

function officeChipColor(officeName: string): 'primary' | 'neutral' | 'info' | 'warning' {
  const key = officeName.toLowerCase()
  if (key.includes('pastor') || key.includes('minister')) return 'primary'
  if (key.includes('teacher')) return 'info'
  if (key.includes('usher') || key.includes('avs')) return 'warning'
  return 'neutral'
}

function initials(row: WorkerRow): string {
  return (
    [row.first_name, row.last_name]
      .filter(Boolean)
      .map((part) => String(part).trim().charAt(0).toUpperCase())
      .join('') || 'W'
  )
}

function clearFilters(): void {
  search.value = ''
  office.value = 'all'
  branch.value = 'all'
  status.value = 'active'
}

function exportCsv(): void {
  downloadCsv(
    `workers-directory-${new Date().toISOString().slice(0, 10)}.csv`,
    [
      'Name',
      'Offices',
      'Appointment years',
      'Branch',
      'Worker ID',
      'Membership',
      'Status',
      'Phone',
      'Email',
    ],
    rows.value.map((row: WorkerRow) => [
      row.display_name,
      row.offices.join('; '),
      row.worker_roles.join('; '),
      row.branch_name ?? '',
      row.hq_worker_id ?? '',
      row.membership_status ?? '',
      row.status ?? '',
      row.phone ?? '',
      row.email ?? '',
    ]),
  )
}
</script>

<template>
  <div>
    <PageHeader
      title="Workers"
      description="Church worker directory by office and branch, with worker claims review one tab away."
    >
      <template #actions>
        <UButton
          to="/workers/claim"
          target="_blank"
          color="neutral"
          variant="outline"
          icon="i-lucide-user-check"
          label="Public claim form"
        />
        <UButton
          icon="i-lucide-download"
          color="neutral"
          variant="outline"
          label="Export CSV"
          :disabled="rows.length === 0"
          @click="exportCsv"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="office" active="/workers" />
    <WorkersHubTabs active="directory" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard label="Workers" :value="summary.total" accent="blue" />
      <ScoreCard
        label="Offices represented"
        :value="summary.offices.length"
        accent="green"
      />
      <ScoreCard
        label="Missing appointment year"
        :value="summary.without_year"
        :hint="
          summary.without_year > 0
            ? 'Some worker labels need a year'
            : 'All labels have a year'
        "
        accent="amber"
      />
      <ScoreCard
        label="Branches represented"
        :value="summary.by_branch.length"
        accent="violet"
      />
    </div>

    <UAlert
      v-if="summary.without_year > 0"
      class="mt-4"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      title="Some worker offices have no appointment year"
      :description="`${summary.without_year} worker${summary.without_year === 1 ? '' : 's'} carry a bare office label. Open the person profile to add the appointment year.`"
    />

    <UAlert
      v-if="errorMessage"
      class="mt-4"
      color="error"
      variant="subtle"
      :title="errorMessage"
    />

    <UCard class="mt-4">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div class="min-w-64 flex-1">
          <label for="workers-search" class="mb-1 block text-sm font-medium"
            >Search</label
          >
          <UInput
            id="workers-search"
            v-model="search"
            icon="i-lucide-search"
            placeholder="Name, phone, email, WID or office"
            aria-label="Search workers"
            class="w-full"
          />
        </div>
        <div class="w-full lg:w-56">
          <label for="workers-office" class="mb-1 block text-sm font-medium"
            >Office</label
          >
          <USelect
            id="workers-office"
            v-model="office"
            :items="officeOptions"
            class="w-full"
          />
        </div>
        <div class="w-full lg:w-64">
          <label for="workers-branch" class="mb-1 block text-sm font-medium"
            >Branch</label
          >
          <EntitySelect
            id="workers-branch"
            v-model="branch"
            :items="branchFilterOptions"
            class="w-full"
          />
        </div>
        <div class="w-full lg:w-44">
          <label for="workers-status" class="mb-1 block text-sm font-medium"
            >Status</label
          >
          <USelect
            id="workers-status"
            v-model="status"
            :items="statusOptions"
            class="w-full"
          />
        </div>
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-x"
          label="Clear"
          @click="clearFilters"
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
        class="mt-4"
        title="No workers match these filters"
        description="Try another office, branch, status or search term."
      >
        <template #actions>
          <UButton
            color="neutral"
            variant="ghost"
            label="Clear filters"
            @click="clearFilters"
          />
        </template>
      </EmptyState>

      <div v-else class="mt-4 overflow-x-auto">
        <table v-table-standard class="min-w-full text-sm">
          <thead
            class="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
          >
            <tr>
              <th class="px-2 py-2 font-medium">Worker</th>
              <th class="px-2 py-2 font-medium">Offices &amp; appointment years</th>
              <th class="px-2 py-2 font-medium">Branch</th>
              <th class="px-2 py-2 font-medium">Contact</th>
              <th class="px-2 py-2 font-medium">WID</th>
              <th class="px-2 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in rows" :key="row.id">
              <td class="px-2 py-3 align-top">
                <NuxtLink
                  :to="`/people/${row.id}`"
                  class="flex items-center gap-2 font-medium text-primary-700 hover:underline dark:text-primary-300"
                >
                  <span
                    class="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-100 text-xs font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-200"
                  >
                    <img
                      v-if="row.photo_file"
                      :src="`/api/people/${row.id}/photo`"
                      :alt="row.display_name"
                      class="size-8 object-cover"
                    />
                    <span v-else>{{ initials(row) }}</span>
                  </span>
                  <span>{{ row.display_name }}</span>
                </NuxtLink>
              </td>
              <td class="px-2 py-3 align-top">
                <div class="flex flex-wrap gap-1">
                  <UBadge
                    v-for="role in row.roles"
                    :key="role.label"
                    :color="role.year === null ? 'warning' : officeChipColor(role.office)"
                    variant="subtle"
                    size="sm"
                  >
                    {{ role.label }}
                  </UBadge>
                </div>
              </td>
              <td class="px-2 py-3 align-top">
                <NuxtLink
                  v-if="row.branch"
                  :to="`/branches/${row.branch}`"
                  class="text-gray-700 hover:underline dark:text-gray-300"
                >
                  {{ row.branch_name ?? 'View branch' }}
                </NuxtLink>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td class="px-2 py-3 align-top text-gray-600 dark:text-gray-300">
                <p v-if="row.phone">{{ row.phone }}</p>
                <p v-if="row.email" class="break-all text-xs">{{ row.email }}</p>
                <span v-if="!row.phone && !row.email" class="text-gray-400">—</span>
              </td>
              <td
                class="px-2 py-3 align-top tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ row.hq_worker_id ?? '—' }}
              </td>
              <td class="px-2 py-3 align-top">
                <UBadge
                  :color="row.status === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                  size="sm"
                >
                  {{ row.status ?? 'unknown' }}
                </UBadge>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
