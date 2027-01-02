<script setup lang="ts">
import { formatNaira } from '~/utils/finance-real'

interface LinkRow {
  branch: string
  branch_name: string
  token: string | null
  path: string | null
  updated_at: string | null
  can_manage: boolean
}
interface RequisitionItem {
  description: string
  quantity: number
  unit_cost: number
  amount: number
}
interface RequisitionRow {
  id: string
  branch: string
  branch_name: string | null
  requester_name: string
  requester_phone: string | null
  requester_email: string | null
  department: string | null
  purpose: string | null
  items: RequisitionItem[]
  total_amount: number
  paid_amount: number
  balance_due: number
  payment_history: Array<Record<string, unknown>>
  account_name: string
  account_number: string
  bank_name: string
  status: string
  approval_note: string | null
  rejected_reason: string | null
  included_in_weekly_budget: boolean
  created_at: string
  can_branch_approve: boolean
}
interface RequisitionsPayload {
  data: RequisitionRow[]
  meta: { can_update: boolean; pastor_branch_ids: string[]; is_super_admin: boolean }
}
interface LinksPayload {
  data: LinkRow[]
  meta: { can_manage: boolean }
}
interface ChartAccountRow {
  id: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  scope_level: string
  active: boolean
}

const api = useApi()
const origin = typeof window !== 'undefined' ? window.location.origin : ''
const message = ref('')
const errorMessage = ref('')
const passcodeResult = ref<{
  branch_name: string
  passcode: string
  link: string
  reset: boolean
} | null>(null)
const statusFilter = ref('all')
const noteInputs = reactive<Record<string, string>>({})
const payInputs = reactive<Record<string, string>>({})
const includeInputs = reactive<
  Record<string, { week_no: string; account: string; period_month: string }>
>({})

const { data: linksData, refresh: refreshLinks } = await useAsyncData(
  'finance-requisition-links',
  () => api.get<LinksPayload>('/api/finance/requisition-links'),
)
const { data: chartData } = await useAsyncData('finance-requisition-chart-accounts', () =>
  api.get<{ data: ChartAccountRow[] }>('/api/finance/chart', {
    query: { active: 'active' },
  }),
)
const accountOptions = computed(() =>
  ((chartData.value?.data as ChartAccountRow[] | undefined) ?? [])
    .filter(
      (account: ChartAccountRow) =>
        (account.scope_level === 'branch' || account.scope_level === 'both') &&
        ['capital', 'programme', 'recurrent'].includes(account.section),
    )
    .map((account: ChartAccountRow) => {
      const code = account.sage_code || account.qb_code || ''
      return {
        label: `${code ? `${code} · ` : ''}${account.name}`,
        value: account.id,
      }
    }),
)
const links = computed<LinkRow[]>(() => linksData.value?.data ?? [])
const canManageLinks = computed(() => Boolean(linksData.value?.meta?.can_manage))

const query = computed(() => ({ status: statusFilter.value }))
const {
  data: reqData,
  pending,
  error,
  refresh: refreshRequisitions,
} = await useAsyncData(
  'finance-requisitions',
  () => api.get<RequisitionsPayload>('/api/finance/requisitions', { query: query.value }),
  { watch: [query] },
)
const requisitions = computed<RequisitionRow[]>(() => reqData.value?.data ?? [])
const meta = computed(() => reqData.value?.meta ?? null)

function fullLink(path: string | null): string {
  if (!path) return ''
  return `${origin}${path}`
}
function weeksInMonth(monthValue: string): number {
  if (!/^\d{4}-\d{2}$/.test(monthValue)) return 5
  const [yearNo, monthNo] = monthValue.split('-').map(Number)
  const days = new Date(Date.UTC(yearNo!, monthNo!, 0)).getUTCDate()
  let count = 0
  for (let day = 1; day <= days; day += 1) {
    if (new Date(Date.UTC(yearNo!, monthNo! - 1, day)).getUTCDay() === 0) count += 1
  }
  return count || 4
}

async function manageLink(row: LinkRow, action: 'ensure' | 'reset'): Promise<void> {
  errorMessage.value = ''
  message.value = ''
  if (
    action === 'reset' &&
    !window.confirm(
      `Reset the requisition passcode for ${row.branch_name}? The old passcode will stop working.`,
    )
  )
    return
  try {
    const res = await api.post<{
      data: { branch_name: string; passcode: string | null; path: string; reset: boolean }
    }>('/api/finance/requisition-links', { branch: row.branch, action })
    if (res.data.passcode) {
      passcodeResult.value = {
        branch_name: res.data.branch_name,
        passcode: res.data.passcode,
        link: `${origin}${res.data.path}`,
        reset: res.data.reset,
      }
    } else {
      message.value = `Requisition link ready for ${row.branch_name}. Reset the passcode if it was lost.`
    }
    await refreshLinks()
  } catch (cause) {
    errorMessage.value =
      (cause as Error).message || 'Could not manage the requisition link'
  }
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    message.value = 'Copied to clipboard.'
  } catch {
    message.value = 'Copy failed — select and copy manually.'
  }
}

async function act(
  row: RequisitionRow,
  action:
    'approve' | 'reject' | 'include_in_budget' | 'archive' | 'mark_paid' | 'part_pay',
): Promise<void> {
  errorMessage.value = ''
  message.value = ''
  try {
    const include = includeInputs[row.id]
    await api.patch(`/api/finance/requisitions/${row.id}`, {
      action,
      note: noteInputs[row.id] || undefined,
      ...(action === 'part_pay' ? { amount: Number(payInputs[row.id] || 0) } : {}),
      ...(action === 'include_in_budget' && include
        ? {
            week_no: Number(include.week_no || 1),
            account: include.account || undefined,
            period_month: include.period_month || undefined,
          }
        : {}),
    })
    message.value = 'Requisition updated.'
    if (action === 'part_pay' || action === 'mark_paid') payInputs[row.id] = ''
    await refreshRequisitions()
  } catch (cause) {
    errorMessage.value = (cause as Error).message || 'Could not update the requisition'
  }
}

function ensureIncludeInputs(row: RequisitionRow): {
  week_no: string
  account: string
  period_month: string
} {
  if (!includeInputs[row.id]) {
    const now = new Date()
    includeInputs[row.id] = {
      week_no: '1',
      account: accountOptions.value[0]?.value ?? '',
      period_month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
    }
  }
  return includeInputs[row.id]!
}
function weekOptionsFor(row: RequisitionRow): Array<{ label: string; value: string }> {
  const state = ensureIncludeInputs(row)
  return Array.from({ length: weeksInMonth(state.period_month) }, (_, index) => ({
    label: `Week ${index + 1}`,
    value: String(index + 1),
  }))
}

const statusLabels: Record<string, string> = {
  pending_pastor: 'Awaiting Branch Pastor',
  approved: 'Approved — Awaiting Funding',
  included_in_budget: 'Included in Weekly Budget',
  part_paid: 'Part Paid — Balance Pending',
  rejected: 'Rejected — Archived',
  archived: 'Archived',
  paid: 'Paid',
}
const statusClasses: Record<string, string> = {
  pending_pastor: 'bg-amber-100 text-amber-900',
  approved: 'bg-blue-100 text-blue-900',
  included_in_budget: 'bg-purple-100 text-purple-900',
  part_paid: 'bg-orange-100 text-orange-900',
  rejected: 'bg-red-100 text-red-900',
  archived: 'bg-gray-200 text-gray-800',
  paid: 'bg-green-100 text-green-900',
}
</script>

<template>
  <section class="space-y-5">
    <p
      v-if="message"
      class="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-200"
    >
      {{ message }}
    </p>
    <p
      v-if="errorMessage"
      class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
    >
      {{ errorMessage }}
    </p>

    <div
      v-if="passcodeResult"
      class="rounded-xl border border-primary-300 bg-primary-50 p-3 text-sm text-primary-950 dark:bg-primary-950 dark:text-primary-100"
    >
      <p class="font-semibold">
        {{ passcodeResult.branch_name }} requisition link
        {{ passcodeResult.reset ? 'passcode reset' : 'ready' }}
      </p>
      <p class="mt-1">Share this link and passcode with branch requesters:</p>
      <p class="mt-2 break-all font-mono text-xs">{{ passcodeResult.link }}</p>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <span
          class="rounded bg-white px-2 py-1 font-mono text-base font-bold text-gray-900"
          >{{ passcodeResult.passcode }}</span
        >
        <UButton
          size="xs"
          variant="soft"
          label="Copy Link"
          @click="copyText(passcodeResult.link)"
        />
        <UButton
          size="xs"
          variant="soft"
          label="Copy Passcode"
          @click="copyText(passcodeResult!.passcode)"
        />
      </div>
      <p class="mt-2 text-xs">
        The passcode is shown once and stored hashed. The Branch Pastor, Treasurer or Area
        admin can reset it here.
      </p>
    </div>

    <div
      class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <h3 class="font-semibold">Branch Requisition Links</h3>
      <p class="text-xs text-gray-500">
        Each branch has one unique link with a resetable passcode. Requisitions are only
        approved by the Branch Pastor; account details are submitted upfront.
      </p>
      <div class="mt-3 overflow-x-auto">
        <table v-table-standard class="min-w-full text-sm">
          <thead class="text-left text-xs uppercase text-gray-500">
            <tr>
              <th class="px-2 py-1.5">Branch</th>
              <th class="px-2 py-1.5">Link</th>
              <th class="px-2 py-1.5">Updated</th>
              <th class="px-2 py-1.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in links" :key="row.branch">
              <td class="px-2 py-1.5 font-medium">{{ row.branch_name }}</td>
              <td class="px-2 py-1.5">
                <template v-if="row.path">
                  <span class="break-all font-mono text-xs">{{
                    fullLink(row.path)
                  }}</span>
                  <button
                    class="ml-2 text-xs text-primary-600 underline"
                    @click="copyText(fullLink(row.path))"
                  >
                    Copy
                  </button>
                </template>
                <span v-else class="text-xs text-gray-500">Not generated yet</span>
              </td>
              <td class="px-2 py-1.5 text-xs text-gray-500">
                {{ row.updated_at ? row.updated_at.slice(0, 16).replace('T', ' ') : '—' }}
              </td>
              <td class="px-2 py-1.5 text-right">
                <template v-if="row.can_manage || canManageLinks">
                  <UButton
                    v-if="!row.token"
                    size="xs"
                    label="Generate Passcode"
                    @click="manageLink(row, 'ensure')"
                  />
                  <UButton
                    v-else
                    size="xs"
                    variant="soft"
                    color="warning"
                    label="Reset Passcode"
                    @click="manageLink(row, 'reset')"
                  />
                </template>
                <span v-else class="text-xs text-gray-400">
                  Treasurer / Pastor / Area Admin Only
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div
      class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-semibold">Branch Requisitions</h3>
          <p class="text-xs text-gray-500">
            Requester submits items and account details upfront → Branch Pastor approves
            or rejects (final approval). Approved requisitions wait until funded;
            Treasurer can record part payment and leave the balance for later or include
            it in the weekly budget. Rejected requests are archived.
          </p>
        </div>
        <div class="flex items-center gap-2">
          <label class="text-xs text-gray-500">Status</label>
          <select
            v-model="statusFilter"
            class="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-xs dark:border-gray-700 dark:bg-gray-950"
          >
            <option value="all">All</option>
            <option value="pending_pastor">Awaiting Pastor</option>
            <option value="approved">Approved / Awaiting Funding</option>
            <option value="included_in_budget">In Weekly Budget</option>
            <option value="part_paid">Part Paid</option>
            <option value="rejected">Rejected / Archived</option>
            <option value="archived">Archived</option>
            <option value="paid">Paid</option>
          </select>
          <UButton
            size="xs"
            variant="soft"
            icon="i-lucide-refresh-cw"
            label="Refresh"
            :loading="pending"
            @click="refreshRequisitions()"
          />
        </div>
      </div>
      <UAlert
        v-if="error"
        class="mt-3"
        color="error"
        variant="subtle"
        title="Could not load requisitions"
        :description="error.message"
      />

      <div
        v-if="!pending && requisitions.length === 0"
        class="mt-4 rounded-lg border border-dashed border-gray-200 p-4 text-sm text-gray-500"
      >
        No requisitions match this view yet. Share a branch link to receive one.
      </div>
      <div class="mt-3 space-y-3">
        <article
          v-for="row in requisitions"
          :key="row.id"
          class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="font-semibold">
                {{ row.requester_name }} — {{ row.branch_name }} —
                {{ formatNaira(row.total_amount) }}
              </p>
              <p class="text-xs text-gray-500">
                {{ row.department || 'No Department' }} ·
                {{ row.requester_phone || 'No Phone' }} ·
                {{ row.requester_email || 'No Email' }} ·
                {{ row.created_at.slice(0, 10) }}
              </p>
              <p v-if="row.purpose" class="mt-1 text-xs">{{ row.purpose }}</p>
              <ul class="mt-1 list-disc pl-5 text-xs text-gray-600 dark:text-gray-300">
                <li v-for="(item, index) in row.items" :key="index">
                  {{ item.description }} × {{ item.quantity }} @
                  {{ formatNaira(item.unit_cost) }} = {{ formatNaira(item.amount) }}
                </li>
              </ul>
              <p class="mt-1 text-xs text-gray-500">
                Account: {{ row.account_name }} · {{ row.account_number }} ·
                {{ row.bank_name }}
              </p>
              <p class="mt-1 text-xs font-medium text-gray-700 dark:text-gray-200">
                Paid to Date: {{ formatNaira(row.paid_amount) }} · Balance Due:
                {{ formatNaira(row.balance_due) }}
              </p>
              <p v-if="row.rejected_reason" class="mt-1 text-xs text-red-600">
                Reason: {{ row.rejected_reason }}
              </p>
              <p v-if="row.approval_note" class="mt-1 text-xs text-gray-500">
                Note: {{ row.approval_note }}
              </p>
            </div>
            <span
              class="rounded-full px-2 py-1 text-[11px] font-medium"
              :class="statusClasses[row.status] || 'bg-gray-100 text-gray-700'"
            >
              {{ statusLabels[row.status] || row.status }}
            </span>
          </div>

          <div class="mt-3 flex flex-wrap items-end gap-2">
            <template
              v-if="
                row.status === 'pending_pastor' &&
                (row.can_branch_approve || meta?.is_super_admin)
              "
            >
              <input
                v-model="noteInputs[row.id]"
                placeholder="Approval or rejection note"
                class="min-w-48 rounded border border-gray-200 bg-transparent px-2 py-1 text-xs dark:border-gray-700"
              />
              <UButton
                size="xs"
                color="success"
                label="Pastor Approve"
                @click="act(row, 'approve')"
              />
              <UButton
                size="xs"
                color="error"
                variant="soft"
                label="Reject & Archive"
                @click="act(row, 'reject')"
              />
            </template>

            <template
              v-if="
                meta?.can_update &&
                ['approved', 'part_paid', 'included_in_budget'].includes(row.status) &&
                row.balance_due > 0
              "
            >
              <input
                v-model="payInputs[row.id]"
                type="number"
                min="0"
                step="0.01"
                :placeholder="`Amount paid (balance ${row.balance_due})`"
                class="w-48 rounded border border-gray-200 bg-transparent px-2 py-1 text-xs dark:border-gray-700"
              />
              <input
                v-model="noteInputs[row.id]"
                placeholder="Payment or approval note"
                class="min-w-40 rounded border border-gray-200 bg-transparent px-2 py-1 text-xs dark:border-gray-700"
              />
              <UButton
                size="xs"
                color="primary"
                variant="soft"
                label="Record Part Payment"
                @click="act(row, 'part_pay')"
              />
              <UButton
                size="xs"
                color="success"
                label="Mark Fully Paid"
                @click="act(row, 'mark_paid')"
              />
            </template>

            <template
              v-if="
                meta?.can_update &&
                ['approved', 'part_paid'].includes(row.status) &&
                row.balance_due > 0
              "
            >
              <label class="text-xs">
                Week
                <select
                  v-model="ensureIncludeInputs(row).week_no"
                  class="ml-1 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs dark:border-gray-700"
                >
                  <option
                    v-for="week in weekOptionsFor(row)"
                    :key="week.value"
                    :value="week.value"
                  >
                    {{ week.label }}
                  </option>
                </select>
              </label>
              <label class="text-xs">
                Month
                <input
                  v-model="ensureIncludeInputs(row).period_month"
                  type="month"
                  class="ml-1 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs dark:border-gray-700"
                />
              </label>
              <label class="text-xs">
                Chart Account Head
                <select
                  v-model="ensureIncludeInputs(row).account"
                  class="ml-1 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs dark:border-gray-700"
                >
                  <option value="" disabled>Choose chart account code</option>
                  <option
                    v-for="account in accountOptions"
                    :key="account.value"
                    :value="account.value"
                  >
                    {{ account.label }}
                  </option>
                </select>
              </label>
              <UButton
                size="xs"
                color="primary"
                label="Include Balance in Weekly Budget"
                @click="act(row, 'include_in_budget')"
              />
            </template>

            <template
              v-if="
                meta?.can_update &&
                ['approved', 'part_paid', 'included_in_budget', 'paid'].includes(
                  row.status,
                )
              "
            >
              <UButton
                size="xs"
                variant="soft"
                label="Archive"
                @click="act(row, 'archive')"
              />
            </template>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>
