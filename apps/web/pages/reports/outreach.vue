<script setup lang="ts">
import { OUTREACH_LOCATION_CATEGORIES, OUTREACH_LOCATION_OWNERSHIP } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import { formatInt } from '~/utils/format'

definePageMeta({ middleware: 'staff' })

const CATEGORY_LABELS: Record<string, string> = {
  primary_school: 'Primary school',
  secondary_school: 'Secondary school',
  prison: 'Prison',
  skills_centre: 'Skills centre',
  hospital: 'Hospital',
  other: 'Other',
}

interface OutreachReportRow {
  id: string
  name: string
  category: string
  category_label: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  address: string | null
  ownership: string
  contact_name: string | null
  contact_phone: string | null
  visiting_days: string | null
  notes: string | null
  secretary_count: number
  secretary_names: string[]
  has_secretary: boolean
}
interface OutreachReportResponse {
  filters: {
    branch: string | null
    zone: string | null
    area: string | null
    category: string
    ownership: string
    search: string
  }
  rows: OutreachReportRow[]
  meta: {
    total: number
    totals: {
      locations: number
      secretaries: number
      assigned_locations: number
      unassigned_locations: number
    }
    by_category: Array<{ category: string; label: string; count: number }>
    by_ownership: Array<{ ownership: string; count: number }>
  }
}

const api = useApi()
const pageScope = ref({ area: '', zone: '', branch: '' })
const category = ref('all')
const ownership = ref('all')
const searchInput = ref('')
const search = ref('')

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

const categoryOptions = [
  { label: 'All categories', value: 'all' },
  ...OUTREACH_LOCATION_CATEGORIES.map((value) => ({
    label: CATEGORY_LABELS[value] ?? value,
    value,
  })),
]
const ownershipOptions = [
  { label: 'All ownership', value: 'all' },
  ...OUTREACH_LOCATION_OWNERSHIP.map((value) => ({
    label: value === 'public' ? 'Public / government' : 'Private',
    value,
  })),
]

const query = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
  ...(category.value !== 'all' ? { category: category.value } : {}),
  ...(ownership.value !== 'all' ? { ownership: ownership.value } : {}),
  ...(search.value ? { search: search.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'outreach-report',
  () =>
    api.get<OutreachReportResponse>('/api/reports/outreach', {
      query: query.value,
    }),
  { watch: [query] },
)

const csvUrl = computed(() => {
  const params = new URLSearchParams(
    Object.fromEntries(
      Object.entries(query.value).map(([key, value]) => [key, String(value)]),
    ),
  )
  const suffix = params.toString()
  return `/api/reports/outreach.csv${suffix ? `?${suffix}` : ''}`
})

const rows = computed(() => data.value?.rows ?? [])
const columns: TableColumnDef<OutreachReportRow>[] = [
  { key: 'name', label: 'Location', value: (r) => r.name },
  { key: 'category', label: 'Category', value: (r) => r.category_label },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'ownership', label: 'Ownership', value: (r) => r.ownership },
  { key: 'visiting', label: 'Visiting days', value: (r) => r.visiting_days ?? '' },
  { key: 'contact', label: 'Contact', value: (r) => r.contact_name ?? '' },
  {
    key: 'phone',
    label: 'Phone',
    defaultVisible: false,
    value: (r) => r.contact_phone ?? '',
  },
  {
    key: 'secretaries',
    label: 'Secretaries',
    value: (r) =>
      r.secretary_count > 0
        ? `${r.secretary_count} · ${r.secretary_names.join(', ')}`
        : 'Unassigned',
  },
  {
    key: 'address',
    label: 'Address',
    defaultVisible: false,
    value: (r) => r.address ?? '',
  },
  {
    key: 'notes',
    label: 'Notes',
    defaultVisible: false,
    value: (r) => r.notes ?? '',
  },
]
const { visibleKeys, isVisible } = useColumnVisibility('reports-outreach', columns)
</script>

<template>
  <div>
    <PageHeader
      title="Outreach & AVS reports"
      description="Scoped mission fields, outreach list, categories, ownership and secretary coverage — with the same filters in the CSV export."
    >
      <template #actions>
        <UButton
          :to="csvUrl"
          target="_blank"
          rel="noopener"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
        />
        <UButton
          to="/reports"
          color="neutral"
          variant="ghost"
          icon="i-lucide-arrow-left"
          label="Reports"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="reports" active="/reports/outreach" />

    <UCard class="mb-4">
      <PageFilterBar v-model:scope="pageScope" class="mb-3" />
      <div class="grid gap-3 sm:grid-cols-3">
        <UInput
          v-model="searchInput"
          icon="i-lucide-search"
          placeholder="Search location, contact or notes…"
          aria-label="Search outreach locations"
        />
        <USelect
          v-model="category"
          :items="categoryOptions"
          aria-label="Filter by outreach category"
        />
        <USelect
          v-model="ownership"
          :items="ownershipOptions"
          aria-label="Filter by ownership"
        />
      </div>
    </UCard>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not build the Outreach & AVS report"
      :description="error.message"
    />

    <div v-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="data">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <ScoreCard
          label="Mission fields"
          :value="formatInt(data.meta.totals.locations)"
          accent="blue"
        />
        <ScoreCard
          label="Secretaries assigned"
          :value="formatInt(data.meta.totals.secretaries)"
          accent="green"
        />
        <ScoreCard
          label="Locations covered"
          :value="formatInt(data.meta.totals.assigned_locations)"
          accent="teal"
        />
        <ScoreCard
          label="Locations without secretary"
          :value="formatInt(data.meta.totals.unassigned_locations)"
          accent="amber"
        />
      </div>

      <UCard
        v-if="data.meta.by_category.length > 0 || data.meta.by_ownership.length > 0"
        class="mt-4"
      >
        <template #header>
          <h2 class="text-sm font-semibold">Breakdown</h2>
        </template>
        <div class="flex flex-wrap gap-2">
          <UBadge
            v-for="item in data.meta.by_category"
            :key="`cat-${item.category}`"
            color="info"
            variant="subtle"
          >
            {{ item.label }} · {{ formatInt(item.count) }}
          </UBadge>
          <UBadge
            v-for="item in data.meta.by_ownership"
            :key="`own-${item.ownership}`"
            color="neutral"
            variant="subtle"
          >
            {{ item.ownership === 'public' ? 'Public / government' : 'Private' }} ·
            {{ formatInt(item.count) }}
          </UBadge>
        </div>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">
              Outreach locations ({{ formatInt(data.meta.total) }})
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <ColumnVisibilityMenu v-model="visibleKeys" :columns="columns" />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-refresh-cw"
                label="Refresh"
                @click="refresh()"
              />
            </div>
          </div>
        </template>
        <EmptyState
          v-if="rows.length === 0"
          title="No outreach locations match these filters"
          description="Widen the scope, category, ownership or search filters. Add locations on the Outreach & AVS register."
        />
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="isVisible('name')" class="px-3 py-2 font-medium">Location</th>
                <th v-if="isVisible('category')" class="px-3 py-2 font-medium">
                  Category
                </th>
                <th v-if="isVisible('branch')" class="px-3 py-2 font-medium">Branch</th>
                <th v-if="isVisible('zone')" class="px-3 py-2 font-medium">Zone</th>
                <th v-if="isVisible('ownership')" class="px-3 py-2 font-medium">
                  Ownership
                </th>
                <th v-if="isVisible('visiting')" class="px-3 py-2 font-medium">
                  Visiting days
                </th>
                <th v-if="isVisible('contact')" class="px-3 py-2 font-medium">Contact</th>
                <th v-if="isVisible('phone')" class="px-3 py-2 font-medium">Phone</th>
                <th v-if="isVisible('secretaries')" class="px-3 py-2 font-medium">
                  Secretaries
                </th>
                <th v-if="isVisible('address')" class="px-3 py-2 font-medium">Address</th>
                <th v-if="isVisible('notes')" class="px-3 py-2 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="(row, index) in rows"
                :key="row.id"
                :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td v-if="isVisible('name')" class="px-3 py-2 font-medium">
                  {{ row.name }}
                </td>
                <td v-if="isVisible('category')" class="px-3 py-2">
                  {{ row.category_label }}
                </td>
                <td v-if="isVisible('branch')" class="px-3 py-2">
                  {{ row.branch_name ?? '—' }}
                </td>
                <td v-if="isVisible('zone')" class="px-3 py-2">
                  {{ row.zone_name ?? '—' }}
                </td>
                <td v-if="isVisible('ownership')" class="px-3 py-2 capitalize">
                  {{ row.ownership }}
                </td>
                <td v-if="isVisible('visiting')" class="px-3 py-2">
                  {{ row.visiting_days ?? '—' }}
                </td>
                <td v-if="isVisible('contact')" class="px-3 py-2">
                  {{ row.contact_name ?? '—' }}
                </td>
                <td v-if="isVisible('phone')" class="px-3 py-2">
                  {{ row.contact_phone ?? '—' }}
                </td>
                <td v-if="isVisible('secretaries')" class="px-3 py-2 text-xs">
                  <template v-if="row.secretary_count > 0">
                    <UBadge color="success" variant="subtle" size="xs">
                      {{ row.secretary_count }} assigned
                    </UBadge>
                    <span class="mt-1 block text-gray-500">
                      {{ row.secretary_names.join(', ') }}
                    </span>
                  </template>
                  <UBadge v-else color="warning" variant="subtle" size="xs">
                    Unassigned
                  </UBadge>
                </td>
                <td v-if="isVisible('address')" class="px-3 py-2 text-xs">
                  {{ row.address ?? '—' }}
                </td>
                <td v-if="isVisible('notes')" class="px-3 py-2 text-xs">
                  {{ row.notes ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>
  </div>
</template>
