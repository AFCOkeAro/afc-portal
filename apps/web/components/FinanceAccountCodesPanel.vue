<script setup lang="ts">
/**
 * Finance account codes / chart of accounts (restructure Phase 2).
 * Global list for every staff role; create/update/delete follows the finance
 * account-code permission (area and super admins).
 */
import { COLLECTIONS } from '@afc/shared'

interface AccountCodeRow {
  id: string
  code: string
  name: string
  account_type: 'income' | 'expense' | 'asset' | 'liability' | 'equity'
  category: string | null
  description: string | null
  active: boolean
  sort: number
}

const api = useApi()
const permissions = usePermissions()
const canCreate = computed(() =>
  permissions.can(COLLECTIONS.financeAccountCodes, 'create'),
)
const canUpdate = computed(() =>
  permissions.can(COLLECTIONS.financeAccountCodes, 'update'),
)
const canDelete = computed(() =>
  permissions.can(COLLECTIONS.financeAccountCodes, 'delete'),
)

const TYPE_OPTIONS = [
  { label: 'Income', value: 'income', icon: 'i-lucide-trending-up' },
  { label: 'Expense', value: 'expense', icon: 'i-lucide-trending-down' },
  { label: 'Asset', value: 'asset', icon: 'i-lucide-landmark' },
  { label: 'Liability', value: 'liability', icon: 'i-lucide-scale' },
  { label: 'Equity', value: 'equity', icon: 'i-lucide-coins' },
]
const TYPE_LABELS: Record<string, string> = Object.fromEntries(
  TYPE_OPTIONS.map((entry) => [entry.value, entry.label]),
)
const TYPE_COLORS: Record<string, 'success' | 'warning' | 'info' | 'error' | 'neutral'> =
  {
    income: 'success',
    expense: 'warning',
    asset: 'info',
    liability: 'error',
    equity: 'neutral',
  }
const TYPE_FILTERS = [{ label: 'All types', value: 'all' }, ...TYPE_OPTIONS]

const { data, pending, error, refresh } = await useAsyncData(
  'finance-account-codes',
  () => api.get<{ data: AccountCodeRow[] }>('/api/finance/account-codes'),
)
const rows = computed<AccountCodeRow[]>(() => data.value?.data ?? [])
const search = ref('')
const typeFilter = ref('all')
const activeFilter = ref('all')

const activeOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
]
const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()
  return rows.value.filter((row: AccountCodeRow) => {
    if (typeFilter.value !== 'all' && row.account_type !== typeFilter.value) return false
    if (activeFilter.value === 'active' && !row.active) return false
    if (activeFilter.value === 'inactive' && row.active) return false
    if (!term) return true
    return [row.code, row.name, row.category ?? '', row.description ?? '']
      .join(' ')
      .toLowerCase()
      .includes(term)
  })
})
const counts = computed(() => {
  const map: Record<string, number> = {
    income: 0,
    expense: 0,
    asset: 0,
    liability: 0,
    equity: 0,
  }
  for (const row of rows.value)
    if (row.active) map[row.account_type] = (map[row.account_type] ?? 0) + 1
  return map
})
const activeCount = computed(
  () =>
    (rows.value as AccountCodeRow[]).filter((row: AccountCodeRow) => row.active).length,
)

const showForm = ref(false)
const editingId = ref('')
const saving = ref(false)
const formError = ref('')
const form = reactive({
  code: '',
  name: '',
  account_type: 'income',
  category: '',
  description: '',
  active: true,
  sort: 0,
})

function openCreate(): void {
  editingId.value = ''
  formError.value = ''
  Object.assign(form, {
    code: '',
    name: '',
    account_type: 'income',
    category: '',
    description: '',
    active: true,
    sort: 0,
  })
  showForm.value = true
}

function openEdit(row: AccountCodeRow): void {
  editingId.value = row.id
  formError.value = ''
  Object.assign(form, {
    code: row.code,
    name: row.name,
    account_type: row.account_type,
    category: row.category ?? '',
    description: row.description ?? '',
    active: row.active,
    sort: row.sort,
  })
  showForm.value = true
}

async function save(): Promise<void> {
  formError.value = ''
  saving.value = true
  try {
    const body = { ...form, code: form.code.trim().toUpperCase(), name: form.name.trim() }
    if (editingId.value) {
      await api.patch(`/api/finance/account-codes/${editingId.value}`, body)
    } else {
      await api.post('/api/finance/account-codes', body)
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the account code'
  } finally {
    saving.value = false
  }
}

async function toggleActive(row: AccountCodeRow): Promise<void> {
  formError.value = ''
  try {
    await api.patch(`/api/finance/account-codes/${row.id}`, { active: !row.active })
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not update the account code'
  }
}

async function remove(row: AccountCodeRow): Promise<void> {
  formError.value = ''
  try {
    await api.remove(`/api/finance/account-codes/${row.id}`)
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not delete the account code'
  }
}
</script>

<template>
  <div>
    <div class="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard label="Account codes" :value="rows.length" accent="blue" />
      <ScoreCard label="Active" :value="activeCount" accent="green" />
      <ScoreCard label="Income codes" :value="counts.income ?? 0" accent="teal" />
      <ScoreCard label="Expense codes" :value="counts.expense ?? 0" accent="amber" />
    </div>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load account codes"
      :description="error.message"
    />
    <UAlert
      v-if="formError"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Account code action failed"
      :description="formError"
    />

    <UCard v-if="showForm" class="mb-4">
      <template #header>
        <h2 class="text-base font-semibold">
          {{ editingId ? 'Edit account code' : 'Add account code' }}
        </h2>
      </template>
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField label="Code" required>
          <UInput v-model="form.code" placeholder="e.g. INC-001" class="w-full" />
        </UFormField>
        <UFormField label="Name" required>
          <UInput
            v-model="form.name"
            placeholder="e.g. Tithes & offerings"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Account type" required>
          <USelect
            v-model="form.account_type"
            :items="TYPE_OPTIONS"
            value-key="value"
            label-key="label"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Category (optional)">
          <UInput
            v-model="form.category"
            placeholder="e.g. Recurring income"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Description (optional)" class="sm:col-span-2">
          <UInput
            v-model="form.description"
            placeholder="What is this code used for?"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Sort order">
          <UInput
            v-model.number="form.sort"
            type="number"
            min="0"
            max="9999"
            class="w-full"
          />
        </UFormField>
        <div class="flex items-end gap-2">
          <label class="flex items-center gap-2 text-sm">
            <input
              v-model="form.active"
              type="checkbox"
              class="size-4 accent-primary-600"
            />
            Active
          </label>
        </div>
      </div>
      <div class="mt-4 flex gap-2">
        <UButton
          :label="editingId ? 'Save changes' : 'Create account code'"
          icon="i-lucide-save"
          :loading="saving"
          @click="save()"
        />
        <UButton
          label="Cancel"
          color="neutral"
          variant="ghost"
          @click="showForm = false"
        />
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold">Chart of accounts</h2>
            <p class="mt-0.5 text-xs text-gray-500">
              Shared finance account codes used by reports, budgets and event finance.
            </p>
          </div>
          <UButton
            v-if="canCreate"
            icon="i-lucide-plus"
            label="Add account code"
            @click="openCreate()"
          />
        </div>
      </template>

      <div class="mb-3 flex flex-col gap-2 md:flex-row md:items-end">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search code, name, category…"
          class="flex-1"
          aria-label="Search account codes"
        />
        <USelect
          v-model="typeFilter"
          :items="TYPE_FILTERS"
          value-key="value"
          label-key="label"
          class="w-full md:w-48"
        />
        <USelect
          v-model="activeFilter"
          :items="activeOptions"
          value-key="value"
          label-key="label"
          class="w-full md:w-40"
        />
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
      </div>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="filtered.length === 0"
        title="No account codes match"
        description="Try a different type, status or search term."
      />
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-sm">
          <thead
            class="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
          >
            <tr>
              <th class="px-2 py-2 font-medium">Code</th>
              <th class="px-2 py-2 font-medium">Name</th>
              <th class="px-2 py-2 font-medium">Type</th>
              <th class="px-2 py-2 font-medium">Category</th>
              <th class="px-2 py-2 font-medium">Status</th>
              <th v-if="canUpdate || canDelete" class="px-2 py-2 text-right font-medium">
                Actions
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in filtered" :key="row.id">
              <td class="px-2 py-2 font-mono text-xs font-semibold">{{ row.code }}</td>
              <td class="px-2 py-2">
                <p class="font-medium text-gray-900 dark:text-white">{{ row.name }}</p>
                <p v-if="row.description" class="text-xs text-gray-500">
                  {{ row.description }}
                </p>
              </td>
              <td class="px-2 py-2">
                <UBadge
                  :color="TYPE_COLORS[row.account_type] ?? 'neutral'"
                  variant="subtle"
                >
                  {{ TYPE_LABELS[row.account_type] ?? row.account_type }}
                </UBadge>
              </td>
              <td class="px-2 py-2 text-gray-600 dark:text-gray-300">
                {{ row.category || '—' }}
              </td>
              <td class="px-2 py-2">
                <UBadge :color="row.active ? 'success' : 'neutral'" variant="subtle">
                  {{ row.active ? 'Active' : 'Inactive' }}
                </UBadge>
              </td>
              <td v-if="canUpdate || canDelete" class="px-2 py-2">
                <div class="flex justify-end gap-1">
                  <UButton
                    v-if="canUpdate"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    aria-label="Edit account code"
                    @click="openEdit(row)"
                  />
                  <UButton
                    v-if="canUpdate"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :icon="row.active ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                    :aria-label="
                      row.active ? 'Deactivate account code' : 'Activate account code'
                    "
                    @click="toggleActive(row)"
                  />
                  <UButton
                    v-if="canDelete"
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    aria-label="Delete account code"
                    @click="remove(row)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
