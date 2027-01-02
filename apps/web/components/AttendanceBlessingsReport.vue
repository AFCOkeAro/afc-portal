<script setup lang="ts">
import {
  ATTENDANCE_SPECIAL_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAM_LABELS,
  attendanceSpecialProgramLabel,
} from '@afc/shared'
import { formatInt } from '~/utils/format'

interface BlessingBreakdown {
  salvation: number
  sanctification: number
  baptism_holy_ghost: number
  healing: number
  reanointing: number
  other_count: number
}
interface BlessingReportRow {
  id: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  kind: string
  service_date: string
  special_program: string | null
  programme_label: string
  title: string | null
  approval_status: string
  blessings_updated_at: string | null
  breakdown: BlessingBreakdown
  total: number
}
interface BlessingsReportResponse {
  data: {
    rows: BlessingReportRow[]
    meta: {
      total: number
      totals: BlessingBreakdown & { total: number }
    }
    filters: Record<string, unknown>
  }
}

const api = useApi()
const permissions = usePermissions()
const canEdit = computed(() => permissions.can('attendance_sheets', 'update'))
const canApprove = computed(() => permissions.can('attendance_sheets', 'update'))
const pageScope = ref({ area: '', zone: '', branch: '' })
const dateFrom = ref('2024-01-01')
const dateTo = ref(new Date().toISOString().slice(0, 10))
const kind = ref('all')
const program = ref('all')
const query = computed(() => ({
  date_from: dateFrom.value,
  date_to: dateTo.value,
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
  ...(kind.value !== 'all' ? { kind: kind.value } : {}),
  ...(program.value !== 'all' ? { program: program.value } : {}),
}))
const { data, pending, error, refresh } = await useAsyncData(
  'attendance-blessings-report',
  () =>
    api.get<BlessingsReportResponse>('/api/reports/blessings', {
      query: query.value,
    }),
  { watch: [query] },
)
const rows = computed(() => data.value?.data.rows ?? [])
const totals = computed(
  () =>
    data.value?.data.meta.totals ?? {
      total: 0,
      salvation: 0,
      sanctification: 0,
      baptism_holy_ghost: 0,
      healing: 0,
      reanointing: 0,
      other_count: 0,
    },
)
const kindOptions = [
  { label: 'All services', value: 'all' },
  { label: 'Sunday services', value: 'sunday' },
  { label: 'Special programmes', value: 'special' },
  { label: 'Bible Study', value: 'bible_study' },
  { label: 'Conference centre', value: 'conference_centre' },
]
const programOptions = [
  { label: 'Any special programme', value: 'all' },
  ...ATTENDANCE_SPECIAL_PROGRAMS.map((value) => ({
    label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
    value,
  })),
]
function kindLabel(row: BlessingReportRow): string {
  if (row.kind === 'special') {
    return row.special_program
      ? attendanceSpecialProgramLabel(row.special_program)
      : 'Special programme'
  }
  if (row.kind === 'bible_study') return 'Bible Study'
  if (row.kind === 'conference_centre') return 'Conference centre'
  return 'Sunday service'
}
function formatDate(value: string): string {
  const date = new Date(`${value}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

const showEdit = ref(false)
const editRow = ref<BlessingReportRow | null>(null)
const editSaving = ref(false)
const editError = ref('')
const editForm = ref<Record<string, string>>({})
function openEdit(row: BlessingReportRow): void {
  editRow.value = row
  editError.value = ''
  editForm.value = {
    salvation: String(row.breakdown.salvation ?? 0),
    sanctification: String(row.breakdown.sanctification ?? 0),
    baptism_holy_ghost: String(row.breakdown.baptism_holy_ghost ?? 0),
    healing: String(row.breakdown.healing ?? 0),
    reanointing: String(row.breakdown.reanointing ?? 0),
    other_count: String(row.breakdown.other_count ?? 0),
  }
  showEdit.value = true
}
async function saveBlessings(): Promise<void> {
  if (!editRow.value) return
  editSaving.value = true
  editError.value = ''
  try {
    await api.patch(`/api/attendance/sheets/${editRow.value.id}/blessings`, {
      salvation: Number(editForm.value.salvation) || 0,
      sanctification: Number(editForm.value.sanctification) || 0,
      baptism_holy_ghost: Number(editForm.value.baptism_holy_ghost) || 0,
      healing: Number(editForm.value.healing) || 0,
      reanointing: Number(editForm.value.reanointing) || 0,
      other_count: Number(editForm.value.other_count) || 0,
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    editError.value =
      (cause as { message?: string }).message ?? 'Could not save blessings'
  } finally {
    editSaving.value = false
  }
}
async function approveRow(row: BlessingReportRow): Promise<void> {
  try {
    await api.post(`/api/attendance/sheets/${row.id}/approve`, {})
    await refresh()
  } catch (cause) {
    editError.value = (cause as { message?: string }).message ?? 'Could not approve sheet'
  }
}
</script>

<template>
  <div>
    <UCard class="mb-4">
      <PageFilterBar v-model:scope="pageScope" class="mb-3" />
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <UFormField label="From">
          <UInput v-model="dateFrom" type="date" class="w-full" />
        </UFormField>
        <UFormField label="To">
          <UInput v-model="dateTo" type="date" class="w-full" />
        </UFormField>
        <UFormField label="Service type">
          <USelect v-model="kind" :items="kindOptions" class="w-full" />
        </UFormField>
        <UFormField label="Special programme">
          <USelect v-model="program" :items="programOptions" class="w-full" />
        </UFormField>
      </div>
      <div class="mt-3 flex justify-end">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
      </div>
    </UCard>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not build the blessings report"
      :description="error.message"
    />

    <div
      v-if="pending && !data"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="data">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <ScoreCard label="Blessings" :value="formatInt(totals.total)" accent="violet" />
        <ScoreCard
          label="Salvation"
          :value="formatInt(totals.salvation)"
          accent="green"
        />
        <ScoreCard
          label="Sanctification"
          :value="formatInt(totals.sanctification)"
          accent="blue"
        />
        <ScoreCard
          label="Baptism Holy Ghost"
          :value="formatInt(totals.baptism_holy_ghost)"
          accent="teal"
        />
        <ScoreCard label="Healing" :value="formatInt(totals.healing)" accent="rose" />
        <ScoreCard
          label="Re-anointing"
          :value="formatInt(totals.reanointing)"
          accent="amber"
        />
        <ScoreCard
          label="Others"
          :value="formatInt(totals.other_count)"
          accent="neutral"
        />
        <ScoreCard
          label="Sheets"
          :value="formatInt(data.data.meta.total)"
          accent="blue"
        />
      </div>

      <UCard class="mt-4">
        <template #header>
          <div>
            <h2 class="text-sm font-semibold">Blessings by service date and programme</h2>
            <p class="text-xs text-gray-500">
              Blessings are edited from here or Past Attendance as a previous edit — not
              on the attendance capture form. Late edits without attendance or blessings
              need admin approval.
            </p>
          </div>
        </template>
        <EmptyState
          v-if="rows.length === 0"
          title="No attendance sheets in this range"
          description="Widen the dates, branch scope or programme filter."
        />
        <div v-else class="overflow-x-auto">
          <table v-table-standard class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-2 font-medium">Date</th>
                <th class="px-2 py-2 font-medium">Branch</th>
                <th class="px-2 py-2 font-medium">Service / programme</th>
                <th class="px-2 py-2 font-medium">Title / note</th>
                <th class="px-2 py-2 text-right font-medium">Salvation</th>
                <th class="px-2 py-2 text-right font-medium">Sanctification</th>
                <th class="px-2 py-2 text-right font-medium">Baptism HG</th>
                <th class="px-2 py-2 text-right font-medium">Healing</th>
                <th class="px-2 py-2 text-right font-medium">Re-anointing</th>
                <th class="px-2 py-2 text-right font-medium">Others</th>
                <th class="px-2 py-2 text-right font-medium">Total</th>
                <th class="px-2 py-2 font-medium">Status</th>
                <th v-if="canEdit || canApprove" class="px-2 py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in rows" :key="row.id">
                <td class="whitespace-nowrap px-2 py-2 text-xs">
                  {{ formatDate(row.service_date) }}
                </td>
                <td class="px-2 py-2">{{ row.branch_name || 'Area-wide' }}</td>
                <td class="px-2 py-2">{{ kindLabel(row) }}</td>
                <td class="px-2 py-2 text-xs">{{ row.title || '—' }}</td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.breakdown.salvation) }}
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.breakdown.sanctification) }}
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.breakdown.baptism_holy_ghost) }}
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.breakdown.healing) }}
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.breakdown.reanointing) }}
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.breakdown.other_count) }}
                </td>
                <td class="px-2 py-2 text-right font-semibold tabular-nums">
                  {{ formatInt(row.total) }}
                </td>
                <td class="px-2 py-2">
                  <UBadge
                    :color="row.approval_status === 'pending' ? 'warning' : 'success'"
                    variant="subtle"
                    size="xs"
                  >
                    {{
                      row.approval_status === 'pending' ? 'Pending approval' : 'Approved'
                    }}
                  </UBadge>
                </td>
                <td v-if="canEdit || canApprove" class="px-2 py-2">
                  <div class="flex flex-wrap gap-1">
                    <UButton
                      v-if="canEdit"
                      size="xs"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-pencil"
                      label="Edit blessings"
                      @click="openEdit(row)"
                    />
                    <UButton
                      v-if="canApprove && row.approval_status === 'pending'"
                      size="xs"
                      color="primary"
                      variant="outline"
                      label="Approve"
                      @click="approveRow(row)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>

    <UAlert
      v-if="editError"
      class="mt-4"
      color="error"
      variant="subtle"
      :description="editError"
    />

    <UModal :dismissible="false" v-model:open="showEdit" title="Edit blessings">
      <template #body>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <UFormField label="Salvation">
            <UInput v-model="editForm.salvation" type="number" min="0" class="w-full" />
          </UFormField>
          <UFormField label="Sanctification">
            <UInput
              v-model="editForm.sanctification"
              type="number"
              min="0"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Baptism of the Holy Ghost">
            <UInput
              v-model="editForm.baptism_holy_ghost"
              type="number"
              min="0"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Healing">
            <UInput v-model="editForm.healing" type="number" min="0" class="w-full" />
          </UFormField>
          <UFormField label="Re-anointing">
            <UInput v-model="editForm.reanointing" type="number" min="0" class="w-full" />
          </UFormField>
          <UFormField label="Others">
            <UInput v-model="editForm.other_count" type="number" min="0" class="w-full" />
          </UFormField>
        </div>
        <div class="mt-4 flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            label="Cancel"
            :disabled="editSaving"
            @click="showEdit = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save blessings"
            :loading="editSaving"
            @click="saveBlessings"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
