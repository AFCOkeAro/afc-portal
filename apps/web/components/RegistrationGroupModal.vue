<script setup lang="ts">
/**
 * Branch-scoped group mass registration (AFC-470 §4, AFC-649 §G).
 *
 * The owner's rule (2026-12-02): the group form starts from the branch's
 * participant list, each row with a checkbox. Ticking a person adds them to
 * the batch with the details the portal already holds; unticking removes them.
 * A person who is not in the directory can still be added as a blank row.
 *
 * Client validation stays thin (names present, code present) — the route
 * validates every member against `registrationFormSchema` and answers
 * per-member errors, which are shown against the row index AND in the
 * row-level error report below the form. Retries are safe: the route's
 * idempotency split skips already-written members instead of duplicating them.
 *
 * Stated limit: Directus REST has no multi-row transaction, so a mid-batch
 * failure returns the ids already written and the same payload retried skips
 * them instead of duplicating (group_partial_failure 502).
 */
import type { BranchSummary } from '~/types/portal'

const props = defineProps<{
  open: boolean
  eventId: string
  branches: BranchSummary[]
  eventBranch: string | null
  registeredPersonIds?: string[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: []
}>()

const api = useApi()
const saving = ref(false)
const formError = ref('')
const fieldErrors = ref<Record<string, string>>({})
const groupCode = ref('')

/** Sentinel values keep every select option non-empty (the Select warning). */
const EVENT_BRANCH = '__event__'
const BATCH_BRANCH = '__batch__'

const branch = ref(EVENT_BRANCH)

/** Row-level report of the last submit (AFC-649 §G). */
const lastReport = ref<{
  created: Array<{ index: number; ticket: string | null }>
  skipped: number[]
  errors: Array<{ index: number; message: string }>
} | null>(null)

interface GroupMember {
  registrant_first_name: string
  registrant_last_name: string
  phone: string
  email: string
  date_of_birth: string
  age_group: string
  branch: string
  /** Internal link back to the directory row. */
  personId?: string
}

interface BranchMember {
  id: string
  name: string
  phone: string
  email: string
  dateOfBirth: string
  ageGroup: string
  branchId: string
}

const members = ref<GroupMember[]>([])

function blankMember(): GroupMember {
  return {
    registrant_first_name: '',
    registrant_last_name: '',
    phone: '',
    email: '',
    date_of_birth: '',
    age_group: 'unknown',
    branch: BATCH_BRANCH,
  }
}

function addManualMember(): void {
  if (members.value.length < 50) members.value.push(blankMember())
}

function removeMember(index: number): void {
  members.value.splice(index, 1)
}

const branchOptions = computed(() => [
  { label: 'Event branch', value: EVENT_BRANCH },
  ...props.branches.map((row) => ({ label: row.name, value: row.id })),
])

const memberBranchOptions = computed(() => [
  { label: 'Same as batch', value: BATCH_BRANCH },
  ...props.branches.map((row) => ({ label: row.name, value: row.id })),
])

const effectiveBranch = computed(() =>
  branch.value === EVENT_BRANCH ? (props.eventBranch ?? '') : branch.value,
)

const branchLabel = computed(
  () =>
    props.branches.find((row) => row.id === effectiveBranch.value)?.name ??
    (effectiveBranch.value ? 'Selected branch' : 'all branches in your scope'),
)

/* Branch participant list: the primary way a group is built. */
const branchMembers = ref<BranchMember[]>([])
const membersPending = ref(false)
const membersError = ref('')
const memberSearch = ref('')

function displayName(row: Record<string, unknown>): string {
  const preferred = String(row.preferred_name ?? '').trim()
  const full =
    `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim()
  return preferred || full || 'Unnamed member'
}

function ageGroupForDob(value: string): string {
  if (!value) return 'unknown'
  const born = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(born.getTime())) return 'unknown'
  const now = new Date()
  let age = now.getUTCFullYear() - born.getUTCFullYear()
  const month = now.getUTCMonth() - born.getUTCMonth()
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1
  if (age < 0 || age > 120) return 'unknown'
  if (age < 13) return 'child'
  if (age < 18) return 'teen'
  if (age <= 35) return 'youth'
  return 'adult'
}

const filteredBranchMembers = computed(() => {
  const term = memberSearch.value.trim().toLowerCase()
  if (!term) return branchMembers.value
  return branchMembers.value.filter(
    (row: BranchMember) =>
      row.name.toLowerCase().includes(term) ||
      row.phone.toLowerCase().includes(term) ||
      row.email.toLowerCase().includes(term),
  )
})

const selectedPersonIds = computed(() =>
  members.value
    .map((member: GroupMember) => member.personId)
    .filter((id: string | undefined): id is string => Boolean(id)),
)

function isSelected(personId: string): boolean {
  return selectedPersonIds.value.includes(personId)
}

function alreadyRegistered(personId: string): boolean {
  return props.registeredPersonIds?.includes(personId) ?? false
}

async function loadBranchMembers(): Promise<void> {
  branchMembers.value = []
  memberSearch.value = ''
  const branchId = effectiveBranch.value
  membersPending.value = true
  membersError.value = ''
  try {
    // Area-wide events have no branch of their own. Fall back to every person
    // in the staff member's scope so the tick-list is still the starting point;
    // each selected row keeps its own branch.
    const result = await api.get<{ data: Record<string, unknown>[] }>('/api/people', {
      query: branchId ? { branch: branchId, limit: 200 } : { limit: 200 },
    })
    branchMembers.value = (result.data ?? []).map((row: Record<string, unknown>) => {
      const dateOfBirth = String(row.date_of_birth ?? '')
      return {
        id: String(row.id),
        name: displayName(row),
        phone: String(row.phone ?? ''),
        email: String(row.email ?? ''),
        dateOfBirth,
        ageGroup: ageGroupForDob(dateOfBirth),
        branchId: String(row.branch ?? ''),
      }
    })
  } catch (cause) {
    membersError.value =
      (cause as { message?: string }).message ?? 'Could not load branch members'
  } finally {
    membersPending.value = false
  }
}

function toggleParticipant(person: BranchMember, on: boolean): void {
  if (on) {
    if (alreadyRegistered(person.id)) return
    if (members.value.some((member: GroupMember) => member.personId === person.id)) return
    if (members.value.length >= 50) return
    const nameParts = person.name.split(' ')
    members.value.push({
      registrant_first_name: nameParts[0] ?? '',
      registrant_last_name: nameParts.slice(1).join(' ') ?? '',
      phone: person.phone,
      email: person.email,
      date_of_birth: person.dateOfBirth,
      age_group: person.ageGroup,
      branch: person.branchId || BATCH_BRANCH,
      personId: person.id,
    })
    return
  }
  const index = members.value.findIndex(
    (member: GroupMember) => member.personId === person.id,
  )
  if (index >= 0) members.value.splice(index, 1)
}

watch(
  [() => props.open, effectiveBranch],
  ([isOpen]: [boolean, ...unknown[]]) => {
    if (!isOpen) return
    members.value = []
    void loadBranchMembers()
  },
  { immediate: true },
)

watch(
  () => props.open,
  (open: boolean) => {
    if (!open) return
    formError.value = ''
    fieldErrors.value = {}
    groupCode.value = ''
    branch.value = EVENT_BRANCH
    lastReport.value = null
    members.value = []
  },
  { immediate: true },
)

/** Row-level report rows with a real error (script-side so the template stays typeless). */
const reportErrorRows = computed<Array<{ index: number; message: string }>>(() =>
  (lastReport.value?.errors ?? []).filter(
    (entry: { index: number; message: string }) =>
      entry.message !== 'No error reported for this row.',
  ),
)
const hasReportErrors = computed(() => reportErrorRows.value.length > 0)

function close(): void {
  emit('update:open', false)
}

async function submit(): Promise<void> {
  formError.value = ''
  fieldErrors.value = {}
  const errors: Record<string, string> = {}
  if (!groupCode.value.trim()) errors.group_code = 'Give this group submission a code'
  if (members.value.length === 0)
    errors.members = 'Tick at least one participant, or add someone manually'
  members.value.forEach((member: GroupMember, index: number) => {
    if (!member.registrant_first_name.trim()) {
      errors[`members.${index}.registrant_first_name`] = 'First name is required'
    }
    if (!member.registrant_last_name.trim()) {
      errors[`members.${index}.registrant_last_name`] = 'Last name is required'
    }
  })
  if (Object.keys(errors).length > 0) {
    fieldErrors.value = errors
    return
  }

  saving.value = true
  try {
    const result = await api.post<{
      data: Array<{ id: string; ticket_code?: string | null }>
      meta: { created: number; skipped: number; total: number }
    }>(`/api/events/${props.eventId}/group-registrations`, {
      group_code: groupCode.value.trim(),
      members: members.value.map((member: GroupMember) => ({
        ...(member.personId ? { person_id: member.personId } : {}),
        registrant_first_name: member.registrant_first_name.trim(),
        registrant_last_name: member.registrant_last_name.trim(),
        phone: member.phone.trim() || undefined,
        email: member.email.trim() || undefined,
        ...(member.date_of_birth ? { date_of_birth: member.date_of_birth } : {}),
        age_group: member.age_group || 'unknown',
        branch: member.branch === BATCH_BRANCH ? undefined : member.branch || undefined,
      })),
    })
    formError.value = ''
    fieldErrors.value = {}
    lastReport.value = {
      created: result.data.map((row, index) => ({
        index,
        ticket: row.ticket_code ?? null,
      })),
      skipped: [],
      errors: [],
    }
    if (result.meta.skipped > 0 && result.meta.created === 0) {
      formError.value =
        'All members were already registered under this code — nothing new was added.'
      return
    }
    emit('saved')
    close()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    formError.value = error.message ?? 'Could not register that group'
    fieldErrors.value = error.fields ?? {}
    lastReport.value = {
      created: [],
      skipped: [],
      errors: members.value.map((member: GroupMember, index: number) => {
        const messages = Object.entries(error.fields ?? {})
          .filter(
            ([key]) => key === `members.${index}` || key.startsWith(`members.${index}.`),
          )
          .map(([, message]) => message)
        return {
          index,
          message:
            messages.length > 0 ? messages.join('; ') : 'No error reported for this row.',
        }
      }),
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :dismissible="false"
    :open="open"
    title="Register group"
    description="Tick participants from the branch list. One code covers the batch; retrying never duplicates them."
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form class="space-y-4" novalidate @submit.prevent="submit">
        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <UAlert
          v-if="fieldErrors.members"
          color="warning"
          variant="subtle"
          :description="fieldErrors.members"
        />

        <UFormField label="Group code" required :error="fieldErrors.group_code">
          <UInput
            v-model="groupCode"
            class="w-full"
            placeholder="e.g. YOUTH-CAMP-BUS-3"
          />
        </UFormField>

        <UFormField
          label="Branch for this batch"
          help="The participant list and every member register under this branch. Empty means the event's own branch."
        >
          <EntitySelect
            v-model="branch"
            :items="branchOptions"
            placeholder="Event branch"
            class="w-full"
          />
        </UFormField>

        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold">
                  Participants — tick who is attending
                </h3>
                <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Members of {{ branchLabel }}, from details the portal already holds.
                </p>
              </div>
              <UBadge v-if="members.length > 0" color="primary" variant="subtle">
                {{ members.length }} selected
              </UBadge>
            </div>
          </template>

          <UInput
            v-model="memberSearch"
            placeholder="Search name, phone or email…"
            icon="i-lucide-search"
            class="mb-2 w-full"
          />

          <div v-if="membersPending" class="flex justify-center py-4">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-5 animate-spin text-gray-400"
            />
          </div>
          <p v-else-if="membersError" class="text-sm text-red-600 dark:text-red-400">
            {{ membersError }}
          </p>
          <p
            v-else-if="branchMembers.length === 0"
            class="text-sm text-gray-500 dark:text-gray-400"
          >
            No members are visible in this scope yet. Add someone manually below.
          </p>
          <ul v-else class="max-h-80 space-y-1 overflow-y-auto">
            <li
              v-for="person in filteredBranchMembers"
              :key="person.id"
              class="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <UCheckbox
                :model-value="isSelected(person.id)"
                :disabled="alreadyRegistered(person.id)"
                :aria-label="`Tick ${person.name}`"
                @update:model-value="(on: boolean) => toggleParticipant(person, on)"
              />
              <span class="min-w-0 flex-1">
                <span class="flex items-center gap-2">
                  <span class="truncate text-sm font-medium">{{ person.name }}</span>
                  <UBadge
                    v-if="alreadyRegistered(person.id)"
                    color="neutral"
                    variant="subtle"
                    size="sm"
                  >
                    Already registered
                  </UBadge>
                </span>
                <span class="block truncate text-xs text-gray-500 dark:text-gray-400">
                  {{ person.phone }}{{ person.phone && person.email ? ' · ' : ''
                  }}{{ person.email }}
                </span>
              </span>
            </li>
          </ul>
          <p
            v-if="
              !membersPending &&
              filteredBranchMembers.length === 0 &&
              branchMembers.length > 0
            "
            class="py-2 text-sm text-gray-500"
          >
            No member matches “{{ memberSearch }}”.
          </p>
        </UCard>

        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-semibold">Selected participants</h3>
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              label="Add someone not in the list"
              icon="i-lucide-plus"
              :disabled="members.length >= 50"
              @click="addManualMember"
            />
          </div>

          <p v-if="members.length === 0" class="text-sm text-gray-500 dark:text-gray-400">
            No participant is selected yet.
          </p>

          <div
            v-for="(member, index) in members"
            :key="member.personId || `manual-${index}`"
            class="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <p class="text-sm font-medium">
                  {{ member.registrant_first_name || 'New' }}
                  {{ member.registrant_last_name }}
                </p>
                <UBadge v-if="member.personId" color="neutral" variant="subtle" size="sm">
                  Directory
                </UBadge>
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                label="Remove"
                @click="removeMember(index)"
              />
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField
                label="First name"
                required
                :error="fieldErrors[`members.${index}.registrant_first_name`]"
              >
                <UInput v-model="member.registrant_first_name" class="w-full" />
              </UFormField>
              <UFormField
                label="Last name"
                required
                :error="fieldErrors[`members.${index}.registrant_last_name`]"
              >
                <UInput v-model="member.registrant_last_name" class="w-full" />
              </UFormField>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Phone" :error="fieldErrors[`members.${index}.phone`]">
                <PhoneInput
                  v-model="member.phone"
                  name="member_phone"
                  placeholder="803 123 4567"
                />
              </UFormField>
              <UFormField label="Email" :error="fieldErrors[`members.${index}.email`]">
                <UInput v-model="member.email" type="email" class="w-full" />
              </UFormField>
            </div>
            <div class="grid gap-3 sm:grid-cols-3">
              <UFormField label="Date of birth">
                <UInput v-model="member.date_of_birth" type="date" class="w-full" />
              </UFormField>
              <UFormField label="Age group">
                <USelect
                  v-model="member.age_group"
                  :items="[
                    { label: 'Unknown', value: 'unknown' },
                    { label: 'Child', value: 'child' },
                    { label: 'Teen', value: 'teen' },
                    { label: 'Youth', value: 'youth' },
                    { label: 'Adult', value: 'adult' },
                  ]"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Branch">
                <USelect
                  v-model="member.branch"
                  :items="memberBranchOptions"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
        </div>

        <div v-if="hasReportErrors" aria-live="polite">
          <h3 class="text-sm font-semibold">
            Row-level error report — nothing was registered
          </h3>
          <ul class="mt-1 space-y-1 text-sm">
            <li
              v-for="entry in reportErrorRows"
              :key="entry.index"
              class="rounded border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950"
            >
              Row {{ entry.index + 1 }}: {{ entry.message }}
            </li>
          </ul>
        </div>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="close" />
        <UButton
          :label="`Register ${members.length || ''} participant${members.length === 1 ? '' : 's'}`"
          :loading="saving"
          @click="submit"
        />
      </div>
    </template>
  </UModal>
</template>
