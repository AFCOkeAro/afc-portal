<script setup lang="ts">
import type { DataQualityReport } from '~/server/utils/data-quality'
import type { DataQualityColumn } from '~/utils/dataQualityTable'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { data, pending, error, refresh } = await useAsyncData('admin-data-quality', () =>
  api.get<{ data: DataQualityReport }>('/api/admin/data-quality'),
)
const report = computed<DataQualityReport | null>(() => data.value?.data ?? null)

const kindLabels: Record<string, string> = {
  branch: 'Church',
  bsc: 'Bible Study Centre',
  school: 'School / outreach',
  household: 'Household',
  person: 'Person',
}

function coordinateLink(kind: string, id: string): string | null {
  if (kind === 'branch') return '/churches'
  if (kind === 'bsc') return `/bscs/${id}`
  if (kind === 'school') return '/avs'
  if (kind === 'household') return `/households/${id}`
  if (kind === 'person') return `/people/${id}`
  return null
}

type CoordinateRow = DataQualityReport['coordinates']['items'][number]
type ContactRow = DataQualityReport['missingContacts']['items'][number]
type DuplicateRow = DataQualityReport['duplicates']['groups'][number]
type IncompleteRow = DataQualityReport['incompleteProfiles']['items'][number]

const coordinateColumns: DataQualityColumn<CoordinateRow>[] = [
  {
    key: 'kind',
    label: 'Type',
    value: (row) => kindLabels[row.kind] ?? row.kind,
  },
  {
    key: 'name',
    label: 'Name',
    value: (row) => row.name,
    link: (row) => coordinateLink(row.kind, row.id),
  },
  { key: 'branch', label: 'Branch', value: (row) => row.branch_name ?? '—' },
  { key: 'zone', label: 'Zone', value: (row) => row.zone_name ?? '—' },
  { key: 'address', label: 'Address', value: (row) => row.address || '—' },
  { key: 'phone', label: 'Phone', value: (row) => row.phone ?? '—' },
  { key: 'email', label: 'Email', value: (row) => row.email ?? '—' },
]

const contactColumns: DataQualityColumn<ContactRow>[] = [
  { key: 'kind', label: 'Type', value: (row) => kindLabels[row.kind] ?? row.kind },
  {
    key: 'name',
    label: 'Name',
    value: (row) => row.name,
    link: (row) => coordinateLink(row.kind, row.id),
  },
  { key: 'branch', label: 'Branch', value: (row) => row.branch_name ?? '—' },
  { key: 'issue', label: 'Issue', value: (row) => row.issue },
  { key: 'phone', label: 'Phone', value: (row) => row.phone ?? '—' },
  { key: 'email', label: 'Email', value: (row) => row.email ?? '—' },
]

const duplicateColumns: DataQualityColumn<DuplicateRow>[] = [
  { key: 'kind', label: 'Type', value: (row) => kindLabels[row.kind] ?? row.kind },
  {
    key: 'reason',
    label: 'Match on',
    value: (row) => (row.reason === 'phone' ? 'Phone' : 'Name + branch'),
  },
  { key: 'key', label: 'Match value', value: (row) => row.key },
  { key: 'count', label: 'Count', value: (row) => row.count },
  {
    key: 'members',
    label: 'Records',
    value: (row) =>
      row.members
        .map(
          (member) =>
            `${member.name}${member.branch_name ? ` (${member.branch_name})` : ''}${member.phone ? ` · ${member.phone}` : ''}`,
        )
        .join('; '),
  },
]

const incompleteColumns: DataQualityColumn<IncompleteRow>[] = [
  {
    key: 'name',
    label: 'Name',
    value: (row) => row.name,
    link: (row) => `/people/${row.id}`,
  },
  { key: 'branch', label: 'Branch', value: (row) => row.branch_name ?? '—' },
  { key: 'missing_count', label: 'Missing fields', value: (row) => row.missing_count },
  {
    key: 'missing_fields',
    label: 'Missing',
    value: (row) => row.missing_fields.join(', '),
  },
]

const coordinateKindOptions = [
  { label: 'All types', value: 'all' },
  ...Object.entries(kindLabels).map(([value, label]) => ({ label, value })),
]
const coordinateKindFilter = (row: CoordinateRow): string => row.kind
const contactKindFilter = (row: ContactRow): string => row.kind
const duplicateKindFilter = (row: DuplicateRow): string => row.kind

const contactKindOptions = [
  { label: 'All types', value: 'all' },
  { label: 'People', value: 'person' },
  { label: 'Households', value: 'household' },
  { label: 'Churches', value: 'branch' },
]
</script>

<template>
  <div>
    <PageHeader
      title="Data quality"
      description="Scoped data quality checks for missing coordinates, missing contacts, duplicate records and incomplete member profiles."
    >
      <template #actions>
        <UButton
          :to="'/api/coordinates/template.csv'"
          external
          target="_blank"
          icon="i-lucide-file-down"
          label="Coordinate import template"
          color="neutral"
          variant="outline"
        />
        <UButton
          :to="'/api/coordinates/missing.csv'"
          external
          target="_blank"
          icon="i-lucide-download"
          label="Missing coordinate CSV"
          color="neutral"
          variant="outline"
        />
        <UButton
          to="/churches#coordinate-completion"
          icon="i-lucide-map-pin"
          label="Open coordinate tool"
          color="neutral"
          variant="outline"
        />
        <UButton
          icon="i-lucide-refresh-cw"
          label="Refresh"
          color="neutral"
          variant="outline"
          :loading="pending"
          @click="refresh()"
        />
      </template>
    </PageHeader>

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <UAlert
      v-else-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      title="Could not load data quality checks"
      :description="error.message"
    />
    <template v-else-if="report">
      <p class="mt-4 text-xs text-gray-500">
        Generated {{ new Date(report.generatedAt).toLocaleString() }} · Scope totals:
        {{ report.totals.branches }} churches · {{ report.totals.households }} households
        · {{ report.totals.people }} active people
      </p>
      <div class="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Missing coordinates</p>
          <p class="mt-1 text-2xl font-semibold">{{ report.coordinates.total }}</p>
          <p class="mt-1 text-xs text-gray-500">
            {{ report.coordinates.counts.branch }} churches ·
            {{ report.coordinates.counts.bsc }} BSCs ·
            {{ report.coordinates.counts.school }} schools ·
            {{ report.coordinates.counts.household }} households ·
            {{ report.coordinates.counts.person }} people
          </p>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Missing contacts</p>
          <p class="mt-1 text-2xl font-semibold">{{ report.missingContacts.total }}</p>
          <p class="mt-1 text-xs text-gray-500">
            {{ report.missingContacts.people }} people ·
            {{ report.missingContacts.households }} households ·
            {{ report.missingContacts.branches }} churches
          </p>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Duplicate groups</p>
          <p class="mt-1 text-2xl font-semibold">{{ report.duplicates.totalGroups }}</p>
          <p class="mt-1 text-xs text-gray-500">
            {{ report.duplicates.personGroups }} people ·
            {{ report.duplicates.householdGroups }} households
          </p>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Incomplete profiles</p>
          <p class="mt-1 text-2xl font-semibold">
            {{ report.incompleteProfiles.total }}
          </p>
          <p class="mt-1 text-xs text-gray-500">
            Top gaps:
            <template
              v-for="(field, index) in report.incompleteProfiles.byField.slice(0, 3)"
              :key="field.key"
            >
              {{ index > 0 ? ', ' : '' }}{{ field.label }} ({{ field.count }})
            </template>
          </p>
        </UCard>
      </div>

      <div class="mt-3 flex flex-wrap gap-2 text-xs">
        <a href="#data-quality-coordinates" class="underline"
          >Jump to missing coordinates</a
        >
        <span aria-hidden="true">·</span>
        <a href="#data-quality-contacts" class="underline">Jump to missing contacts</a>
        <span aria-hidden="true">·</span>
        <a href="#data-quality-duplicates" class="underline">Jump to duplicate groups</a>
        <span aria-hidden="true">·</span>
        <a href="#data-quality-incomplete" class="underline"
          >Jump to incomplete profiles</a
        >
      </div>

      <DataQualityTable
        table-key="data-quality-coordinates"
        title="Missing coordinates"
        description="Records without usable map coordinates. Use the Churches coordinate completion tool or import the filled CSV to bulk-fill only missing coordinates."
        :columns="coordinateColumns"
        :rows="report.coordinates.items"
        search-placeholder="Name, branch, zone, address…"
        filter-label="Type"
        :filter-options="coordinateKindOptions"
        :filter-value="coordinateKindFilter"
      />
      <DataQualityTable
        table-key="data-quality-contacts"
        title="Missing contacts"
        description="Active people with neither phone nor email, households without a phone, and churches missing phone or email."
        :columns="contactColumns"
        :rows="report.missingContacts.items"
        search-placeholder="Name, branch, issue…"
        filter-label="Type"
        :filter-options="contactKindOptions"
        :filter-value="contactKindFilter"
      />
      <DataQualityTable
        table-key="data-quality-duplicates"
        title="Possible duplicate records"
        description="People and households sharing a phone number or the same name within a branch. Review before merging."
        :columns="duplicateColumns"
        :rows="report.duplicates.groups"
        search-placeholder="Name, phone, branch…"
        filter-label="Type"
        :filter-options="[
          { label: 'All types', value: 'all' },
          { label: 'People', value: 'person' },
          { label: 'Households', value: 'household' },
        ]"
        :filter-value="duplicateKindFilter"
      />
      <DataQualityTable
        table-key="data-quality-incomplete"
        title="Incomplete member profiles"
        description="Active members missing required profile fields (address, phone, email, gender or date of birth)."
        :columns="incompleteColumns"
        :rows="report.incompleteProfiles.items"
        search-placeholder="Name, branch, missing field…"
      />
    </template>
  </div>
</template>
