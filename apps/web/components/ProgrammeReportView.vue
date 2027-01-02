<script setup lang="ts">
import {
  ATTENDANCE_COST_BREAKDOWN_KEYS,
  ATTENDANCE_COST_BREAKDOWN_LABELS,
  ATTENDANCE_RETREAT_RALLY_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS,
  ATTENDANCE_SPECIAL_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAM_LABELS,
  specialProgrammeDateError,
} from '@afc/shared'
import { formatInt } from '~/utils/format'

interface ProgrammeReportRow {
  id: string
  service_date: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  programme: string
  special_program: string
  programme_label: string
  title: string | null
  source: string | null
  primary_person: string | null
  secondary_person: string | null
  primary_person_name: string | null
  secondary_person_name: string | null
  primary_name: string | null
  secondary_name: string | null
  linked_household: string | null
  linked_household_name: string | null
  feedback_template_id: string | null
  feedback_template_name: string | null
  services_count: number
  total_attendance: number
  male: number
  female: number
  children: number
  newcomers: number
  blessings_total: number
  cost_breakdown: Record<string, number>
  total_cost: number
  attendance_breakdown: Record<string, number>
  approval_status: string
  updated_at: string | null
}
interface ProgrammeReportResponse {
  filters: {
    date_from: string
    date_to: string
    branch: string | null
    zone: string | null
    area: string | null
    program: string
    search: string
    sort?: string
  }
  rows: ProgrammeReportRow[]
  meta: {
    total: number
    page: number
    limit: number
    totals: {
      programmes: number
      total_attendance: number
      male: number
      female: number
      children: number
      newcomers: number
      blessings_total: number
      total_cost: number
    }
    by_programme: Array<{
      programme: string
      label: string
      count: number
      total_attendance: number
      total_cost: number
      newcomers: number
      blessings_total: number
    }>
  }
}

withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })
const api = useApi()
const permissions = usePermissions()
const { personOptions, onPersonSearch } = usePersonSearch()
const editAreaMembers = ref<Array<{ id: string; name: string }>>([])
const editAreaMemberOptions = computed(() =>
  editAreaMembers.value.map((row: { id: string; name: string }) => ({
    label: row.name,
    value: row.id,
  })),
)
const canEditProgramme = computed(() => permissions.can('attendance_sheets', 'update'))
const pageScope = ref({ area: '', zone: '', branch: '' })
const dateFrom = ref('2024-01-01')
const dateTo = ref(new Date().toISOString().slice(0, 10))
const program = ref('all')
const sort = ref('date_desc')
const sortOptions = [
  { label: 'Newest first', value: 'date_desc' },
  { label: 'Oldest first', value: 'date_asc' },
  { label: 'Branch A–Z', value: 'branch_asc' },
  { label: 'Branch Z–A', value: 'branch_desc' },
  { label: 'Programme type', value: 'programme_asc' },
  { label: 'Attendance high–low', value: 'total_desc' },
  { label: 'Attendance low–high', value: 'total_asc' },
  { label: 'Cost high–low', value: 'cost_desc' },
  { label: 'Cost low–high', value: 'cost_asc' },
  { label: 'Title A–Z', value: 'title_asc' },
  { label: 'Recently updated', value: 'updated_desc' },
]
const programmeColumns: TableColumnDef<ProgrammeReportRow>[] = [
  { key: 'date', label: 'Date', value: (r) => r.service_date },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? 'Area-wide' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'programme', label: 'Programme', value: (r) => r.programme_label },
  {
    key: 'feedback',
    label: 'Feedback form',
    value: (r) => r.feedback_template_name ?? '',
  },
  { key: 'title', label: 'Topic / theme / names', value: (r) => r.title ?? '' },
  {
    key: 'people',
    label: 'People / household',
    value: (r) =>
      [
        r.primary_person_name || r.primary_name,
        r.secondary_person_name || r.secondary_name,
        r.linked_household_name,
      ]
        .filter(Boolean)
        .join(' · '),
  },
  { key: 'source', label: 'Source', value: (r) => r.source ?? '' },
  { key: 'services', label: 'Services', value: (r) => r.services_count },
  { key: 'total', label: 'Total', value: (r) => r.total_attendance },
  {
    key: 'teachers_secretaries',
    label: 'Teachers / Sec.',
    value: (r) => r.attendance_breakdown.teachers_secretaries ?? 0,
  },
  {
    key: 'adults',
    label: 'Adult',
    value: (r) => r.attendance_breakdown.adults ?? 0,
  },
  {
    key: 'intermediate',
    label: 'Intermediate',
    value: (r) => r.attendance_breakdown.intermediate ?? 0,
  },
  {
    key: 'children',
    label: 'Children',
    value: (r) => r.attendance_breakdown.children ?? r.children,
  },
  {
    key: 'visitors',
    label: 'Visitors',
    value: (r) => r.attendance_breakdown.visitors ?? 0,
  },
  { key: 'mf', label: 'M/F', value: (r) => `${r.male}/${r.female}` },
  { key: 'newcomers', label: 'Newcomers', value: (r) => r.newcomers },
  { key: 'blessings', label: 'Blessings', value: (r) => r.blessings_total },
  { key: 'feeding', label: 'Feeding', value: (r) => r.cost_breakdown.feeding ?? 0 },
  {
    key: 'transport',
    label: 'Transport',
    value: (r) => r.cost_breakdown.transport ?? 0,
  },
  {
    key: 'publicity',
    label: 'Publicity',
    value: (r) => r.cost_breakdown.publicity ?? 0,
  },
  { key: 'misc', label: 'Misc', value: (r) => r.cost_breakdown.misc ?? 0 },
  { key: 'total_cost', label: 'Total cost', value: (r) => r.total_cost },
  { key: 'updated', label: 'Updated', value: (r) => r.updated_at ?? '' },
  { key: 'action', label: 'Action', value: () => '' },
]
const { visibleKeys: programmeVisibleKeys, isVisible: programmeColumnVisible } =
  useColumnVisibility('attendance-programme-report', programmeColumns)
const searchInput = ref('')
const search = ref('')
const page = ref(1)
const limit = 50

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

const programmeOptions = computed(() => [
  { label: 'All special programmes', value: 'all' },
  ...[...ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS, ...ATTENDANCE_RETREAT_RALLY_PROGRAMS]
    .filter((value, index, arr) => arr.indexOf(value) === index)
    .map((value) => ({
      label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
      value,
    }))
    .sort((a, b) => a.label.localeCompare(b.label)),
])

const query = computed(() => ({
  date_from: dateFrom.value,
  date_to: dateTo.value,
  ...(program.value !== 'all' ? { program: program.value } : {}),
  ...(search.value ? { search: search.value } : {}),
  sort: sort.value,
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
  page: page.value,
  limit,
}))

watch([pageScope, dateFrom, dateTo, program, search, sort], () => {
  page.value = 1
})

const { data, pending, error, refresh } = await useAsyncData(
  'programme-report',
  () =>
    api.get<ProgrammeReportResponse>('/api/reports/programmes', {
      query: query.value,
    }),
  { watch: [query] },
)

const csvUrl = computed(() => {
  const params = new URLSearchParams(
    Object.fromEntries(
      Object.entries(query.value)
        .filter(([key]) => key !== 'page' && key !== 'limit')
        .map(([key, value]) => [key, String(value)]),
    ),
  )
  return `/api/reports/programmes.csv?${params.toString()}`
})

const totalPages = computed(() =>
  Math.max(1, Math.ceil((data.value?.meta.total ?? 0) / limit)),
)
function formatDate(value: string): string {
  if (!value) return '—'
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}
function formatCost(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}
function applyProgram(value: string): void {
  program.value = program.value === value ? 'all' : value
}

const showEdit = ref(false)
const editSaving = ref(false)
const editError = ref('')
const editNotice = ref('')
const editRow = ref<ProgrammeReportRow | null>(null)
const editForm = ref({
  service_date: '',
  special_program: 'easter_retreat',
  feedback_template_id: '',
  special_note: '',
  primary_person: '',
  secondary_person: '',
  primary_name: '',
  secondary_name: '',
  primary_not_member: false,
  secondary_not_member: false,
  mark_married: true,
  create_household: true,
  household_name: '',
  mark_deceased: true,
  cost_breakdown: Object.fromEntries(
    ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [key, '']),
  ) as Record<string, string>,
  total_cost: '',
})
const editCostTotal = computed(() =>
  ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
    (sum, key) => sum + (Number(editForm.value.cost_breakdown[key]) || 0),
    0,
  ),
)
const editIsWedding = computed(() => editForm.value.special_program === 'wedding')
const editIsFuneral = computed(() => editForm.value.special_program === 'funeral')
const editIsRetreatRally = computed(() =>
  (ATTENDANCE_RETREAT_RALLY_PROGRAMS as readonly string[]).includes(
    editForm.value.special_program,
  ),
)
const editDateError = computed(() =>
  specialProgrammeDateError(editForm.value.special_program, editForm.value.service_date),
)
const feedbackTemplates = ref<Array<{ id: string; name: string }>>([])
const editFeedbackOptions = computed(() => {
  const items = feedbackTemplates.value.map((template: { id: string; name: string }) => ({
    label: template.name,
    value: template.id,
  }))
  const currentId = editRow.value?.feedback_template_id
  if (
    currentId &&
    !items.some((item: { label: string; value: string }) => item.value === currentId)
  ) {
    items.unshift({
      label: editRow.value?.feedback_template_name ?? 'Attached feedback form',
      value: currentId,
    })
  }
  return items
})
async function loadFeedbackTemplates(): Promise<void> {
  try {
    const res = await api.get<{ data: Array<{ id: string; name: string }> }>(
      '/api/feedback-templates',
    )
    feedbackTemplates.value = (res.data ?? []).map(
      (row: { id: string; name: string }) => ({
        id: row.id,
        name: row.name,
      }),
    )
  } catch {
    feedbackTemplates.value = []
  }
}
onMounted(() => {
  if (canEditProgramme.value) void loadFeedbackTemplates()
})
const editPrimaryLabel = computed(() => {
  if (editIsWedding.value) return 'Groom / first person'
  if (editIsFuneral.value) return 'Name of the deceased'
  return 'Primary person'
})
const editSecondaryLabel = computed(() => {
  if (editIsWedding.value) return 'Bride / second person'
  if (editIsFuneral.value) return 'Family contact (optional)'
  return 'Second person (optional)'
})
const editPersonOptions = computed(() => {
  const items =
    editAreaMemberOptions.value.length > 0
      ? [...editAreaMemberOptions.value]
      : [...personOptions.value]
  const row = editRow.value
  const additions: Array<{ label: string; value: string }> = []
  if (row?.primary_person && !items.some((item) => item.value === row.primary_person)) {
    additions.push({
      label: row.primary_person_name ?? 'Linked primary person',
      value: row.primary_person,
    })
  }
  if (
    row?.secondary_person &&
    !items.some((item) => item.value === row.secondary_person)
  ) {
    additions.push({
      label: row.secondary_person_name ?? 'Linked secondary person',
      value: row.secondary_person,
    })
  }
  return [...additions, ...items]
})
async function openEdit(row: ProgrammeReportRow): Promise<void> {
  editRow.value = row
  editError.value = ''
  editNotice.value = ''
  editAreaMembers.value = []
  editForm.value = {
    service_date: row.service_date.slice(0, 10),
    special_program: row.special_program || 'easter_retreat',
    feedback_template_id: row.feedback_template_id ?? '',
    special_note: row.title ?? '',
    primary_person: row.primary_person ?? '',
    secondary_person: row.secondary_person ?? '',
    primary_name: row.primary_name ?? '',
    secondary_name: row.secondary_name ?? '',
    primary_not_member: !row.primary_person && Boolean(row.primary_name),
    secondary_not_member: !row.secondary_person && Boolean(row.secondary_name),
    mark_married: true,
    create_household: true,
    household_name: '',
    mark_deceased: true,
    cost_breakdown: Object.fromEntries(
      ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
        key,
        row.cost_breakdown?.[key] != null ? String(row.cost_breakdown[key]) : '',
      ]),
    ),
    total_cost: String(row.total_cost ?? 0),
  }
  showEdit.value = true
  if (row.branch) {
    try {
      const cat = await api.get<{
        data: {
          areaMembers?: Array<{ id: string; name: string }>
          members?: Array<{ id: string; name: string }>
        }
      }>('/api/attendance/sheets/catalogues', { query: { branch: row.branch } })
      editAreaMembers.value =
        cat.data?.areaMembers && cat.data.areaMembers.length > 0
          ? cat.data.areaMembers
          : (cat.data?.members ?? [])
    } catch {
      editAreaMembers.value = []
    }
  }
}
async function saveEdit(): Promise<void> {
  if (!editRow.value) return
  editSaving.value = true
  editError.value = ''
  editNotice.value = ''
  try {
    if (editDateError.value) throw new Error(editDateError.value)
    if (editIsRetreatRally.value) {
      if (editCostTotal.value <= 0) {
        throw new Error(
          'Enter the full financial cost breakdown (Feeding, Transport, Publicity and Misc) for Retreats and Rally',
        )
      }
      if (!editForm.value.feedback_template_id) {
        throw new Error('Attach a feedback form template for this Retreat/Rally')
      }
    }
    const payload: Record<string, unknown> = {
      service_date: editForm.value.service_date,
      special_program: editForm.value.special_program,
      special_note: editForm.value.special_note.trim() || null,
      feedback_template_id: editForm.value.feedback_template_id || null,
      cost_breakdown: Object.fromEntries(
        ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
          key,
          Number(editForm.value.cost_breakdown[key]) || 0,
        ]),
      ),
      total_cost: Number(editForm.value.total_cost) || editCostTotal.value,
    }
    if (editIsWedding.value || editIsFuneral.value) {
      Object.assign(payload, {
        primary_person: editForm.value.primary_not_member
          ? null
          : editForm.value.primary_person || null,
        secondary_person: editForm.value.secondary_not_member
          ? null
          : editForm.value.secondary_person || null,
        primary_name: editForm.value.primary_not_member
          ? editForm.value.primary_name.trim() || null
          : null,
        secondary_name: editForm.value.secondary_not_member
          ? editForm.value.secondary_name.trim() || null
          : null,
        mark_married: editIsWedding.value && editForm.value.mark_married,
        create_household: editIsWedding.value && editForm.value.create_household,
        household_name: editForm.value.household_name.trim() || null,
        mark_deceased: editIsFuneral.value && editForm.value.mark_deceased,
      })
    }
    const response = await api.patch<{
      meta?: { household_action?: string | null; household_id?: string | null }
    }>(`/api/reports/programmes/${editRow.value.id}`, payload)
    const meta = response?.meta
    const householdText = meta?.household_id
      ? ` Household ${meta.household_action ?? 'saved'}.`
      : ''
    showEdit.value = false
    editNotice.value = `Special programme updated.${householdText}`
    await refresh()
  } catch (cause) {
    editError.value =
      (cause as { message?: string }).message ?? 'Could not save programme changes'
  } finally {
    editSaving.value = false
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
        <UFormField label="Programme type">
          <EntitySelect v-model="program" :items="programmeOptions" class="w-full" />
        </UFormField>
        <UFormField label="Search">
          <UInput
            v-model="searchInput"
            icon="i-lucide-search"
            placeholder="Branch, zone, title or source…"
            class="w-full"
            aria-label="Search programme report"
          />
        </UFormField>
      </div>
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          :to="csvUrl"
          target="_blank"
          rel="noopener"
        />
        <div class="flex flex-wrap items-center gap-2">
          <USelect
            v-model="sort"
            :items="sortOptions"
            class="w-52"
            aria-label="Sort special programmes"
          />
          <ColumnVisibilityMenu
            v-model="programmeVisibleKeys"
            :columns="programmeColumns"
          />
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
      </div>
    </UCard>

    <UAlert
      v-if="editNotice"
      class="mb-4"
      color="success"
      variant="subtle"
      :title="editNotice"
    />
    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not build the programme report"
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
        <ScoreCard
          label="Programmes"
          :value="formatInt(data.meta.totals.programmes)"
          accent="blue"
        />
        <ScoreCard
          label="Total attendance"
          :value="formatInt(data.meta.totals.total_attendance)"
          accent="green"
        />
        <ScoreCard label="Male" :value="formatInt(data.meta.totals.male)" accent="blue" />
        <ScoreCard
          label="Female"
          :value="formatInt(data.meta.totals.female)"
          accent="rose"
        />
        <ScoreCard
          label="Children"
          :value="formatInt(data.meta.totals.children)"
          accent="amber"
        />
        <ScoreCard
          label="Newcomers"
          :value="formatInt(data.meta.totals.newcomers)"
          accent="teal"
        />
        <ScoreCard
          label="Blessings"
          :value="formatInt(data.meta.totals.blessings_total)"
          accent="violet"
        />
        <ScoreCard
          label="Total cost"
          :value="formatCost(data.meta.totals.total_cost)"
          accent="amber"
        />
      </div>

      <UCard v-if="data.meta.by_programme.length > 0" class="mt-4">
        <template #header>
          <div>
            <h2 class="text-sm font-semibold">Breakdown by programme</h2>
            <p class="text-xs text-gray-500">
              Click a programme to filter the actual list below to that programme.
            </p>
          </div>
        </template>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-for="item in data.meta.by_programme"
            :key="item.programme"
            size="xs"
            :color="program === item.programme ? 'primary' : 'neutral'"
            :variant="program === item.programme ? 'solid' : 'subtle'"
            :label="`${item.label} · ${item.count} · ${formatInt(item.total_attendance)} att · ${formatInt(item.newcomers)} new · ${formatInt(item.blessings_total)} blessings · cost ${formatCost(item.total_cost)}`"
            :aria-pressed="program === item.programme"
            @click="applyProgram(item.programme)"
          />
        </div>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">
              Special programmes ({{ formatInt(data.meta.total) }})
              <span v-if="program !== 'all'" class="font-normal text-gray-500">
                · {{ ATTENDANCE_SPECIAL_PROGRAM_LABELS[program] ?? program }}
              </span>
            </h2>
            <div v-if="totalPages > 1" class="flex items-center gap-2 text-xs">
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                label="Previous"
                :disabled="page <= 1"
                @click="page -= 1"
              />
              <span class="text-gray-500">{{ page }} / {{ totalPages }}</span>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                label="Next"
                :disabled="page >= totalPages"
                @click="page += 1"
              />
            </div>
          </div>
        </template>

        <EmptyState
          v-if="data.rows.length === 0"
          title="No special programmes in this range"
          description="Special programme sheets recorded under Record → Retreats and Rally will appear here with dates, attendance breakdown, blessings and total cost."
        />
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="programmeColumnVisible('date')" class="px-2 py-2 font-medium">
                  Date
                </th>
                <th v-if="programmeColumnVisible('branch')" class="px-2 py-2 font-medium">
                  Branch
                </th>
                <th v-if="programmeColumnVisible('zone')" class="px-2 py-2 font-medium">
                  Zone
                </th>
                <th
                  v-if="programmeColumnVisible('programme')"
                  class="px-2 py-2 font-medium"
                >
                  Programme
                </th>
                <th v-if="programmeColumnVisible('title')" class="px-2 py-2 font-medium">
                  Topic / theme / names
                </th>
                <th
                  v-if="programmeColumnVisible('feedback')"
                  class="px-2 py-2 font-medium"
                >
                  Feedback form
                </th>
                <th v-if="programmeColumnVisible('people')" class="px-2 py-2 font-medium">
                  People / household
                </th>
                <th v-if="programmeColumnVisible('source')" class="px-2 py-2 font-medium">
                  Source
                </th>
                <th
                  v-if="programmeColumnVisible('services')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Services
                </th>
                <th
                  v-if="programmeColumnVisible('total')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Total
                </th>
                <th
                  v-if="programmeColumnVisible('teachers_secretaries')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Teachers / Sec.
                </th>
                <th
                  v-if="programmeColumnVisible('adults')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Adult
                </th>
                <th
                  v-if="programmeColumnVisible('intermediate')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Intermediate
                </th>
                <th
                  v-if="programmeColumnVisible('children')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Children
                </th>
                <th
                  v-if="programmeColumnVisible('visitors')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Visitors
                </th>
                <th
                  v-if="programmeColumnVisible('mf')"
                  class="px-2 py-2 text-right font-medium"
                >
                  M/F
                </th>
                <th
                  v-if="programmeColumnVisible('newcomers')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Newcomers
                </th>
                <th
                  v-if="programmeColumnVisible('blessings')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Blessings
                </th>
                <th
                  v-if="programmeColumnVisible('feeding')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Feeding
                </th>
                <th
                  v-if="programmeColumnVisible('transport')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Transport
                </th>
                <th
                  v-if="programmeColumnVisible('publicity')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Publicity
                </th>
                <th
                  v-if="programmeColumnVisible('misc')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Misc
                </th>
                <th
                  v-if="programmeColumnVisible('total_cost')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Total cost
                </th>
                <th
                  v-if="programmeColumnVisible('updated')"
                  class="px-2 py-2 text-right font-medium"
                >
                  Updated
                </th>
                <th
                  v-if="canEditProgramme && programmeColumnVisible('action')"
                  class="px-2 py-2 font-medium"
                >
                  Action
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in data.rows" :key="row.id">
                <td
                  v-if="programmeColumnVisible('date')"
                  class="whitespace-nowrap px-2 py-2.5 align-top text-xs text-gray-500"
                >
                  {{ formatDate(row.service_date) }}
                </td>
                <td v-if="programmeColumnVisible('branch')" class="px-2 py-2.5 align-top">
                  {{ row.branch_name || 'Area-wide' }}
                </td>
                <td
                  v-if="programmeColumnVisible('zone')"
                  class="px-2 py-2.5 align-top text-xs text-gray-500"
                >
                  {{ row.zone_name || '—' }}
                </td>
                <td
                  v-if="programmeColumnVisible('programme')"
                  class="px-2 py-2.5 align-top"
                >
                  <UBadge color="primary" variant="subtle" size="xs">
                    {{ row.programme_label }}
                  </UBadge>
                  <UBadge
                    v-if="row.approval_status === 'pending'"
                    color="warning"
                    variant="subtle"
                    size="xs"
                    class="ml-1"
                  >
                    Pending approval
                  </UBadge>
                </td>
                <td
                  v-if="programmeColumnVisible('title')"
                  class="px-2 py-2.5 align-top text-xs"
                >
                  {{ row.title || '—' }}
                </td>
                <td
                  v-if="programmeColumnVisible('feedback')"
                  class="px-2 py-2.5 align-top text-xs"
                >
                  {{ row.feedback_template_name || '—' }}
                </td>
                <td
                  v-if="programmeColumnVisible('people')"
                  class="px-2 py-2.5 align-top text-xs"
                >
                  <div v-if="row.primary_person_name || row.primary_name">
                    {{ row.primary_person_name || row.primary_name }}
                  </div>
                  <div v-if="row.secondary_person_name || row.secondary_name">
                    {{ row.secondary_person_name || row.secondary_name }}
                  </div>
                  <div v-if="row.linked_household_name" class="text-gray-500">
                    Household: {{ row.linked_household_name }}
                  </div>
                  <span
                    v-if="
                      !row.primary_person_name &&
                      !row.primary_name &&
                      !row.secondary_person_name &&
                      !row.secondary_name
                    "
                    class="text-gray-400"
                    >—</span
                  >
                </td>
                <td
                  v-if="programmeColumnVisible('source')"
                  class="px-2 py-2.5 align-top text-xs text-gray-500"
                >
                  {{ row.source || '—' }}
                </td>
                <td
                  v-if="programmeColumnVisible('services')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.services_count) }}
                </td>
                <td
                  v-if="programmeColumnVisible('total')"
                  class="px-2 py-2.5 text-right align-top font-semibold tabular-nums"
                >
                  {{ formatInt(row.total_attendance) }}
                </td>
                <td
                  v-if="programmeColumnVisible('teachers_secretaries')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.attendance_breakdown.teachers_secretaries ?? 0) }}
                </td>
                <td
                  v-if="programmeColumnVisible('adults')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.attendance_breakdown.adults ?? 0) }}
                </td>
                <td
                  v-if="programmeColumnVisible('intermediate')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.attendance_breakdown.intermediate ?? 0) }}
                </td>
                <td
                  v-if="programmeColumnVisible('children')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.attendance_breakdown.children ?? row.children) }}
                </td>
                <td
                  v-if="programmeColumnVisible('visitors')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.attendance_breakdown.visitors ?? 0) }}
                </td>
                <td
                  v-if="programmeColumnVisible('mf')"
                  class="px-2 py-2.5 text-right align-top text-xs tabular-nums"
                >
                  {{ formatInt(row.male) }}/{{ formatInt(row.female) }}
                </td>
                <td
                  v-if="programmeColumnVisible('newcomers')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.newcomers) }}
                </td>
                <td
                  v-if="programmeColumnVisible('blessings')"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatInt(row.blessings_total) }}
                </td>
                <td
                  v-for="key in ATTENDANCE_COST_BREAKDOWN_KEYS"
                  v-show="programmeColumnVisible(key)"
                  :key="key"
                  class="px-2 py-2.5 text-right align-top tabular-nums"
                >
                  {{ formatCost(row.cost_breakdown[key] ?? 0) }}
                </td>
                <td
                  v-if="programmeColumnVisible('total_cost')"
                  class="px-2 py-2.5 text-right align-top font-semibold tabular-nums"
                >
                  {{ formatCost(row.total_cost) }}
                </td>
                <td
                  v-if="programmeColumnVisible('updated')"
                  class="whitespace-nowrap px-2 py-2.5 align-top text-xs text-gray-500"
                >
                  {{ row.updated_at ? row.updated_at.slice(0, 10) : '—' }}
                </td>
                <td
                  v-if="canEditProgramme && programmeColumnVisible('action')"
                  class="px-2 py-2.5 align-top"
                >
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Edit"
                    :aria-label="`Edit programme ${row.programme_label} for ${row.branch_name ?? 'area'}`"
                    @click="openEdit(row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>

    <UModal :dismissible="false" v-model:open="showEdit" title="Edit special programme">
      <template #body>
        <div class="grid gap-3">
          <UAlert
            v-if="editError"
            color="error"
            variant="subtle"
            :description="editError"
          />
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Programme date" required>
              <UInput v-model="editForm.service_date" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Programme type" required>
              <USelect
                v-model="editForm.special_program"
                :items="
                  ATTENDANCE_SPECIAL_PROGRAMS.map((value: string) => ({
                    label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
                    value,
                  })).sort(
                    (
                      a: { label: string; value: string },
                      b: { label: string; value: string },
                    ) => a.label.localeCompare(b.label),
                  )
                "
                class="w-full"
              />
            </UFormField>
          </div>
          <UAlert
            v-if="editDateError"
            color="warning"
            variant="subtle"
            :description="editDateError"
          />
          <UFormField v-if="editIsRetreatRally" label="Feedback form template" required>
            <USelect
              v-model="editForm.feedback_template_id"
              :items="editFeedbackOptions"
              placeholder="Choose feedback template"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Topic / theme / names"
            hint="Topic or theme, or the names of the people getting married or the name of the deceased"
          >
            <UInput
              v-model="editForm.special_note"
              class="w-full"
              placeholder="e.g. Christmas Service 2026 / Ade & Bisi / Late Chief John"
            />
          </UFormField>
          <div v-if="editIsWedding || editIsFuneral" class="grid gap-3 sm:grid-cols-2">
            <div>
              <div class="mb-1 flex items-center justify-between gap-2">
                <span class="text-xs font-medium">{{ editPrimaryLabel }}</span>
                <label class="flex items-center gap-1 text-xs">
                  <UCheckbox
                    v-model="editForm.primary_not_member"
                    @update:model-value="
                      (v: boolean | 'indeterminate') => {
                        editForm.primary_not_member = v === true
                        editForm.primary_person = ''
                      }
                    "
                  />
                  Not a member
                </label>
              </div>
              <EntitySelect
                v-if="!editForm.primary_not_member"
                v-model="editForm.primary_person"
                :items="editPersonOptions"
                placeholder="Select from People"
                class="w-full"
                @update:search-term="onPersonSearch"
              />
              <UInput
                v-else
                v-model="editForm.primary_name"
                class="w-full"
                placeholder="Type the full name"
                aria-label="Primary person name"
              />
            </div>
            <div>
              <div class="mb-1 flex items-center justify-between gap-2">
                <span class="text-xs font-medium">{{ editSecondaryLabel }}</span>
                <label class="flex items-center gap-1 text-xs">
                  <UCheckbox
                    v-model="editForm.secondary_not_member"
                    @update:model-value="
                      (v: boolean | 'indeterminate') => {
                        editForm.secondary_not_member = v === true
                        editForm.secondary_person = ''
                      }
                    "
                  />
                  Not a member
                </label>
              </div>
              <EntitySelect
                v-if="!editForm.secondary_not_member"
                v-model="editForm.secondary_person"
                :items="editPersonOptions"
                placeholder="Select from People"
                class="w-full"
                @update:search-term="onPersonSearch"
              />
              <UInput
                v-else
                v-model="editForm.secondary_name"
                class="w-full"
                placeholder="Type the full name"
                aria-label="Secondary person name"
              />
            </div>
          </div>
          <div
            v-if="editIsWedding"
            class="grid gap-2 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
          >
            <label class="flex items-center gap-2">
              <UCheckbox v-model="editForm.mark_married" />
              Mark linked people as married
            </label>
            <label class="flex items-center gap-2">
              <UCheckbox v-model="editForm.create_household" />
              Create / update household for the married couple
            </label>
            <UFormField
              v-if="editForm.create_household"
              label="Household name (optional)"
            >
              <UInput
                v-model="editForm.household_name"
                class="w-full"
                placeholder="Defaults to the couple’s names"
              />
            </UFormField>
            <p v-if="editRow?.linked_household_name" class="text-xs text-gray-500">
              Current household: {{ editRow.linked_household_name }}
            </p>
          </div>
          <div
            v-if="editIsFuneral"
            class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
          >
            <label class="flex items-center gap-2">
              <UCheckbox v-model="editForm.mark_deceased" />
              Mark linked deceased person as deceased
            </label>
          </div>
          <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
            {{
              editIsRetreatRally
                ? 'Retreats / Rally expenses (required)'
                : 'Programme expenses'
            }}
          </p>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <UFormField
              v-for="key in ATTENDANCE_COST_BREAKDOWN_KEYS"
              :key="key"
              :label="ATTENDANCE_COST_BREAKDOWN_LABELS[key] ?? key"
            >
              <UInput
                v-model="editForm.cost_breakdown[key]"
                type="number"
                min="0"
                step="0.01"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Total cost">
              <UInput
                v-model="editForm.total_cost"
                type="number"
                min="0"
                step="0.01"
                class="w-full"
                :placeholder="String(editCostTotal)"
              />
            </UFormField>
          </div>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="outline"
              label="Cancel"
              :disabled="editSaving"
              @click="showEdit = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save changes"
              :loading="editSaving"
              @click="saveEdit"
            />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
