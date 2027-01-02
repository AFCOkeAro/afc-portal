<script setup lang="ts">
/**
 * EventInvitationsPanel — invitations inside a programme (Dec 2026).
 *
 * Replaces the old top-level Invitations + My invitations pages: both now
 * live on the event's Invitations tab, filtered to this event by the same
 * GET /api/invites route (server projects staff rows in full and member
 * rows redacted; "Mine" narrows by inviter = the signed-in user).
 */
const props = defineProps<{ eventId: string }>()

const api = useApi()
const { user } = useAuth()

interface InviteRow {
  id: string
  invitee_name: string | null
  invitee_phone?: string | null
  invitee_phone_redacted?: string
  channel_choice: string | null
  status: string | null
  blocked_reason: string | null
  created_at: string | null
}

const subtab = ref<'all' | 'mine'>('all')
const statusFilter = ref('all')
const page = ref(1)
const limit = 25

const query = computed(() => ({
  page: page.value,
  limit,
  event: props.eventId,
  ...(subtab.value === 'mine' && user.value?.id ? { inviter: user.value.id } : {}),
  ...(statusFilter.value !== 'all' ? { status: statusFilter.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  computed(() => `event-invitations-${props.eventId}`),
  () =>
    api.get<{ data: InviteRow[]; meta: { total: number } }>('/api/invites', {
      query: query.value,
    }),
  { watch: [query] },
)

const rows = computed(() => data.value?.data ?? [])
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const statusOptions = [
  { label: 'Any status', value: 'all' },
  { label: 'Pending approval', value: 'pending_approval' },
  { label: 'Queued', value: 'queued' },
  { label: 'Sent', value: 'sent' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Failed', value: 'failed' },
  { label: 'Blocked (opt-out)', value: 'blocked_optout' },
  { label: 'Blocked (rate limit)', value: 'blocked_rate_limit' },
  { label: 'Withdrawn', value: 'withdrawn' },
  { label: 'Registered', value: 'registered' },
]

function statusColor(status: string | null): 'success' | 'warning' | 'neutral' | 'error' {
  if (status === 'sent' || status === 'delivered' || status === 'registered')
    return 'success'
  if (
    status === 'queued' ||
    status === 'pending_approval' ||
    status === 'blocked_rate_limit'
  )
    return 'warning'
  if (status === 'failed' || status === 'blocked_optout') return 'error'
  return 'neutral'
}

const acting = ref<string | null>(null)
const actionError = ref('')
const actionDone = ref('')

async function act(id: string, action: 'approve' | 'retry' | 'withdraw'): Promise<void> {
  acting.value = `${action}:${id}`
  actionError.value = ''
  actionDone.value = ''
  try {
    await api.post(`/api/invites/${id}/${action}`)
    actionDone.value =
      action === 'approve'
        ? 'Invite approved and queued.'
        : action === 'retry'
          ? 'Invite re-queued once.'
          : 'Invitation withdrawn; the number is blocked for this invite.'
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : `Could not ${action} the invite`
  } finally {
    acting.value = null
  }
}

function setSubtab(next: 'all' | 'mine'): void {
  subtab.value = next
  page.value = 1
}

const actionable = computed(
  () =>
    rows.value.filter((row: InviteRow) =>
      ['pending_approval', 'queued', 'blocked_rate_limit'].includes(row.status ?? ''),
    ).length,
)
</script>

<template>
  <div>
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <div
        class="flex gap-1 rounded-lg border border-gray-200 p-1 dark:border-gray-800"
        role="tablist"
        aria-label="Invitation scope"
      >
        <UButton
          size="xs"
          :color="subtab === 'all' ? 'primary' : 'neutral'"
          :variant="subtab === 'all' ? 'solid' : 'ghost'"
          label="All invitations"
          @click="setSubtab('all')"
        />
        <UButton
          size="xs"
          :color="subtab === 'mine' ? 'primary' : 'neutral'"
          :variant="subtab === 'mine' ? 'solid' : 'ghost'"
          label="My invitations"
          @click="setSubtab('mine')"
        />
      </div>
      <USelect
        v-model="statusFilter"
        :items="statusOptions"
        aria-label="Filter by status"
        class="w-48"
        @update:model-value="page = 1"
      />
      <span class="ml-auto flex flex-wrap gap-2">
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-users"
          label="Manage visitors"
          :to="`/visitors?event=${props.eventId}`"
        />
        <UButton
          size="sm"
          icon="i-lucide-mail-plus"
          label="Invite someone"
          :to="`/events/${props.eventId}/invite`"
        />
      </span>
    </div>

    <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
      {{ total }} invitation{{ total === 1 ? '' : 's' }}
      <span v-if="subtab === 'all'"
        >for this programme ({{ actionable }} actionable in view)</span
      >
      <span v-else>sent by you to this programme</span>
    </p>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load invitations"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <UCard v-else>
      <p v-if="rows.length === 0" class="text-sm text-gray-600 dark:text-gray-300">
        <template v-if="subtab === 'mine'">
          You have not invited anyone to this programme yet. Use “Invite someone” to send
          your first invitation.
        </template>
        <template v-else>No invitations match for this programme yet.</template>
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th class="px-3 py-2 font-medium">Invitee</th>
              <th class="px-3 py-2 font-medium">Channel</th>
              <th class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 font-medium">Reason / error</th>
              <th class="px-3 py-2 font-medium">Created</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(row, index) in rows"
              :key="row.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td class="px-3 py-2">
                <p class="font-medium">{{ row.invitee_name ?? '—' }}</p>
                <p class="font-mono text-xs text-gray-500">
                  {{ row.invitee_phone ?? row.invitee_phone_redacted ?? '—' }}
                </p>
              </td>
              <td class="px-3 py-2">{{ row.channel_choice ?? 'auto' }}</td>
              <td class="px-3 py-2">
                <UBadge :color="statusColor(row.status)" variant="subtle">
                  {{ (row.status ?? 'unknown').replaceAll('_', ' ') }}
                </UBadge>
              </td>
              <td class="px-3 py-2 text-xs">{{ row.blocked_reason ?? '—' }}</td>
              <td class="px-3 py-2 text-xs">{{ row.created_at ?? '—' }}</td>
              <td class="px-3 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    v-if="
                      subtab === 'all' &&
                      (row.status === 'pending_approval' ||
                        row.status === 'blocked_rate_limit')
                    "
                    size="xs"
                    color="success"
                    variant="outline"
                    label="Approve"
                    :loading="acting === `approve:${row.id}`"
                    @click="act(row.id, 'approve')"
                  />
                  <UButton
                    v-if="subtab === 'all' && row.status === 'failed'"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    label="Retry once"
                    :loading="acting === `retry:${row.id}`"
                    @click="act(row.id, 'retry')"
                  />
                  <UButton
                    v-if="
                      ['pending_approval', 'queued', 'blocked_rate_limit'].includes(
                        row.status ?? '',
                      )
                    "
                    size="xs"
                    color="neutral"
                    variant="outline"
                    label="Withdraw"
                    :loading="acting === `withdraw:${row.id}`"
                    @click="act(row.id, 'withdraw')"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="mt-3 flex items-center gap-2">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="Previous"
          :disabled="page <= 1"
          @click="page = Math.max(1, page - 1)"
        />
        <span class="text-xs text-gray-500">Page {{ page }} of {{ pageCount }}</span>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="Next"
          :disabled="page >= pageCount"
          @click="page = Math.min(pageCount, page + 1)"
        />
      </div>
      <UAlert
        v-if="actionError"
        class="mt-3"
        color="error"
        variant="subtle"
        title="Action failed"
        :description="actionError"
      />
      <UAlert
        v-if="actionDone"
        class="mt-3"
        color="success"
        variant="subtle"
        title="Done"
        :description="actionDone"
      />
    </UCard>
  </div>
</template>
