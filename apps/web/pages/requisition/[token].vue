<script setup lang="ts">
/**
 * Public branch requisition page — unique link per branch, passcode gated.
 * Requester submits items and account details upfront; the Branch Pastor
 * approves/rejects; rejected requests are archived.
 */
definePageMeta({ layout: false })

const route = useRoute()
const token = String(route.params.token ?? '')
const api = useApi()

interface ItemRow {
  description: string
  quantity: number | string
  unit_cost: number | string
}
const passcode = ref('')
const verified = ref(false)
const branchName = ref('')
const checking = ref(false)
const submitting = ref(false)
const errorMessage = ref('')
const reference = ref('')
const form = reactive({
  requester_name: '',
  requester_phone: '',
  requester_email: '',
  department: '',
  purpose: '',
  account_name: '',
  account_number: '',
  bank_name: '',
  items: [{ description: '', quantity: '1', unit_cost: '' }] as ItemRow[],
})

function total(): number {
  return (
    Math.round(
      form.items.reduce(
        (sum: number, item: ItemRow) =>
          sum + (Number(item.quantity || 0) || 0) * (Number(item.unit_cost || 0) || 0),
        0,
      ) * 100,
    ) / 100
  )
}
function itemAmount(item: ItemRow): number {
  return (Number(item.quantity || 0) || 0) * (Number(item.unit_cost || 0) || 0)
}
function addItem(): void {
  form.items.push({ description: '', quantity: '1', unit_cost: '' })
}
function removeItem(index: number): void {
  if (form.items.length > 1) form.items.splice(index, 1)
}
function formatNaira(value: number): string {
  return `₦${value.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function verifyPasscode(): Promise<void> {
  checking.value = true
  errorMessage.value = ''
  try {
    const res = await api.post<{ data: { verified: boolean; branch_name: string } }>(
      `/api/public/requisition/${encodeURIComponent(token)}`,
      { passcode: passcode.value.trim(), submit: false },
    )
    branchName.value = res.data.branch_name
    verified.value = true
  } catch (cause) {
    errorMessage.value = (cause as Error).message || 'Could not verify the passcode'
  } finally {
    checking.value = false
  }
}

async function submitRequisition(): Promise<void> {
  submitting.value = true
  errorMessage.value = ''
  try {
    const res = await api.post<{
      data: { id: string; reference: string; total: number; status: string }
    }>(`/api/public/requisition/${encodeURIComponent(token)}`, {
      passcode: passcode.value.trim(),
      submit: true,
      requester_name: form.requester_name,
      requester_phone: form.requester_phone || undefined,
      requester_email: form.requester_email || undefined,
      department: form.department || undefined,
      purpose: form.purpose || undefined,
      account_name: form.account_name,
      account_number: form.account_number,
      bank_name: form.bank_name,
      items: form.items.map((item: ItemRow) => ({
        description: item.description,
        quantity: Number(item.quantity || 0),
        unit_cost: Number(item.unit_cost || 0),
      })),
    })
    reference.value = res.data.reference
  } catch (cause) {
    errorMessage.value = (cause as Error).message || 'Could not submit the requisition'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="min-h-screen bg-gray-50 px-4 py-8 dark:bg-gray-950">
    <div class="mx-auto max-w-3xl">
      <header class="mb-6">
        <p class="text-xs font-semibold uppercase tracking-wide text-primary-600">
          Apostolic Faith Church
        </p>
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">
          Branch Funds Requisition
        </h1>
        <p v-if="branchName" class="text-sm text-gray-600 dark:text-gray-300">
          {{ branchName }}
        </p>
      </header>

      <div
        v-if="reference"
        class="rounded-xl border border-green-300 bg-green-50 p-5 text-green-900"
      >
        <h2 class="text-lg font-semibold">Requisition submitted</h2>
        <p class="mt-2 text-sm">
          Your reference is <strong>{{ reference }}</strong
          >.
        </p>
        <p class="mt-1 text-sm">
          Status: awaiting Branch Pastor approval. You submitted your account details
          upfront; the Treasurer only sees approved requisitions.
        </p>
      </div>

      <div
        v-else-if="!verified"
        class="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
      >
        <h2 class="font-semibold">Enter branch passcode</h2>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-300">
          This requisition link is unique to your branch. Enter the passcode shared by
          your Branch Pastor, Treasurer or Area admin.
        </p>
        <form
          class="mt-4 flex flex-wrap items-end gap-2"
          @submit.prevent="verifyPasscode"
        >
          <label class="text-sm"
            >Passcode
            <input
              v-model="passcode"
              required
              class="ml-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm uppercase dark:border-gray-700 dark:bg-gray-950"
            />
          </label>
          <UButton type="submit" :loading="checking" label="Continue" />
        </form>
        <p
          v-if="errorMessage"
          class="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {{ errorMessage }}
        </p>
      </div>

      <div v-else class="space-y-5">
        <form
          class="space-y-5 rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
          @submit.prevent="submitRequisition"
        >
          <div>
            <h2 class="font-semibold">Requester</h2>
            <div class="mt-3 grid gap-3 sm:grid-cols-2">
              <label class="text-xs"
                >Full name
                <input
                  v-model="form.requester_name"
                  required
                  class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
                />
              </label>
              <label class="text-xs"
                >Phone
                <input
                  v-model="form.requester_phone"
                  class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
                />
              </label>
              <label class="text-xs"
                >Email
                <input
                  v-model="form.requester_email"
                  type="email"
                  class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
                />
              </label>
              <label class="text-xs"
                >Department
                <input
                  v-model="form.department"
                  class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
                />
              </label>
            </div>
            <label class="mt-3 block text-xs"
              >Purpose
              <textarea
                v-model="form.purpose"
                rows="2"
                class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
              />
            </label>
          </div>

          <div>
            <div class="flex items-center justify-between">
              <h2 class="font-semibold">Items</h2>
              <UButton
                type="button"
                size="xs"
                variant="soft"
                label="Add item"
                @click="addItem"
              />
            </div>
            <div class="mt-3 space-y-2">
              <div
                v-for="(item, index) in form.items"
                :key="index"
                class="grid gap-2 sm:grid-cols-12"
              >
                <input
                  v-model="item.description"
                  required
                  placeholder="Item description"
                  class="rounded-md border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-5 dark:border-gray-700 dark:bg-gray-950"
                />
                <input
                  v-model="item.quantity"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Qty"
                  class="rounded-md border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-2 dark:border-gray-700 dark:bg-gray-950"
                />
                <input
                  v-model="item.unit_cost"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Unit cost"
                  class="rounded-md border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-2 dark:border-gray-700 dark:bg-gray-950"
                />
                <span
                  class="flex items-center justify-end text-xs font-medium sm:col-span-2"
                  >{{ formatNaira(itemAmount(item)) }}</span
                >
                <button
                  type="button"
                  class="text-xs text-red-600 sm:col-span-1"
                  @click="removeItem(index)"
                >
                  Remove
                </button>
              </div>
            </div>
            <p class="mt-3 text-right text-sm font-semibold">
              Total requested: {{ formatNaira(total()) }}
            </p>
          </div>

          <div>
            <h2 class="font-semibold">Account details (submitted upfront)</h2>
            <div class="mt-3 grid gap-3 sm:grid-cols-3">
              <label class="text-xs"
                >Account name
                <input
                  v-model="form.account_name"
                  required
                  class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
                />
              </label>
              <label class="text-xs"
                >Account number
                <input
                  v-model="form.account_number"
                  required
                  class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
                />
              </label>
              <label class="text-xs"
                >Bank name
                <input
                  v-model="form.bank_name"
                  required
                  class="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-950"
                />
              </label>
            </div>
          </div>

          <p
            v-if="errorMessage"
            class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {{ errorMessage }}
          </p>
          <div class="flex justify-end">
            <UButton
              type="submit"
              :loading="submitting"
              label="Submit to Branch Pastor"
            />
          </div>
        </form>
      </div>
    </div>
  </main>
</template>
