<script setup lang="ts">
import type { BranchSummary } from '~/types/portal'
import { formatNaira } from '~/utils/finance-real'

interface AllowanceRow {
  id: string
  region: string
  area: string
  person: string | null
  branch: string | null
  branch_name: string | null
  name: string
  designation: string
  zone_branch: string | null
  basic_stipend: string | null
  data_allowance: string | null
  housekeep_allowance: string | null
  vehicle_allowance: string | null
  driver_allowance: string | null
  fuel_allowance: string | null
  newspaper_allowance: string | null
  others_allowance: string | null
  active: boolean
  notes: string | null
}

const AMOUNT_FIELDS = [
  'basic_stipend',
  'data_allowance',
  'housekeep_allowance',
  'vehicle_allowance',
  'driver_allowance',
  'fuel_allowance',
  'newspaper_allowance',
  'others_allowance',
] as const

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const search = ref('')
const areaFilter = ref('all')
const activeFilter = ref('all')

const { data: refsData } = await useAsyncData('finance-allowance-refs', async () => {
  const [branches, areas] = await Promise.all([
    api.get<BranchSummary[]>('/api/branches').catch(() => [] as BranchSummary[]),
    api
      .get<Array<{ id: string; name: string }>>('/api/areas')
      .catch(() => [] as Array<{ id: string; name: string }>),
  ])
  return { branches, areas }
})
const branches = computed<BranchSummary[]>(() => refsData.value?.branches ?? [])
const areaRows = computed<Array<{ id: string; name: string }>>(
  () => refsData.value?.areas ?? [],
)
const areaNameById = computed(
  () =>
    new Map(
      areaRows.value.map((area: { id: string; name: string }) => [
        String(area.id),
        area.name,
      ]),
    ),
)
const branchOptions = computed(() =>
  branches.value.map((branch: BranchSummary) => ({
    label: branch.name,
    value: branch.id,
  })),
)

const { personOptions, personPending, onPersonSearch, personById } = usePersonSearch()

const query = computed(() => ({
  ...(search.value.trim() ? { search: search.value.trim() } : {}),
  ...(areaFilter.value !== 'all' ? { area: areaFilter.value } : {}),
  ...(activeFilter.value !== 'all' ? { active: activeFilter.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'finance-real-allowances',
  () =>
    api.get<{ data: AllowanceRow[]; meta: { total: number } }>(
      '/api/finance/allowances',
      { query: query.value },
    ),
  { watch: [query] },
)

const rows = computed<AllowanceRow[]>(() => (data.value?.data as AllowanceRow[]) ?? [])
const areaFilterOptions = computed(() => {
  const areas = [...new Set(rows.value.map((row: AllowanceRow) => row.area))].sort()
  return [
    { label: 'All areas', value: 'all' },
    ...areas.map((area) => ({ label: area, value: area })),
  ]
})
const activeOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
]

function numeric(value: string | number | null | undefined): number {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}
function rowTotal(row: AllowanceRow): number {
  return AMOUNT_FIELDS.reduce((sum, field) => sum + numeric(row[field]), 0)
}
const activeCount = computed(
  () => rows.value.filter((row: AllowanceRow) => row.active).length,
)
const totalMonthly = computed(() =>
  rows.value.reduce((sum: number, row: AllowanceRow) => sum + rowTotal(row), 0),
)
const regionsCount = computed(
  () => new Set(rows.value.map((row: AllowanceRow) => row.region)).size,
)

const showForm = ref(false)
const editingId = ref('')
const saving = ref(false)
const formError = ref('')
const form = reactive({
  region: 'LAGOS',
  area: '',
  person: '',
  branch: '',
  name: '',
  designation: '',
  zone_branch: '',
  basic_stipend: '',
  data_allowance: '',
  housekeep_allowance: '',
  vehicle_allowance: '',
  driver_allowance: '',
  fuel_allowance: '',
  newspaper_allowance: '',
  others_allowance: '',
  active: true,
  notes: '',
})

const areaSelectOptions = computed(() => {
  const names = areaRows.value.map((area: { id: string; name: string }) => area.name)
  if (form.area && !names.includes(form.area)) names.push(form.area)
  return names.sort().map((name: string) => ({ label: name, value: name }))
})
const personSelectOptions = computed(() => {
  const options = [...personOptions.value]
  if (form.person && !options.some((option) => option.value === form.person)) {
    options.unshift({
      label: form.name ? `${form.name} — current` : 'Current person',
      value: form.person,
    })
  }
  return options
})

function emptyAmounts(): Record<string, string> {
  return {
    basic_stipend: '',
    data_allowance: '',
    housekeep_allowance: '',
    vehicle_allowance: '',
    driver_allowance: '',
    fuel_allowance: '',
    newspaper_allowance: '',
    others_allowance: '',
  }
}

function onPersonSelected(value: string | string[] | undefined): void {
  const id = typeof value === 'string' ? value : ''
  form.person = id
  if (!id) return
  const person = personById.value.get(id)
  if (!person) return
  const name = [person.last_name, person.preferred_name || person.first_name]
    .filter(Boolean)
    .join(' ')
    .trim()
  if (name) form.name = name
}

function onBranchSelected(value: string | string[] | undefined): void {
  const id = typeof value === 'string' ? value : ''
  form.branch = id
  const branch = branches.value.find((row: BranchSummary) => row.id === id)
  if (!branch) {
    form.zone_branch = ''
    return
  }
  form.zone_branch = branch.name
  const areaName = branch.area ? areaNameById.value.get(String(branch.area)) : undefined
  if (areaName) form.area = areaName
}

function openCreate(): void {
  editingId.value = ''
  formError.value = ''
  Object.assign(form, {
    region: 'LAGOS',
    area: areaFilter.value !== 'all' ? areaFilter.value : '',
    person: '',
    branch: '',
    name: '',
    designation: '',
    zone_branch: '',
    ...emptyAmounts(),
    active: true,
    notes: '',
  })
  showForm.value = true
}

function openEdit(row: AllowanceRow): void {
  editingId.value = row.id
  formError.value = ''
  Object.assign(form, {
    region: row.region,
    area: row.area,
    person: row.person ?? '',
    branch: row.branch ?? '',
    name: row.name,
    designation: row.designation,
    zone_branch: row.zone_branch ?? '',
    basic_stipend: row.basic_stipend ?? '',
    data_allowance: row.data_allowance ?? '',
    housekeep_allowance: row.housekeep_allowance ?? '',
    vehicle_allowance: row.vehicle_allowance ?? '',
    driver_allowance: row.driver_allowance ?? '',
    fuel_allowance: row.fuel_allowance ?? '',
    newspaper_allowance: row.newspaper_allowance ?? '',
    others_allowance: row.others_allowance ?? '',
    active: row.active,
    notes: row.notes ?? '',
  })
  showForm.value = true
}

async function save(): Promise<void> {
  formError.value = ''
  if (!form.person) {
    formError.value = 'Choose the person from the list.'
    return
  }
  if (!form.name.trim()) {
    formError.value = 'The person name could not be resolved; choose the person again.'
    return
  }
  if (!form.branch) {
    formError.value = 'Choose the branch (church) from the list.'
    return
  }
  if (!form.area.trim() || !form.designation.trim()) {
    formError.value = 'Area and designation are required.'
    return
  }
  const payload = {
    region: form.region.trim() || 'LAGOS',
    area: form.area.trim(),
    person: form.person,
    branch: form.branch,
    name: form.name.trim(),
    designation: form.designation.trim(),
    zone_branch: form.zone_branch,
    basic_stipend: String(form.basic_stipend || '0'),
    data_allowance: String(form.data_allowance || '0'),
    housekeep_allowance: String(form.housekeep_allowance || '0'),
    vehicle_allowance: String(form.vehicle_allowance || '0'),
    driver_allowance: String(form.driver_allowance || '0'),
    fuel_allowance: String(form.fuel_allowance || '0'),
    newspaper_allowance: String(form.newspaper_allowance || '0'),
    others_allowance: String(form.others_allowance || '0'),
    active: form.active,
    ...(form.notes ? { notes: form.notes } : {}),
  }
  saving.value = true
  try {
    if (editingId.value) {
      await api.patch(`/api/finance/allowances/${editingId.value}`, payload)
    } else {
      await api.post('/api/finance/allowances', payload)
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the allowance row.'
  } finally {
    saving.value = false
  }
}

async function toggleActive(row: AllowanceRow): Promise<void> {
  formError.value = ''
  try {
    await api.patch(`/api/finance/allowances/${row.id}`, { active: !row.active })
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not update the allowance status.'
  }
}

async function removeRow(row: AllowanceRow): Promise<void> {
  const ok = await confirmAction({
    title: 'Delete allowance row?',
    message: `Delete the allowance row for ${row.name}? This cannot be undone.`,
    confirmLabel: 'Delete row',
  })
  if (!ok) return
  formError.value = ''
  try {
    await api.remove(`/api/finance/allowances/${row.id}`)
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not delete the allowance row.'
  }
}
</script>

<template>
  <div class="grid gap-4">
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the allowance schedule"
      :description="error.message"
    />
    <UAlert
      color="info"
      variant="subtle"
      title="Restricted staff allowance schedule"
      description="Visible only to area and super administrators. Amounts are monthly NGN allowances from the Treasury schedule."
    />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard label="Allowance rows" :value="rows.length" accent="blue" />
      <ScoreCard label="Active staff" :value="activeCount" accent="green" />
      <ScoreCard label="Regions" :value="regionsCount" accent="amber" />
      <ScoreCard
        label="Total monthly allowances"
        :value="formatNaira(totalMonthly)"
        accent="violet"
      />
    </div>

    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Search">
          <UInput
            v-model="search"
            icon="i-lucide-search"
            placeholder="Name, designation, branch…"
            class="w-64"
          />
        </UFormField>
        <UFormField label="Area">
          <USelect v-model="areaFilter" :items="areaFilterOptions" class="w-48" />
        </UFormField>
        <UFormField label="Status">
          <USelect v-model="activeFilter" :items="activeOptions" class="w-40" />
        </UFormField>
        <UButton
          class="ml-auto"
          label="Refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          @click="refresh()"
        />
        <UButton label="Add allowance" icon="i-lucide-plus" @click="openCreate" />
      </div>
    </UCard>

    <UAlert v-if="formError" color="error" variant="subtle" :description="formError" />

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Allowance schedule</h2>
          <span class="text-xs text-gray-500">{{ rows.length }} row(s)</span>
        </div>
      </template>
      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-8"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="rows.length === 0"
        title="No allowance rows yet"
        description="Add the allowance schedule rows from the Treasury template."
      />
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Region</th>
              <th class="px-2 py-2 font-medium">Area</th>
              <th class="px-2 py-2 font-medium">Name</th>
              <th class="px-2 py-2 font-medium">Designation</th>
              <th class="px-2 py-2 font-medium">Branch</th>
              <th class="px-2 py-2 font-medium">Basic stipend</th>
              <th class="px-2 py-2 font-medium">Data</th>
              <th class="px-2 py-2 font-medium">Housekeep</th>
              <th class="px-2 py-2 font-medium">Vehicle</th>
              <th class="px-2 py-2 font-medium">Driver</th>
              <th class="px-2 py-2 font-medium">Fuel</th>
              <th class="px-2 py-2 font-medium">Newspaper</th>
              <th class="px-2 py-2 font-medium">Others</th>
              <th class="px-2 py-2 font-medium">Total</th>
              <th class="px-2 py-2 font-medium">Status</th>
              <th class="px-2 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in rows" :key="row.id">
              <td class="px-2 py-2">{{ row.region }}</td>
              <td class="px-2 py-2">{{ row.area }}</td>
              <td class="px-2 py-2 font-medium">{{ row.name }}</td>
              <td class="px-2 py-2">{{ row.designation }}</td>
              <td class="px-2 py-2">{{ row.branch_name || row.zone_branch || '—' }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.basic_stipend) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.data_allowance) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.housekeep_allowance) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.vehicle_allowance) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.driver_allowance) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.fuel_allowance) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.newspaper_allowance) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.others_allowance) }}</td>
              <td class="px-2 py-2 font-semibold">{{ formatNaira(rowTotal(row)) }}</td>
              <td class="px-2 py-2">
                <UBadge :color="row.active ? 'success' : 'neutral'" variant="subtle">
                  {{ row.active ? 'Active' : 'Inactive' }}
                </UBadge>
              </td>
              <td class="px-2 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEdit(row)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    :label="row.active ? 'Archive' : 'Restore'"
                    @click="toggleActive(row)"
                  />
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    label="Delete"
                    @click="removeRow(row)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editingId ? 'Edit allowance row' : 'Add allowance row'"
      :dismissible="false"
      :ui="{ content: 'max-w-4xl' }"
    >
      <template #body>
        <UAlert
          v-if="formError"
          class="mb-3"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <div class="grid gap-3 sm:grid-cols-3">
          <UFormField label="Person" required class="sm:col-span-2">
            <EntitySelect
              v-model="form.person"
              :items="personSelectOptions"
              :loading="personPending"
              server-search
              placeholder="Type a name to search…"
              class="w-full"
              aria-label="Allowance person"
              @update:model-value="onPersonSelected"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Name (auto from person)">
            <UInput :model-value="form.name" disabled class="w-full" />
          </UFormField>
          <UFormField label="Region" required>
            <UInput v-model="form.region" class="w-full" />
          </UFormField>
          <UFormField label="Area" required>
            <USelect
              v-model="form.area"
              :items="areaSelectOptions"
              class="w-full"
              placeholder="Choose area"
            />
          </UFormField>
          <UFormField label="Branch" required>
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              class="w-full"
              placeholder="Choose branch"
              @update:model-value="onBranchSelected"
            />
          </UFormField>
          <UFormField label="Designation" required>
            <UInput v-model="form.designation" class="w-full" />
          </UFormField>
          <UFormField label="Basic stipend">
            <UInput
              v-model="form.basic_stipend"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Data allowance">
            <UInput
              v-model="form.data_allowance"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Housekeep allowance">
            <UInput
              v-model="form.housekeep_allowance"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Vehicle">
            <UInput
              v-model="form.vehicle_allowance"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Driver">
            <UInput
              v-model="form.driver_allowance"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Fuel allowance">
            <UInput
              v-model="form.fuel_allowance"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Newspaper allowance">
            <UInput
              v-model="form.newspaper_allowance"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Others">
            <UInput
              v-model="form.others_allowance"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Active">
            <USwitch v-model="form.active" />
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-3">
            <UInput v-model="form.notes" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton label="Save allowance" :loading="saving" @click="save" />
        </div>
      </template>
    </UModal>
  </div>
</template>
