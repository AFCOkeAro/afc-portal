<script setup lang="ts">
import { workerRoleLabelsWithoutYear } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import WorkersHubTabs from '~/components/WorkersHubTabs.vue'
/**
 * Worker claims review queue (board directive 2026-12-05).
 *
 * Manual approval by role-holders: the list is branch-scoped (area sees
 * all), each claim carries its live person candidates, and approval links
 * the record, stores the headshot as the portrait when empty, and mints a
 * member login + set-password link when the worker has an email.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()

interface ClaimRow {
  id: string
  person: string | null
  surname: string
  date_of_birth: string
  phone: string | null
  email: string | null
  branch: string | null
  branch_name: string | null
  person_name: string | null
  headshot_file: string | null
  source: string | null
  sheet_wid: string | null
  status: string
  review_note: string | null
  created_at: string
}

interface SheetMatch {
  wid: string
  display_name: string
  branch: string
  birthdate: string
  sex: string
  marital: string
  phone: string
  email: string
  occupation: string
  next_of_kin: string
  nok_phone: string
  address: string
  roles: string[]
  ordained: string
  credentials: string
  credentials_standing: { issued: number; expires: number; standing: string } | null
  retired: string
  status: string
}

interface Candidate {
  id: string
  first_name: string | null
  last_name: string | null
  date_of_birth: string | null
  photo_file: string | null
  branch: string | null
  display_name: string
}

const status = ref('pending')
const rows = ref<ClaimRow[]>([])
const loading = ref(false)
const error = ref('')
const selected = ref<
  (ClaimRow & { candidates: Candidate[]; sheetMatch: SheetMatch | null }) | null
>(null)
const detailLoading = ref(false)
const personChoice = ref('')
const rejectReason = ref('')
const actionError = ref('')
const actionBusy = ref(false)
const actionDone = ref('')
const personQuery = ref('')
const personResults = ref<Array<{ id: string; label: string }>>([])
const personSearching = ref(false)

function errText(cause: unknown, fallback: string): string {
  const message = (cause as { message?: string } | null)?.message
  if (typeof message === 'string' && message.trim() !== '') return message
  const dataMessage = (cause as { data?: { message?: string } } | null)?.data?.message
  return typeof dataMessage === 'string' && dataMessage.trim() !== ''
    ? dataMessage
    : fallback
}

async function searchClaimPerson(): Promise<void> {
  const term = personQuery.value.trim()
  if (term.length < 2) {
    personResults.value = []
    return
  }
  personSearching.value = true
  try {
    const response = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/people',
      { query: { search: term, limit: 8, status: 'active' } },
    )
    personResults.value = (response.data ?? []).map((row) => ({
      id: String(row.id),
      label: String(
        row.preferred_name ||
          [row.first_name, row.last_name].filter(Boolean).join(' ') ||
          'Unnamed person',
      ),
    }))
  } catch {
    personResults.value = []
  } finally {
    personSearching.value = false
  }
}

function chooseClaimPerson(row: { id: string }): void {
  personChoice.value = row.id
  personResults.value = []
  personQuery.value = ''
}

const statusOptions = [
  { label: 'Pending', value: 'pending' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'All', value: 'all' },
]

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<{ data: ClaimRow[] }>('/api/workers/claims', {
      query: { status: status.value },
    })
    rows.value = response.data
  } catch (cause) {
    error.value = errText(cause, 'Could not load the claims.')
  } finally {
    loading.value = false
  }
}

async function open(row: ClaimRow): Promise<void> {
  detailLoading.value = true
  actionError.value = ''
  actionDone.value = ''
  rejectReason.value = ''
  personChoice.value = ''
  try {
    const response = await api.get<{
      data: ClaimRow
      candidates: Candidate[]
      sheetMatch: SheetMatch | null
    }>(`/api/workers/claims/${row.id}`)
    selected.value = {
      ...response.data,
      candidates: response.candidates,
      sheetMatch: response.sheetMatch,
    }
    if (response.data.person) personChoice.value = response.data.person
    else if (response.candidates.length === 1)
      personChoice.value = response.candidates[0]!.id
  } catch (cause) {
    actionError.value = errText(cause, 'Could not open the claim.')
    selected.value = null
  } finally {
    detailLoading.value = false
  }
}

async function approve(): Promise<void> {
  if (!selected.value) return
  actionError.value = ''
  actionDone.value = ''
  actionBusy.value = true
  try {
    const response = await api.post<{
      data: {
        status: string
        user_created: boolean
        account_exists: boolean
        login_email_sent: boolean | null
      }
    }>(`/api/workers/claims/${selected.value.id}/approve`, {
      person_id: personChoice.value || undefined,
    })
    actionDone.value = response.data.user_created
      ? response.data.login_email_sent
        ? 'Approved. Member login created and the sign-in link sent — the worker completes details at /member/profile.'
        : 'Approved. Login created but the sign-in email failed — resend it from the member reset page.'
      : response.data.account_exists
        ? 'Approved. The worker already had a login — no new account created.'
        : 'Approved. No email on file, so no login was created — record confirmed.'
    selected.value = null
    await load()
  } catch (cause) {
    actionError.value = errText(cause, 'Could not approve the claim.')
  } finally {
    actionBusy.value = false
  }
}

async function reject(): Promise<void> {
  if (!selected.value || !rejectReason.value.trim()) {
    actionError.value = 'Give a reason for the rejection.'
    return
  }
  actionError.value = ''
  actionDone.value = ''
  actionBusy.value = true
  try {
    await api.post(`/api/workers/claims/${selected.value.id}/reject`, {
      reason: rejectReason.value.trim(),
    })
    actionDone.value = 'Rejected with the reason recorded.'
    selected.value = null
    await load()
  } catch (cause) {
    actionError.value = errText(cause, 'Could not reject the claim.')
  } finally {
    actionBusy.value = false
  }
}

onMounted(load)
watch(status, () => {
  selected.value = null
  void load()
})
</script>

<template>
  <div class="p-4 sm:p-6">
    <PageHeader
      title="Worker claims"
      subtitle="Surname + DOB claims awaiting manual confirmation"
    />
    <SectionHubTabs group="office" active="/workers" />
    <WorkersHubTabs active="claims" />
    <UAlert v-if="error" color="error" variant="subtle" :title="error" class="mb-4" />
    <UAlert
      v-if="actionDone"
      color="success"
      variant="subtle"
      :title="actionDone"
      class="mb-4"
    />

    <UCard class="mb-4">
      <div class="flex flex-wrap items-end gap-3">
        <div>
          <label class="mb-1 block text-sm font-medium" for="wc-status">Status</label>
          <USelect id="wc-status" v-model="status" :items="statusOptions" />
        </div>
        <UButton label="Reload" :loading="loading" @click="load" />
      </div>
    </UCard>

    <UCard>
      <div
        v-if="loading"
        role="status"
        aria-live="polite"
        class="py-8 text-center text-sm text-gray-500"
      >
        Loading…
      </div>
      <div v-else-if="rows.length === 0" class="py-8 text-center text-sm text-gray-500">
        No claims here.
      </div>
      <ul v-else class="divide-y">
        <li v-for="row in rows" :key="row.id">
          <button
            class="flex w-full items-center justify-between gap-3 py-3 text-left"
            @click="open(row)"
          >
            <span>
              <span class="font-medium">{{ row.surname }}</span>
              <span class="text-sm text-gray-500"> · {{ row.date_of_birth }}</span>
              <span v-if="row.person_name" class="text-sm text-gray-500">
                → {{ row.person_name }}</span
              >
              <span v-if="row.branch_name" class="block text-sm text-gray-500">{{
                row.branch_name
              }}</span>
              <span
                v-if="row.source === 'sheet'"
                class="mt-0.5 inline-block rounded bg-blue-50 px-1.5 py-px text-xs text-blue-700"
                >register</span
              >
            </span>
            <UBadge
              :color="
                row.status === 'pending'
                  ? 'warning'
                  : row.status === 'approved'
                    ? 'success'
                    : 'error'
              "
              variant="subtle"
            >
              {{ row.status }}
            </UBadge>
          </button>
        </li>
      </ul>
    </UCard>

    <UCard v-if="selected" class="mt-4">
      <div
        v-if="detailLoading"
        role="status"
        aria-live="polite"
        class="py-6 text-center text-sm text-gray-500"
      >
        Loading…
      </div>
      <div v-else>
        <h2 class="text-lg font-semibold">
          Claim: {{ selected.surname }} · {{ selected.date_of_birth }}
        </h2>
        <p class="mt-1 text-sm text-gray-600">
          Phone: {{ selected.phone ?? '—' }} · Email: {{ selected.email ?? '—' }}
        </p>
        <p v-if="!selected.email" class="mt-1 text-sm text-amber-700">
          No email on file — approval will confirm the record without creating a login.
        </p>

        <div
          v-if="selected.source === 'sheet'"
          class="mt-1 inline-block rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700"
        >
          Church register match
        </div>

        <div v-if="selected.sheetMatch" class="mt-3 rounded border p-3 text-sm">
          <p class="font-medium">
            Register record: {{ selected.sheetMatch.display_name }}
          </p>
          <p class="text-xs text-gray-500">
            Sheet WID {{ selected.sheetMatch.wid }} (HQ worker id)
          </p>
          <p class="text-gray-600">
            {{ selected.sheetMatch.branch }} · Born {{ selected.sheetMatch.birthdate }} ·
            {{ selected.sheetMatch.sex }} · {{ selected.sheetMatch.marital }}
          </p>
          <p v-if="selected.sheetMatch.roles.length > 0" class="text-gray-600">
            Service: {{ selected.sheetMatch.roles.join(', ') }} (a worker can hold
            several)
            <UBadge
              v-if="workerRoleLabelsWithoutYear(selected.sheetMatch.roles).length > 0"
              color="warning"
              variant="subtle"
              size="xs"
              class="ml-1"
            >
              Year missing:
              {{ workerRoleLabelsWithoutYear(selected.sheetMatch.roles).join(', ') }}
            </UBadge>
          </p>
          <p
            v-if="selected.sheetMatch.credentials_standing"
            class="font-medium"
            :class="{
              'text-red-600':
                selected.sheetMatch.credentials_standing.standing === 'expired',
              'text-amber-600':
                selected.sheetMatch.credentials_standing.standing === 'expiring',
              'text-green-700':
                selected.sheetMatch.credentials_standing.standing === 'valid',
            }"
          >
            Credentials {{ selected.sheetMatch.credentials_standing.issued }} ·
            {{
              selected.sheetMatch.credentials_standing.standing === 'expired'
                ? 'expired'
                : selected.sheetMatch.credentials_standing.standing === 'expiring'
                  ? 'expires this year'
                  : 'valid'
            }}
            till {{ selected.sheetMatch.credentials_standing.expires }} (5-year rule)
          </p>
          <p class="text-gray-600">
            {{ selected.sheetMatch.occupation }} · {{ selected.sheetMatch.phone }} ·
            {{ selected.sheetMatch.email }}
          </p>
          <p v-if="selected.sheetMatch.address" class="text-gray-600">
            {{ selected.sheetMatch.address }}
          </p>
          <p class="mt-1 text-xs text-gray-500">
            Approving imports this record into People, then links it like any other match.
          </p>
        </div>

        <div class="mt-3">
          <p class="text-sm font-medium">Matching worker records (surname + DOB)</p>
          <p v-if="selected.candidates.length === 0" class="text-sm text-gray-500">
            No exact match — search for the worker record below or confirm identity in
            person before approving.
          </p>
          <label
            v-for="candidate in selected.candidates"
            :key="candidate.id"
            class="mt-1 flex items-center gap-2 text-sm"
          >
            <input v-model="personChoice" type="radio" :value="candidate.id" />
            {{ candidate.display_name }} · {{ candidate.date_of_birth }}
          </label>
          <div class="mt-2 flex gap-2">
            <UInput
              v-model="personQuery"
              placeholder="Search worker record by name…"
              class="flex-1"
              aria-label="Search worker record for this claim"
              @keyup.enter="searchClaimPerson"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              label="Search"
              :loading="personSearching"
              @click="searchClaimPerson"
            />
          </div>
          <div v-if="personResults.length > 0" class="mt-2 space-y-1">
            <button
              v-for="person in personResults"
              :key="person.id"
              type="button"
              class="block w-full rounded border px-2 py-1 text-left text-sm hover:bg-gray-50"
              @click="chooseClaimPerson(person)"
            >
              {{ person.label }}
            </button>
          </div>
          <p v-if="personChoice" class="mt-1 text-xs text-gray-500">
            Linked person selected — approval will use this record.
          </p>
        </div>

        <UAlert
          v-if="actionError"
          color="error"
          variant="subtle"
          :title="actionError"
          class="mt-3"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <UButton
            label="Approve"
            color="success"
            :loading="actionBusy"
            :disabled="selected.status !== 'pending'"
            @click="approve"
          />
        </div>
        <div v-if="selected.status === 'pending'" class="mt-3">
          <label class="mb-1 block text-sm font-medium" for="wc-reason"
            >Rejection reason</label
          >
          <UInput
            id="wc-reason"
            v-model="rejectReason"
            placeholder="Why is this claim rejected?"
          />
          <UButton
            label="Reject"
            color="error"
            variant="soft"
            class="mt-2"
            :loading="actionBusy"
            @click="reject"
          />
        </div>
      </div>
    </UCard>
  </div>
</template>
