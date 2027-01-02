<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { BscDetail } from '~/server/api/bscs/[id].get'
import type { CentreEngagement, CentreTrendPoint } from '~/server/utils/centre-engagement'
import { formatInt } from '~/utils/format'

/**
 * Bible Study Centre profile: real data from /api/bscs/:id (replaces the
 * AFC-461b stub that resolved BSC ids against /api/branches and always
 * missed). Fail-closed 404 for missing/out-of-scope; fetch errors render,
 * never blank. Leaders may come from any branch in the zone; staff with
 * update permission can change the linked leader here.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const permissions = usePermissions()
const id = String(route.params.id)

const {
  data,
  pending,
  error: loadError,
  refresh,
} = await useAsyncData(`bsc-${id}`, () => api.get<BscDetail>(`/api/bscs/${id}`))

const canEdit = computed(() => permissions.can(COLLECTIONS.bibleStudyCentres, 'update'))
const engagement = computed<CentreEngagement | null>(() => data.value?.engagement ?? null)
const trend = computed<CentreTrendPoint[]>(() => engagement.value?.trend ?? [])
const trendLabels = computed(() =>
  trend.value.map((point: CentreTrendPoint) => point.label),
)
const attendanceTrend = computed(() =>
  trend.value.map((point: CentreTrendPoint) => point.attendance),
)
const blessingTrend = computed(() =>
  trend.value.map((point: CentreTrendPoint) => point.blessings),
)
const newcomerTrend = computed(() =>
  trend.value.map((point: CentreTrendPoint) => point.newcomers),
)
const hasAttendanceTrend = computed(() =>
  attendanceTrend.value.some((value: number) => value > 0),
)
const hasBlessingTrend = computed(() =>
  blessingTrend.value.some((value: number) => value > 0),
)
const hasNewcomerTrend = computed(() =>
  newcomerTrend.value.some((value: number) => value > 0),
)
const showEdit = ref(false)
const editSaving = ref(false)
const editError = ref('')
const editLeader = ref('')
const editAddress = ref('')
const {
  personOptions: leaderOptions,
  personPending: leaderPending,
  onPersonSearch: onLeaderSearch,
} = usePersonSearch()
const leaderItems = computed(() => {
  const items = [...leaderOptions.value]
  const currentId = data.value?.leader ?? null
  const currentName = data.value?.leader_name ?? null
  if (currentId && currentName && !items.some((item) => item.value === currentId)) {
    items.unshift({ label: currentName, value: currentId })
  }
  return items
})
function openEdit(): void {
  editLeader.value = data.value?.leader ?? ''
  editAddress.value = data.value?.address ?? ''
  editError.value = ''
  showEdit.value = true
}
async function saveEdit(): Promise<void> {
  editSaving.value = true
  editError.value = ''
  try {
    await api.patch(`/api/bscs/${id}`, {
      leader: editLeader.value || null,
      address: editAddress.value.trim() || null,
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    editError.value =
      cause instanceof Error ? cause.message : 'Could not update the centre leader'
  } finally {
    editSaving.value = false
  }
}
</script>

<template>
  <div>
    <div class="mb-4">
      <UButton
        to="/churches"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="Churches"
      />
    </div>

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <UAlert
      v-else-if="loadError"
      color="error"
      variant="subtle"
      title="Could not load this centre"
      :description="loadError.message"
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          label="Retry"
          @click="refresh()"
        />
      </template>
    </UAlert>

    <template v-else-if="data">
      <PageHeader :title="data.name" :description="`${data.code} · Bible Study Centre`">
        <template #actions>
          <UButton
            v-if="canEdit"
            color="neutral"
            variant="outline"
            icon="i-lucide-pencil"
            label="Edit leader"
            @click="openEdit"
          />
          <UBadge
            :color="data.status === 'active' ? 'success' : 'neutral'"
            variant="subtle"
          >
            {{ data.status }}
          </UBadge>
        </template>
      </PageHeader>

      <div v-if="engagement" class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Average attendance</p>
          <p class="mt-1 text-xl font-semibold tabular-nums">
            {{
              engagement.hasRecordedAttendance && engagement.avgAttendance !== null
                ? formatInt(engagement.avgAttendance)
                : 'No recorded attendance yet'
            }}
          </p>
          <p class="text-xs text-gray-500">
            {{ engagement.frequency }} recorded session{{
              engagement.frequency === 1 ? '' : 's'
            }}
          </p>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Blessings</p>
          <p class="mt-1 text-xl font-semibold tabular-nums">
            {{ formatInt(engagement.blessingsTotal) }}
          </p>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Newcomers</p>
          <p class="mt-1 text-xl font-semibold tabular-nums">
            {{ formatInt(engagement.newcomersTotal) }}
          </p>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Attendance total</p>
          <p class="mt-1 text-xl font-semibold tabular-nums">
            {{ formatInt(engagement.attendanceTotal) }}
          </p>
        </UCard>
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <UCard>
          <template #header><h2 class="font-semibold">Overview</h2></template>
          <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt class="text-gray-500">Branch</dt>
              <dd>
                <NuxtLink
                  :to="`/branches/${data.parent_branch}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.parent_branch_name ?? data.parent_branch }}
                </NuxtLink>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Zone</dt>
              <dd>{{ data.zone_name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Leader</dt>
              <dd>
                <NuxtLink
                  v-if="data.leader"
                  :to="`/people/${data.leader}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.leader_name ?? 'Open profile' }}
                </NuxtLink>
                <span v-else class="text-gray-500">Not linked yet</span>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Year founded</dt>
              <dd>{{ data.year_founded ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Property type</dt>
              <dd class="capitalize">{{ data.property_type ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Address</dt>
              <dd>{{ data.address || 'No address on file' }}</dd>
            </div>
            <div class="col-span-2">
              <dt class="text-gray-500">Map location</dt>
              <dd>
                <span v-if="data.geo_lat != null && data.geo_lng != null">
                  {{ data.geo_lat }}, {{ data.geo_lng }}
                </span>
                <span v-else class="text-gray-500">Not set</span>
                <PhoneLocationButton
                  v-if="canEdit"
                  class="mt-2"
                  kind="bsc"
                  :id="data.id"
                  :overwrite="true"
                  label="Set BSC location from my phone"
                  @saved="refresh()"
                />
              </dd>
            </div>
          </dl>
        </UCard>

        <UCard>
          <template #header><h2 class="font-semibold">Register notes</h2></template>
          <p class="whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">
            {{ data.history ?? 'No notes.' }}
          </p>
        </UCard>
      </div>

      <UCard v-if="engagement" class="mt-4">
        <template #header>
          <h2 class="font-semibold">Attendance, blessings &amp; newcomers trend</h2>
          <p class="text-xs text-gray-500">
            Monthly totals over the last 12 data months for this Bible Study Centre.
          </p>
        </template>
        <div class="grid gap-4 lg:grid-cols-3">
          <div>
            <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Attendance
            </h3>
            <TrendChart
              v-if="hasAttendanceTrend"
              :labels="trendLabels"
              :series="[{ label: 'Attendance', values: attendanceTrend, accent: 'blue' }]"
              :height="160"
            />
            <p v-else class="text-sm text-gray-500">No recorded attendance yet.</p>
          </div>
          <div>
            <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Blessings
            </h3>
            <TrendChart
              v-if="hasBlessingTrend"
              :labels="trendLabels"
              :series="[{ label: 'Blessings', values: blessingTrend, accent: 'green' }]"
              :height="160"
            />
            <p v-else class="text-sm text-gray-500">No blessings recorded yet.</p>
          </div>
          <div>
            <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Newcomers
            </h3>
            <TrendChart
              v-if="hasNewcomerTrend"
              :labels="trendLabels"
              :series="[{ label: 'Newcomers', values: newcomerTrend, accent: 'amber' }]"
              :height="160"
            />
            <p v-else class="text-sm text-gray-500">No newcomers recorded yet.</p>
          </div>
        </div>
      </UCard>

      <UModal
        v-model:open="showEdit"
        title="Edit Bible Study Centre leader"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="editError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update the centre"
            :description="editError"
          />
          <UFormField label="Leader">
            <EntitySelect
              v-model="editLeader"
              :items="leaderItems"
              server-search
              :loading="leaderPending"
              placeholder="Type a name to search…"
              class="w-full"
              @update:search-term="onLeaderSearch"
            />
          </UFormField>
          <p class="mt-2 text-xs text-gray-500">
            The leader may belong to any branch in the zone. Leaving the person empty
            clears the linked leader.
          </p>
          <UFormField label="Address" class="mt-3">
            <UInput v-model="editAddress" class="w-full" />
          </UFormField>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showEdit = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save centre"
              :loading="editSaving"
              @click="saveEdit"
            />
          </div>
        </template>
      </UModal>
    </template>

    <EmptyState
      v-else
      title="Centre not found"
      description="It does not exist or is outside your scope."
    />
  </div>
</template>
