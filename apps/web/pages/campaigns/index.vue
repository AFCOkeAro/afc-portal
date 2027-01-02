<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Campaign catalogue (AFC-527, wireframes v3 screen 11, US-C1 + US-C5).
 *
 * Lists the seeded campaign families with type, consent policy, status and
 * last-run result. The kill switch is the existing single-action
 * POST /api/hardening/pause-all (area admin only): pausing takes effect
 * within one scheduler tick, holds queued rows (never deletes), and is
 * audited with actor/reason/scope. No new send or pause endpoint is added
 * in this slice — reads only.
 */

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

interface LastRun {
  id: string
  status: string
  window_start: string | null
  sent_count: number
  delivered_count: number
  failed_count: number
}

interface CampaignRow {
  id: string
  key: string
  name: string
  purpose: string
  campaign_type: string
  consent_policy: string
  status: string
  branch: string | null
  step_count: number
  last_run: LastRun | null
}

const statusFilter = ref(queryParam('status') ?? 'all')

/** Same-page strip navigation (AFC-588): query-only link, sync the filter. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const statusNext = typeof next.status === 'string' ? next.status : null
    if (statusNext && statusNext !== statusFilter.value) statusFilter.value = statusNext
  },
)

const { data, pending, error, refresh } = await useAsyncData(
  'campaigns-catalogue',
  () =>
    api.get<{ data: CampaignRow[] }>('/api/campaigns', {
      query: statusFilter.value === 'all' ? {} : { status: statusFilter.value },
    }),
  { watch: [statusFilter] },
)

const rows = computed(() => data.value?.data ?? [])

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
const campaignColumns: TableColumnDef<CampaignRow>[] = [
  { key: 'campaign', label: 'Campaign', value: (r) => r.name ?? '' },
  { key: 'type', label: 'Type', value: (r) => r.campaign_type ?? '' },
  { key: 'consent', label: 'Consent', value: (r) => r.consent_policy ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
  { key: 'steps', label: 'Steps', value: (r) => r.step_count },
  {
    key: 'purpose',
    label: 'Purpose',
    defaultVisible: false,
    value: (r) => r.purpose ?? '',
  },
  {
    key: 'last_run',
    label: 'Last run',
    value: (r) =>
      r.last_run
        ? `${r.last_run.status} · sent ${r.last_run.sent_count} · failed ${r.last_run.failed_count}`
        : '',
  },
]
const {
  visibleKeys: campaignVisibleKeys,
  orderedVisibleColumns: campaignVisibleColumns,
  isVisible: campaignColumnVisible,
} = useColumnVisibility('campaigns', campaignColumns)

/** Export the loaded (filtered) catalogue with the visible columns. */
function exportCampaignsCsv(): void {
  const cols: TableColumnDef<CampaignRow>[] = campaignVisibleColumns.value
  downloadCsv(
    `campaigns-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    rows.value.map((r: CampaignRow) => cols.map((c) => c.value?.(r) ?? '')),
  )
}

/** Dashboard strip (AFC-588): figures from list queries, no new backend. */
async function countCampaigns(params: Record<string, string>): Promise<number> {
  const res = await api.get<{ data: CampaignRow[] }>('/api/campaigns', {
    query: params,
  })
  return res.data.length
}

const { data: stripCounts } = await useAsyncData('campaigns-strip', () =>
  Promise.all([
    countCampaigns({}),
    countCampaigns({ status: 'active' }),
    countCampaigns({ status: 'paused' }),
    countCampaigns({ status: 'draft' }),
  ]),
)

const stripItems = computed(() => [
  {
    label: 'Campaigns',
    value: stripCounts.value?.[0] ?? null,
    to: '/campaigns?status=all',
    hint: 'Open filtered list',
  },
  {
    label: 'Active',
    value: stripCounts.value?.[1] ?? null,
    to: '/campaigns?status=active',
    hint: 'Open filtered list',
  },
  {
    label: 'Paused',
    value: stripCounts.value?.[2] ?? null,
    to: '/campaigns?status=paused',
    hint: 'Open filtered list',
  },
  {
    label: 'Draft',
    value: stripCounts.value?.[3] ?? null,
    to: '/campaigns?status=draft',
    hint: 'Open filtered list',
  },
])

const canPauseAll = computed(() => permissions.can(COLLECTIONS.communications, 'create'))
const pausing = ref(false)
const pauseError = ref('')
const pauseDone = ref('')
const pauseReason = ref(
  'suspected wrong template — pause-all from the campaign catalogue (AFC-527)',
)

const statusOptions = [
  { label: 'Any status', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Active', value: 'active' },
  { label: 'Paused', value: 'paused' },
  { label: 'Archived', value: 'archived' },
]

function statusColor(status: string): 'success' | 'warning' | 'neutral' | 'error' {
  if (status === 'active') return 'success'
  if (status === 'paused') return 'warning'
  if (status === 'archived') return 'neutral'
  return 'neutral'
}

async function pauseAll(): Promise<void> {
  pausing.value = true
  pauseError.value = ''
  pauseDone.value = ''
  try {
    const result = await api.post<{
      paused: number
      pause_drill_check_id: string | null
    }>('/api/hardening/pause-all', { reason: pauseReason.value })
    pauseDone.value = `Paused ${result.paused} campaign(s) within one tick; rows held, drill check ${result.pause_drill_check_id ?? 'unlogged'}.`
    await refresh()
  } catch (cause) {
    pauseError.value = cause instanceof Error ? cause.message : 'Pause-all failed'
  } finally {
    pausing.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Campaigns"
      description="The seeded welfare-automation families. Pause-all stops every active campaign within one tick."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          @click="refresh()"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="admin" active="/campaigns" />

    <PermissionGate :collection="COLLECTIONS.communications" action="create">
      <UCard v-if="canPauseAll" class="mb-4 border-red-200 dark:border-red-900">
        <template #header>
          <h2 class="text-base font-semibold" tabindex="-1">
            Kill switch — pause all automation
          </h2>
        </template>
        <p class="text-sm text-gray-600 dark:text-gray-300">
          Pauses every active campaign and logs the drill with actor, reason and scope.
          Messages already queued are held, not deleted. Visible on every campaign screen.
        </p>
        <div class="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
          <UInput v-model="pauseReason" aria-label="Pause reason" class="w-full" />
          <UButton
            color="error"
            icon="i-lucide-octagon-pause"
            label="Pause all now"
            :loading="pausing"
            @click="pauseAll()"
          />
        </div>
        <UAlert
          v-if="pauseError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Pause-all failed"
          :description="pauseError"
        />
        <UAlert
          v-if="pauseDone"
          class="mt-3"
          color="success"
          variant="subtle"
          title="Paused"
          :description="pauseDone"
        />
      </UCard>
    </PermissionGate>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load campaigns"
      :description="error.message"
    />

    <div class="mb-4 flex max-w-xs items-center gap-2">
      <UFormField label="Status" class="w-full">
        <USelect v-model="statusFilter" :items="statusOptions" class="w-full" />
      </UFormField>
    </div>

    <DashboardStrip :items="stripItems" />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <UCard v-else>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-semibold" tabindex="-1">
            Catalogue ({{ rows.length }})
          </h2>
          <div class="flex gap-2">
            <ColumnVisibilityMenu
              v-model="campaignVisibleKeys"
              :columns="campaignColumns"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="Export CSV"
              aria-label="Export catalogue as CSV"
              @click="exportCampaignsCsv"
            />
          </div>
        </div>
      </template>
      <p v-if="rows.length === 0" class="text-sm text-gray-600 dark:text-gray-300">
        No campaigns are seeded here yet. The nine expected family keys are:
        whatsapp_sms_fallback, newcomer_weekly_checkin, birthday_anniversary_greeting,
        new_visitor_welcome_drip, new_convert_drip, weekly_memory_verse, service_reminder,
        meeting_reminder, event_invitation.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th v-if="campaignColumnVisible('campaign')" class="px-3 py-2 font-medium">
                Campaign
              </th>
              <th v-if="campaignColumnVisible('type')" class="px-3 py-2 font-medium">
                Type
              </th>
              <th v-if="campaignColumnVisible('consent')" class="px-3 py-2 font-medium">
                Consent
              </th>
              <th v-if="campaignColumnVisible('status')" class="px-3 py-2 font-medium">
                Status
              </th>
              <th v-if="campaignColumnVisible('steps')" class="px-3 py-2 font-medium">
                Steps
              </th>
              <th v-if="campaignColumnVisible('purpose')" class="px-3 py-2 font-medium">
                Purpose
              </th>
              <th v-if="campaignColumnVisible('last_run')" class="px-3 py-2 font-medium">
                Last run
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in rows" :key="row.id">
              <td v-if="campaignColumnVisible('campaign')" class="px-3 py-2">
                <NuxtLink
                  :to="`/campaigns/${row.id}`"
                  class="font-medium text-teal-700 underline dark:text-teal-300"
                >
                  {{ row.name }}
                </NuxtLink>
                <p class="text-xs text-gray-500">{{ row.key }}</p>
              </td>
              <td v-if="campaignColumnVisible('type')" class="px-3 py-2">
                {{ row.campaign_type }}
              </td>
              <td v-if="campaignColumnVisible('consent')" class="px-3 py-2">
                {{ row.consent_policy.replaceAll('_', ' ') }}
              </td>
              <td v-if="campaignColumnVisible('status')" class="px-3 py-2">
                <UBadge :color="statusColor(row.status)" variant="subtle">{{
                  row.status
                }}</UBadge>
              </td>
              <td v-if="campaignColumnVisible('steps')" class="px-3 py-2 tabular-nums">
                {{ row.step_count }}
              </td>
              <td
                v-if="campaignColumnVisible('purpose')"
                class="px-3 py-2 text-gray-600 dark:text-gray-300"
              >
                {{ row.purpose || '—' }}
              </td>
              <td
                v-if="campaignColumnVisible('last_run')"
                class="px-3 py-2 text-gray-600 dark:text-gray-300"
              >
                <span v-if="row.last_run">
                  {{ row.last_run.status }} · sent {{ row.last_run.sent_count }} · failed
                  {{ row.last_run.failed_count }}
                </span>
                <span v-else>—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
