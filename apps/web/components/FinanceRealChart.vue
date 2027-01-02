<script setup lang="ts">
import {
  FINANCE_SECTIONS,
  FINANCE_SECTION_LABELS,
  type FinanceSection,
} from '@afc/shared'

interface AccountRow {
  id: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: FinanceSection
  scope_level: 'branch' | 'area' | 'both'
  sort_order: number
  active: boolean
}

const api = useApi()
const { data, pending, error } = await useAsyncData('finance-real-chart', () =>
  api.get<{ data: AccountRow[] }>('/api/finance/chart'),
)
const rows = computed<AccountRow[]>(() => data.value?.data ?? [])
const search = ref('')
const section = ref('all')
const scopeLevel = ref('all')

const sectionOptions = [
  { label: 'All sections', value: 'all' },
  ...FINANCE_SECTIONS.map((value) => ({
    label: FINANCE_SECTION_LABELS[value],
    value,
  })),
]
const scopeOptions = [
  { label: 'All scopes', value: 'all' },
  { label: 'Branch', value: 'branch' },
  { label: 'Area', value: 'area' },
  { label: 'Both', value: 'both' },
]

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()
  const list: AccountRow[] = rows.value ?? []
  return list.filter((row: AccountRow) => {
    if (section.value !== 'all' && row.section !== section.value) return false
    if (scopeLevel.value !== 'all' && row.scope_level !== scopeLevel.value) return false
    if (!term) return true
    return [row.sage_code ?? '', row.qb_code ?? '', row.name, row.section]
      .join(' ')
      .toLowerCase()
      .includes(term)
  })
})
const counts = computed(() => {
  const map: Record<'branch' | 'area' | 'both', number> = { branch: 0, area: 0, both: 0 }
  for (const row of (filtered.value ?? []) as AccountRow[]) map[row.scope_level] += 1
  return map
})
const grouped = computed(() =>
  FINANCE_SECTIONS.map((key) => ({
    key,
    label: FINANCE_SECTION_LABELS[key],
    rows: ((filtered.value ?? []) as AccountRow[]).filter(
      (row: AccountRow) => row.section === key,
    ),
  })).filter((group) => group.rows.length > 0),
)
</script>

<template>
  <div class="grid gap-4">
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the finance chart"
      :description="error.message"
    />
    <div class="grid gap-3 sm:grid-cols-4">
      <ScoreCard label="Chart lines" :value="rows.length" accent="blue" />
      <ScoreCard label="Branch lines" :value="counts.branch" accent="green" />
      <ScoreCard label="Area lines" :value="counts.area" accent="amber" />
      <ScoreCard label="All scopes" :value="counts.both" accent="violet" />
    </div>

    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Search">
          <UInput
            v-model="search"
            icon="i-lucide-search"
            placeholder="Name or code…"
            class="w-64"
          />
        </UFormField>
        <UFormField label="Section">
          <USelect v-model="section" :items="sectionOptions" class="w-48" />
        </UFormField>
        <UFormField label="Scope">
          <USelect v-model="scopeLevel" :items="scopeOptions" class="w-40" />
        </UFormField>
        <span class="ml-auto text-xs text-gray-500">{{ filtered.length }} line(s)</span>
      </div>
    </UCard>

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
      v-else-if="filtered.length === 0"
      title="No chart lines match"
      description="Clear the search or change the section and scope filters."
    />
    <template v-else>
      <UCard v-for="group in grouped" :key="group.key">
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-semibold">{{ group.label }}</h2>
            <span class="text-xs text-gray-500">{{ group.rows.length }} line(s)</span>
          </div>
        </template>
        <div class="overflow-x-auto">
          <table v-table-standard class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-2 font-medium">Code</th>
                <th class="px-2 py-2 font-medium">Account name</th>
                <th class="px-2 py-2 font-medium">Scope</th>
                <th class="px-2 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in group.rows" :key="row.id">
                <td class="px-2 py-2 font-mono text-xs">
                  {{ row.sage_code || row.qb_code || '—' }}
                </td>
                <td class="px-2 py-2">
                  <span class="font-medium">{{ row.name }}</span
                  ><span
                    v-if="row.sage_code && row.qb_code"
                    class="block text-xs text-gray-500"
                    >{{ row.qb_code }}</span
                  >
                </td>
                <td class="px-2 py-2 capitalize">{{ row.scope_level }}</td>
                <td class="px-2 py-2">
                  <UBadge :color="row.active ? 'success' : 'neutral'" variant="subtle">
                    {{ row.active ? 'Active' : 'Inactive' }}
                  </UBadge>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>
  </div>
</template>
