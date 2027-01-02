<script setup lang="ts">
import { formatNaira } from '~/utils/finance-real'

interface HeadDef {
  head: string
  account: string | null
  account_name: string
  opening: number
  approved: number
  remaining: number
}
interface BudgetRequest {
  id: string
  branch: string
  period_month: string
  week_no: number
  sunday_date: string | null
  head: string
  details: string | null
  requested_amount: number
  approved_amount: number
  payee: string | null
  over_budget: boolean
  status: 'pending_pastor' | 'pending_zonal' | 'approved' | 'rejected'
  prepared_by_name: string | null
  branch_pastor_name: string | null
  witness_name: string | null
  zonal_approver_role: string | null
  zonal_approved_name: string | null
  reject_reason: string | null
}
interface WeeklyBudgetPayload {
  data: {
    branch: string
    branch_name: string | null
    zone_name: string | null
    period_month: string
    week_count?: number
    allocations: Record<string, number>
    heads: Array<{ head: string; account: string | null; account_name: string }>
    head_balances: HeadDef[]
    requests: BudgetRequest[]
    weeks: Array<{
      week_no: number
      sunday_date: string
      requested: number
      approved: number
      count: number
    }>
    totals: { opening: number; requested: number; approved: number; remaining: number }
    can: {
      prepare: boolean
      branch_approve: boolean
      zonal_approve: boolean
      witness: boolean
      manage_budget: boolean
    }
  }
}

const api = useApi()
const { branchOptions } = useBranchOptions({ finance: true })
const now = new Date()
const branch = ref('')
const month = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
const selectedWeek = ref(1)
const showAllocations = ref(false)
const allocations = reactive<Record<string, string>>({})
const message = ref('')
const formError = ref('')
const saving = ref(false)
const savingBudget = ref(false)

watch(
  branchOptions,
  (options: Array<{ label: string; value: string }>) => {
    if (
      options.length > 0 &&
      !options.some((option: { value: string }) => option.value === branch.value)
    ) {
      branch.value = options[0]?.value ?? ''
    }
  },
  { immediate: true },
)

const query = computed(() => ({ branch: branch.value, month: month.value }))
const { data, pending, error, refresh } = await useAsyncData(
  'finance-weekly-budget',
  () =>
    branch.value
      ? api.get<WeeklyBudgetPayload>('/api/finance/weekly-budgets', {
          query: query.value,
        })
      : Promise.resolve(null),
  { watch: [query] },
)
const payload = computed(() => data.value?.data ?? null)
watch(
  () => payload.value?.week_count,
  (count: number | undefined) => {
    if (count && selectedWeek.value > count) selectedWeek.value = count
  },
)
const heads = computed(() => payload.value?.head_balances ?? [])
const requests = computed(() => payload.value?.requests ?? [])
const weekRequests = computed(() =>
  requests.value.filter(
    (row: BudgetRequest) => Number(row.week_no) === selectedWeek.value,
  ),
)
watch(payload, (value: WeeklyBudgetPayload['data'] | null) => {
  if (!value) return
  for (const head of value.heads) {
    if (allocations[head.head] === undefined) {
      allocations[head.head] = String(value.allocations[head.head] ?? '')
    }
  }
})
watch([branch, month], () => {
  for (const key of Object.keys(allocations)) {
    Reflect.deleteProperty(allocations, key)
  }
})

const requestForm = reactive({
  head: '',
  details: '',
  requested_amount: '',
  payee: '',
  witness_name: '',
})
const rejectForm = reactive<Record<string, string>>({})
const approveAmounts = reactive<Record<string, string>>({})

async function saveAllocations(): Promise<void> {
  if (!branch.value) return
  savingBudget.value = true
  formError.value = ''
  message.value = ''
  try {
    const values: Record<string, number> = {}
    for (const head of heads.value) {
      const raw = allocations[head.head]
      if (raw !== undefined && String(raw).trim() !== '') {
        values[head.head] = Number(raw)
      }
    }
    await api.post('/api/finance/weekly-budgets', {
      branch: branch.value,
      period_month: month.value,
      allocations: values,
    })
    message.value = 'Monthly opening budget saved. It carries forward week to week.'
    await refresh()
  } catch (cause) {
    formError.value = (cause as Error).message || 'Could not save the opening budget'
  } finally {
    savingBudget.value = false
  }
}

async function createRequest(): Promise<void> {
  if (!branch.value) return
  saving.value = true
  formError.value = ''
  message.value = ''
  try {
    const res = await api.post<{ data: BudgetRequest; meta: { over_budget: boolean } }>(
      '/api/finance/weekly-budgets/requests',
      {
        branch: branch.value,
        period_month: month.value,
        week_no: selectedWeek.value,
        head: requestForm.head,
        details: requestForm.details || undefined,
        requested_amount: Number(requestForm.requested_amount),
        payee: requestForm.payee || undefined,
        witness_name: requestForm.witness_name || undefined,
      },
    )
    message.value = res.meta?.over_budget
      ? 'Request submitted. It exceeds the available budget and will need Zonal Pastor or Zone Treasurer approval after the Branch Pastor.'
      : 'Request submitted for Branch Pastor approval.'
    requestForm.head = ''
    requestForm.details = ''
    requestForm.requested_amount = ''
    requestForm.payee = ''
    requestForm.witness_name = ''
    await refresh()
  } catch (cause) {
    formError.value = (cause as Error).message || 'Could not create the weekly request'
  } finally {
    saving.value = false
  }
}

async function act(
  request: BudgetRequest,
  action:
    'branch_approve' | 'branch_reject' | 'zonal_approve' | 'zonal_reject' | 'witness',
): Promise<void> {
  formError.value = ''
  message.value = ''
  try {
    await api.patch(`/api/finance/weekly-budgets/requests/${request.id}`, {
      action,
      ...(action === 'branch_approve' && approveAmounts[request.id]
        ? { approved_amount: Number(approveAmounts[request.id]) }
        : {}),
      ...(action.includes('reject')
        ? { reject_reason: rejectForm[request.id] || undefined }
        : {}),
      ...(action === 'witness' && requestForm.witness_name
        ? { witness_name: requestForm.witness_name }
        : {}),
    })
    message.value = 'Request updated.'
    await refresh()
  } catch (cause) {
    formError.value = (cause as Error).message || 'Could not update the request'
  }
}

const statusLabels: Record<string, string> = {
  pending_pastor: 'Awaiting Branch Pastor',
  pending_zonal: 'Awaiting Zonal approval (over budget)',
  approved: 'Approved',
  rejected: 'Rejected',
}
const statusClasses: Record<string, string> = {
  pending_pastor: 'bg-amber-100 text-amber-900',
  pending_zonal: 'bg-orange-100 text-orange-900',
  approved: 'bg-green-100 text-green-900',
  rejected: 'bg-red-100 text-red-900',
}
</script>

<template>
  <section class="space-y-4">
    <div
      class="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <div>
        <label class="mb-1 block text-xs font-medium text-gray-500">Branch</label>
        <select
          v-model="branch"
          class="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
        >
          <option
            v-for="option in branchOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
      </div>
      <div>
        <label class="mb-1 block text-xs font-medium text-gray-500">Month</label>
        <input
          v-model="month"
          type="month"
          class="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
        />
      </div>
      <UButton
        size="sm"
        variant="soft"
        icon="i-lucide-refresh-cw"
        label="Refresh"
        :loading="pending"
        @click="refresh()"
      />
      <div v-if="payload?.zone_name" class="text-xs text-gray-500">
        Zone: {{ payload.zone_name }}
      </div>
      <div v-if="payload" class="ml-auto flex flex-wrap gap-2 text-xs">
        <span class="rounded-full bg-gray-100 px-2 py-1 text-gray-700"
          >Opening {{ formatNaira(payload.totals.opening) }}</span
        >
        <span class="rounded-full bg-green-100 px-2 py-1 text-green-800"
          >Approved {{ formatNaira(payload.totals.approved) }}</span
        >
        <span class="rounded-full bg-blue-100 px-2 py-1 text-blue-800"
          >Remaining {{ formatNaira(payload.totals.remaining) }}</span
        >
      </div>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load weekly budgets"
      :description="error.message"
    />
    <p
      v-if="message"
      class="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-200"
    >
      {{ message }}
    </p>
    <p
      v-if="formError"
      class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
    >
      {{ formError }}
    </p>

    <div
      v-if="payload"
      class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-semibold">
            Monthly opening budget — {{ payload.branch_name }} — {{ month }}
          </h3>
          <p class="text-xs text-gray-500">
            Monthly per branch, carried week to week across S1–S5 with no weekly reset. 46
            budget heads map to the existing chart of accounts; existing budgets are
            unchanged.
          </p>
        </div>
        <div class="flex gap-2">
          <UButton
            size="xs"
            variant="ghost"
            :label="showAllocations ? 'Hide heads' : 'Edit opening budget'"
            @click="showAllocations = !showAllocations"
          />
          <UButton
            v-if="payload.can.manage_budget"
            size="xs"
            :loading="savingBudget"
            label="Save opening budget"
            @click="saveAllocations"
          />
        </div>
      </div>
      <div v-if="showAllocations" class="mt-3 max-h-80 overflow-y-auto">
        <table v-table-standard class="min-w-full text-sm">
          <thead
            class="sticky top-0 bg-white text-left text-xs uppercase text-gray-500 dark:bg-gray-900"
          >
            <tr>
              <th class="px-2 py-1.5">Budget head</th>
              <th class="px-2 py-1.5">Mapped account</th>
              <th class="px-2 py-1.5 text-right">Monthly opening (₦)</th>
              <th class="px-2 py-1.5 text-right">Approved</th>
              <th class="px-2 py-1.5 text-right">Remaining</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="head in heads" :key="head.head">
              <td class="px-2 py-1">{{ head.head }}</td>
              <td class="px-2 py-1 text-xs text-gray-500">{{ head.account_name }}</td>
              <td class="px-2 py-1 text-right">
                <input
                  v-model="allocations[head.head]"
                  type="number"
                  min="0"
                  step="0.01"
                  :disabled="!payload.can.manage_budget"
                  class="w-32 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-right text-xs dark:border-gray-700"
                />
              </td>
              <td class="px-2 py-1 text-right text-xs">
                {{ formatNaira(head.approved) }}
              </td>
              <td
                class="px-2 py-1 text-right text-xs"
                :class="head.remaining < 0 ? 'text-red-600' : ''"
              >
                {{ formatNaira(head.remaining) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="head in heads.filter(
            (row: HeadDef) => row.opening > 0 || row.approved > 0,
          )"
          :key="head.head"
          class="rounded-lg border border-gray-100 px-3 py-2 text-xs dark:border-gray-800"
        >
          <p class="font-medium">{{ head.head }}</p>
          <p class="text-gray-500">
            Opening {{ formatNaira(head.opening) }} · Approved
            {{ formatNaira(head.approved) }} · Remaining {{ formatNaira(head.remaining) }}
          </p>
        </div>
        <p
          v-if="!heads.some((row: HeadDef) => row.opening > 0 || row.approved > 0)"
          class="text-sm text-gray-500"
        >
          No opening allocations entered yet for this month. Use “Edit opening budget” to
          set them.
        </p>
      </div>
    </div>

    <div
      v-if="payload"
      class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <button
          v-for="week in payload.weeks"
          :key="week.week_no"
          class="rounded-lg border px-3 py-1.5 text-xs font-medium"
          :class="
            selectedWeek === week.week_no
              ? 'border-primary-500 bg-primary-50 text-primary-900 dark:bg-primary-950'
              : 'border-gray-200 dark:border-gray-800'
          "
          @click="selectedWeek = week.week_no"
        >
          S{{ week.week_no }} · {{ week.sunday_date }}
          <span class="ml-1 text-gray-500">({{ week.count }})</span>
        </button>
      </div>

      <form
        v-if="payload.can.prepare"
        class="mb-4 grid gap-2 rounded-lg border border-gray-100 p-3 sm:grid-cols-2 lg:grid-cols-6 dark:border-gray-800"
        @submit.prevent="createRequest"
      >
        <label class="text-xs lg:col-span-2"
          >Expense head
          <select
            v-model="requestForm.head"
            required
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          >
            <option value="" disabled>Select one of the 46 heads</option>
            <option v-for="head in heads" :key="head.head" :value="head.head">
              {{ head.head }} (bal. {{ formatNaira(head.remaining) }})
            </option>
          </select>
        </label>
        <label class="text-xs lg:col-span-2"
          >Expense details
          <input
            v-model="requestForm.details"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs"
          >Requested (₦)
          <input
            v-model="requestForm.requested_amount"
            required
            type="number"
            min="0"
            step="0.01"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs"
          >Payee name
          <input
            v-model="requestForm.payee"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs lg:col-span-2"
          >Witness name (optional)
          <input
            v-model="requestForm.witness_name"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <div class="flex items-end">
          <UButton
            type="submit"
            size="sm"
            :loading="saving"
            label="Submit weekly request"
          />
        </div>
      </form>

      <div
        v-if="weekRequests.length === 0"
        class="rounded-lg border border-dashed border-gray-200 p-4 text-sm text-gray-500"
      >
        No weekly requests for S{{ selectedWeek }} yet.
      </div>
      <div class="space-y-3">
        <article
          v-for="request in weekRequests"
          :key="request.id"
          class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="font-semibold">
                {{ request.head }} — {{ formatNaira(request.requested_amount) }}
              </p>
              <p class="text-xs text-gray-500">
                {{ request.details || 'No details' }} · Payee:
                {{ request.payee || '—' }} · Prepared by
                {{ request.prepared_by_name || 'Treasury' }}
              </p>
              <p v-if="request.witness_name" class="text-xs text-gray-500">
                Witness: {{ request.witness_name }}
              </p>
              <p v-if="request.approved_amount > 0" class="text-xs text-green-700">
                Approved amount: {{ formatNaira(request.approved_amount) }}
              </p>
              <p v-if="request.reject_reason" class="text-xs text-red-600">
                Reason: {{ request.reject_reason }}
              </p>
            </div>
            <span
              class="rounded-full px-2 py-1 text-[11px] font-medium"
              :class="statusClasses[request.status]"
              >{{ statusLabels[request.status] }}</span
            >
          </div>
          <p
            v-if="request.over_budget && request.status !== 'approved'"
            class="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900"
          >
            Over budget: requires Zonal Pastor or Zone Treasurer approval after Branch
            Pastor approval.
          </p>
          <div class="mt-3 flex flex-wrap items-end gap-2">
            <template
              v-if="request.status === 'pending_pastor' && payload.can.branch_approve"
            >
              <label class="text-xs"
                >Approved amount
                <input
                  v-model="approveAmounts[request.id]"
                  type="number"
                  min="0"
                  step="0.01"
                  :placeholder="String(request.requested_amount)"
                  class="ml-1 w-28 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs dark:border-gray-700"
                />
              </label>
              <UButton
                size="xs"
                color="success"
                label="Branch Pastor approve"
                @click="act(request, 'branch_approve')"
              />
              <input
                v-model="rejectForm[request.id]"
                placeholder="Reject reason"
                class="rounded border border-gray-200 bg-transparent px-2 py-1 text-xs dark:border-gray-700"
              />
              <UButton
                size="xs"
                color="error"
                variant="soft"
                label="Reject"
                @click="act(request, 'branch_reject')"
              />
            </template>
            <template
              v-if="request.status === 'pending_zonal' && payload.can.zonal_approve"
            >
              <UButton
                size="xs"
                color="success"
                label="Zonal approve"
                @click="act(request, 'zonal_approve')"
              />
              <input
                v-model="rejectForm[request.id]"
                placeholder="Reject reason"
                class="rounded border border-gray-200 bg-transparent px-2 py-1 text-xs dark:border-gray-700"
              />
              <UButton
                size="xs"
                color="error"
                variant="soft"
                label="Zonal reject"
                @click="act(request, 'zonal_reject')"
              />
            </template>
            <UButton
              v-if="
                request.status === 'approved' &&
                (payload.can.witness || payload.can.prepare)
              "
              size="xs"
              variant="soft"
              label="Record witness"
              @click="act(request, 'witness')"
            />
          </div>
        </article>
      </div>
    </div>
  </section>
</template>
