<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { ConferenceCentreDetail } from '~/server/api/conference-centres/[id].get'
import type {
  CentreEngagement,
  CentreTrendPoint,
  ConferenceBranchStat,
} from '~/server/utils/centre-engagement'
import { formatInt } from '~/utils/format'

/**
 * Conference Centre profile from /api/conference-centres/:id. Fail-closed
 * 404 for missing/out-of-scope; fetch errors render, never blank. Area/zone
 * admins can edit the centre leaders, address and notes here.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const permissions = usePermissions()
let id = String(route.params.id)

const {
  data,
  pending,
  error: loadError,
  refresh,
} = await useAsyncData(`conference-centre-${id}`, () =>
  api.get<ConferenceCentreDetail>(`/api/conference-centres/${id}`),
)

watch(
  data,
  (value: ConferenceCentreDetail | null | undefined) => {
    if (value?.id) id = String(value.id)
  },
  { immediate: true },
)

const canEdit = computed(() => permissions.can(COLLECTIONS.conferenceCentres, 'update'))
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
const branchesExpanded = ref(true)
const branchStatsByBranch = computed(
  () =>
    new Map(
      (data.value?.branch_stats ?? []).map((stat) => [String(stat.branchId), stat]),
    ),
)
const centreBranchTotals = computed(() => {
  const stats: ConferenceBranchStat[] = data.value?.branch_stats ?? []
  const weeks = stats.reduce((max, stat) => Math.max(max, stat.rosterWeeks), 0)
  const rosterPresent = stats.reduce((sum, stat) => sum + stat.rosterPresentTotal, 0)
  const manualStat =
    stats.find((stat) => stat.isMain && stat.manualWeeks > 0) ??
    stats.find((stat) => stat.manualWeeks > 0)
  return {
    teachers: stats.reduce((sum, stat) => sum + stat.teachers, 0),
    ministers: stats.reduce((sum, stat) => sum + stat.ministers, 0),
    pastors: stats.reduce((sum, stat) => sum + stat.pastors, 0),
    avs: stats.reduce((sum, stat) => sum + stat.avs, 0),
    rosterAvgWeekly: weeks > 0 ? Math.round(rosterPresent / weeks) : null,
    manualAttendanceAvg: manualStat?.manualAttendanceAvg ?? null,
    manualTeachersMale: manualStat?.manualTeachersMale ?? 0,
    manualTeachersFemale: manualStat?.manualTeachersFemale ?? 0,
    manualAvsMale: manualStat?.manualAvsMale ?? 0,
    manualAvsFemale: manualStat?.manualAvsFemale ?? 0,
  }
})
function statForBranch(branchId: string): ConferenceBranchStat | null {
  return branchStatsByBranch.value.get(branchId) ?? null
}
const showEdit = ref(false)
const editSaving = ref(false)
const editError = ref('')
const editLeader = ref('')
const editAvs = ref('')
const editElem = ref('')
const editAddress = ref('')
const editLocation = ref('')
const editYear = ref<number | null>(null)
const {
  personOptions: leaderOptions,
  personPending: leaderPending,
  onPersonSearch: onLeaderSearch,
} = usePersonSearch()
const {
  personOptions: avsOptions,
  personPending: avsPending,
  onPersonSearch: onAvsSearch,
} = usePersonSearch()
const {
  personOptions: elemOptions,
  personPending: elemPending,
  onPersonSearch: onElemSearch,
} = usePersonSearch()

function mergeCurrent(
  options: Array<{ label: string; value: string }>,
  personId: string | null,
  personName: string | null,
) {
  const items = [...options]
  if (personId && personName && !items.some((item) => item.value === personId)) {
    items.unshift({ label: personName, value: personId })
  }
  return items
}
const leaderItems = computed(() =>
  mergeCurrent(
    leaderOptions.value,
    data.value?.leader ?? null,
    data.value?.leader_name ?? null,
  ),
)
const avsItems = computed(() =>
  mergeCurrent(
    avsOptions.value,
    data.value?.avs_coordinator ?? null,
    data.value?.avs_coordinator_name ?? null,
  ),
)
const elemItems = computed(() =>
  mergeCurrent(
    elemOptions.value,
    data.value?.elementary_superintendent ?? null,
    data.value?.elementary_superintendent_name ?? null,
  ),
)

function openEdit(): void {
  editLeader.value = data.value?.leader ?? ''
  editAvs.value = data.value?.avs_coordinator ?? ''
  editElem.value = data.value?.elementary_superintendent ?? ''
  editAddress.value = data.value?.address ?? ''
  editLocation.value = data.value?.location ?? ''
  editYear.value = data.value?.year_started ?? null
  editError.value = ''
  showEdit.value = true
}
async function saveEdit(): Promise<void> {
  editSaving.value = true
  editError.value = ''
  try {
    await api.patch(`/api/conference-centres/${id}`, {
      leader: editLeader.value || null,
      avs_coordinator: editAvs.value || null,
      elementary_superintendent: editElem.value || null,
      address: editAddress.value.trim() || null,
      location: editLocation.value.trim() || null,
      year_started:
        editYear.value == null || Number.isNaN(Number(editYear.value))
          ? null
          : Number(editYear.value),
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    editError.value =
      cause instanceof Error ? cause.message : 'Could not update the centre details'
  } finally {
    editSaving.value = false
  }
}
</script>

<template>
  <div>
    <div class="mb-4">
      <UButton
        to="/churches?kind=conference"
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
      <PageHeader :title="data.name" :description="`${data.code} · Conference Centre`">
        <template #actions>
          <UButton
            v-if="canEdit"
            color="neutral"
            variant="outline"
            icon="i-lucide-pencil"
            label="Edit leaders / details"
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
          <p class="text-xs uppercase tracking-wide text-gray-500">
            Average conference attendance
          </p>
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
              <dt class="text-gray-500">Main location</dt>
              <dd>
                <NuxtLink
                  v-if="data.branch"
                  :to="`/branches/${data.branch}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.main_location ?? data.branch_name ?? data.branch }}
                </NuxtLink>
                <span v-else class="text-gray-500">—</span>
              </dd>
            </div>
            <div v-if="data.connected_branches.length > 0" class="col-span-2">
              <dt class="text-gray-500">Branches under this conference centre</dt>
              <dd class="mt-1 flex flex-wrap gap-2">
                <NuxtLink
                  v-for="branchRow in data.connected_branches"
                  :key="branchRow.id"
                  :to="`/branches/${branchRow.id}`"
                  class="inline-flex items-center gap-1 rounded-full border border-gray-200 px-2 py-0.5 text-xs text-primary-700 dark:border-gray-700 dark:text-afc-300"
                >
                  {{ branchRow.name }}
                  <UBadge
                    v-if="branchRow.is_main"
                    size="xs"
                    color="success"
                    variant="subtle"
                  >
                    main
                  </UBadge>
                </NuxtLink>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Zone</dt>
              <dd>{{ data.zone_name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Centre leader</dt>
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
              <dt class="text-gray-500">Year started</dt>
              <dd>{{ data.year_started ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">AVS coordinator</dt>
              <dd>
                <NuxtLink
                  v-if="data.avs_coordinator"
                  :to="`/people/${data.avs_coordinator}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.avs_coordinator_name ?? 'Open profile' }}
                </NuxtLink>
                <span v-else class="text-gray-500">Not linked yet</span>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Elementary superintendent</dt>
              <dd>
                <NuxtLink
                  v-if="data.elementary_superintendent"
                  :to="`/people/${data.elementary_superintendent}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.elementary_superintendent_name ?? 'Open profile' }}
                </NuxtLink>
                <span v-else class="text-gray-500">Not linked yet</span>
              </dd>
            </div>
            <div class="col-span-2">
              <dt class="text-gray-500">Address</dt>
              <dd>{{ data.address || 'No address on file' }}</dd>
            </div>
          </dl>
        </UCard>

        <UCard>
          <template #header><h2 class="font-semibold">Register notes</h2></template>
          <p class="whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">
            {{ data.location ?? 'No notes.' }}
          </p>
        </UCard>
      </div>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">Branches tree</h2>
              <p class="text-xs text-gray-500">
                Teachers, ministers and pastors per branch; weekly average checked-in
                roster at conference; manual attendance by ushers at the centre.
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              :icon="
                branchesExpanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'
              "
              :label="branchesExpanded ? 'Collapse branches' : 'Expand branches'"
              :aria-expanded="branchesExpanded"
              @click="branchesExpanded = !branchesExpanded"
            />
          </div>
        </template>
        <div class="overflow-x-auto">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 text-center font-semibold">Teachers</th>
                <th class="px-3 py-2 text-center font-semibold">Ministers</th>
                <th class="px-3 py-2 text-center font-semibold">Pastors</th>
                <th class="px-3 py-2 text-center font-semibold">
                  Weekly avg roster check-in
                </th>
                <th class="px-3 py-2 text-center font-semibold">
                  Manual attendance by usher
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">{{ data.name }} (all branches)</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ formatInt(centreBranchTotals.teachers) }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ formatInt(centreBranchTotals.ministers) }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ formatInt(centreBranchTotals.pastors) }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{
                    centreBranchTotals.rosterAvgWeekly === null
                      ? '—'
                      : formatInt(centreBranchTotals.rosterAvgWeekly)
                  }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  <span>
                    {{
                      centreBranchTotals.manualAttendanceAvg === null
                        ? '—'
                        : formatInt(centreBranchTotals.manualAttendanceAvg)
                    }}
                  </span>
                  <span
                    v-if="
                      centreBranchTotals.manualTeachersMale ||
                      centreBranchTotals.manualTeachersFemale ||
                      centreBranchTotals.manualAvsMale ||
                      centreBranchTotals.manualAvsFemale
                    "
                    class="mt-0.5 block text-[11px] font-normal text-gray-500"
                  >
                    Teachers M/F {{ centreBranchTotals.manualTeachersMale }}/{{
                      centreBranchTotals.manualTeachersFemale
                    }}
                    · AVS M/F {{ centreBranchTotals.manualAvsMale }}/{{
                      centreBranchTotals.manualAvsFemale
                    }}
                  </span>
                </td>
              </tr>
              <template v-if="branchesExpanded">
                <tr
                  v-for="branchRow in data.connected_branches"
                  :key="branchRow.id"
                  class="hover:bg-gray-50 dark:hover:bg-gray-900/50"
                >
                  <td class="px-3 py-2 font-medium">
                    <span class="inline-flex items-center gap-2 pl-4">
                      <UIcon
                        name="i-lucide-corner-down-right"
                        class="size-4 text-gray-400"
                      />
                      <NuxtLink
                        :to="`/branches/${branchRow.id}`"
                        class="text-primary-700 underline dark:text-afc-300"
                      >
                        {{ branchRow.name }}
                      </NuxtLink>
                      <UBadge
                        v-if="branchRow.is_main"
                        size="xs"
                        color="success"
                        variant="subtle"
                      >
                        main
                      </UBadge>
                    </span>
                  </td>
                  <td class="px-3 py-2 text-center tabular-nums">
                    {{ formatInt(statForBranch(branchRow.id)?.teachers ?? 0) }}
                  </td>
                  <td class="px-3 py-2 text-center tabular-nums">
                    {{ formatInt(statForBranch(branchRow.id)?.ministers ?? 0) }}
                  </td>
                  <td class="px-3 py-2 text-center tabular-nums">
                    {{ formatInt(statForBranch(branchRow.id)?.pastors ?? 0) }}
                  </td>
                  <td class="px-3 py-2 text-center tabular-nums">
                    {{
                      statForBranch(branchRow.id)?.rosterAvgWeekly == null
                        ? '—'
                        : formatInt(statForBranch(branchRow.id)?.rosterAvgWeekly)
                    }}
                  </td>
                  <td class="px-3 py-2 text-center tabular-nums">
                    {{
                      statForBranch(branchRow.id)?.manualAttendanceAvg == null
                        ? '—'
                        : formatInt(statForBranch(branchRow.id)?.manualAttendanceAvg)
                    }}
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-xs text-gray-500">
          Roster check-in averages come from the person-level conference roster; manual
          attendance is the usher entry on the conference-centre weekly sheet (recorded
          against the main branch).
        </p>
      </UCard>

      <UCard v-if="engagement" class="mt-4">
        <template #header>
          <h2 class="font-semibold">Attendance, blessings &amp; newcomers trend</h2>
          <p class="text-xs text-gray-500">
            Monthly totals over the last 12 data months for this conference centre.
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
        title="Edit conference centre leaders"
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
          <div class="space-y-4">
            <UFormField label="Centre leader">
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
            <UFormField label="AVS coordinator">
              <EntitySelect
                v-model="editAvs"
                :items="avsItems"
                server-search
                :loading="avsPending"
                placeholder="Type a name to search…"
                class="w-full"
                @update:search-term="onAvsSearch"
              />
            </UFormField>
            <UFormField label="Elementary superintendent">
              <EntitySelect
                v-model="editElem"
                :items="elemItems"
                server-search
                :loading="elemPending"
                placeholder="Type a name to search…"
                class="w-full"
                @update:search-term="onElemSearch"
              />
            </UFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Year started">
                <UInput v-model.number="editYear" type="number" class="w-full" />
              </UFormField>
              <UFormField label="Address">
                <UInput v-model="editAddress" class="w-full" />
              </UFormField>
            </div>
            <UFormField label="Notes">
              <UTextarea v-model="editLocation" :rows="3" class="w-full" />
            </UFormField>
          </div>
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
