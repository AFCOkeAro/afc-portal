<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Branch churches quarterly reports (Dec 2026, migration 0203).
 *
 * One report per branch and quarter. All report content fields are optional —
 * branch and quarter only identify the row. Submission checks show every
 * branch as submitted, draft or not started for the selected quarter, with a
 * branch-by-quarter heatmap and the standard table controls.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()

interface BranchOption {
  id: string
  name: string
  zone: string | null
  zone_name: string | null
  area_name: string | null
}
interface ReportRow {
  id: string
  branch: string
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  area_name: string | null
  quarter: string
  worship_activities: string | null
  special_programs: string | null
  outreach_evangelism: string | null
  welfare_followup: string | null
  member_care: string | null
  infrastructure_status: string | null
  ongoing_projects: string | null
  recent_projects: string | null
  challenges: string | null
  next_quarter_plan: string | null
  testimony: string | null
  other_notes: string | null
  status: string
  submitted_at: string | null
  updated_at: string | null
}
interface ReportsMeta {
  total: number
  branches: BranchOption[]
  current_quarter: string
  can_submit: boolean
  reporter?: { name: string; phone: string | null }
}

function currentQuarterValue(): string {
  const now = new Date()
  return `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`
}

const { data, pending, error, refresh } = await useAsyncData(
  'church-quarterly-reports',
  () =>
    api.get<{ data: ReportRow[]; meta: ReportsMeta }>('/api/church-quarterly-reports'),
)
const rows = computed<ReportRow[]>(() => data.value?.data ?? [])
const meta = computed<ReportsMeta | null>(() => data.value?.meta ?? null)
const branches = computed<BranchOption[]>(() => meta.value?.branches ?? [])
const canSubmit = computed(() => meta.value?.can_submit === true)
const currentQuarter = computed(
  () => meta.value?.current_quarter ?? currentQuarterValue(),
)

function quarterLabel(value: string): string {
  if (!/^\d{4}-Q[1-4]$/.test(value)) return value || '—'
  return `Q${value.slice(-1)} ${value.slice(0, 4)}`
}
function formatDateTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
function statusColor(status: string): 'success' | 'warning' | 'info' | 'neutral' {
  if (status === 'submitted' || status === 'reviewed') return 'success'
  if (status === 'draft') return 'warning'
  return 'neutral'
}

const quarterFilter = ref(currentQuarterValue())
const branchFilter = ref('all')
const statusFilter = ref('all')
const search = ref('')
const onlyPending = ref(false)

const quarterOptions = computed(() => {
  const quarters = [
    ...new Set(
      [currentQuarter.value, ...rows.value.map((row: ReportRow) => row.quarter)].filter(
        Boolean,
      ),
    ),
  ].sort((a, b) => b.localeCompare(a))
  return [
    { label: 'All quarters', value: 'all' },
    ...quarters.map((quarter) => ({ label: quarterLabel(quarter), value: quarter })),
  ]
})
const formQuarterOptions = computed(() => {
  const year = Number(currentQuarter.value.slice(0, 4)) || new Date().getFullYear()
  const base = [year, year - 1].flatMap((y) => [1, 2, 3, 4].map((q) => `${y}-Q${q}`))
  return [
    ...new Set(
      [
        currentQuarter.value,
        ...rows.value.map((row: ReportRow) => row.quarter),
        ...base,
      ].filter(Boolean),
    ),
  ]
    .sort((a, b) => b.localeCompare(a))
    .map((quarter) => ({ label: quarterLabel(quarter), value: quarter }))
})
const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...branches.value.map((branch: BranchOption) => ({
    label: `${branch.name}${branch.zone_name ? ` · ${branch.zone_name}` : ''}`,
    value: branch.id,
  })),
])
const branchSelectItems = computed(() =>
  branches.value.map((branch: BranchOption) => ({
    label: `${branch.name}${branch.zone_name ? ` · ${branch.zone_name}` : ''}`,
    value: branch.id,
  })),
)
const statusOptions = [
  { label: 'Any status', value: 'all' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Draft', value: 'draft' },
  { label: 'Reviewed', value: 'reviewed' },
]
const checkQuarter = computed(() =>
  quarterFilter.value === 'all' ? currentQuarter.value : quarterFilter.value,
)

const filtered = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return rows.value.filter((row: ReportRow) => {
    if (quarterFilter.value !== 'all' && row.quarter !== quarterFilter.value) return false
    if (branchFilter.value !== 'all' && row.branch !== branchFilter.value) return false
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    if (!needle) return true
    return [
      row.quarter,
      quarterLabel(row.quarter),
      row.branch_name,
      row.zone_name,
      row.status,
      row.worship_activities,
      row.special_programs,
      row.outreach_evangelism,
      row.welfare_followup,
      row.member_care,
      row.infrastructure_status,
      row.ongoing_projects,
      row.recent_projects,
      row.challenges,
      row.next_quarter_plan,
      row.testimony,
      row.other_notes,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle))
  })
})

const reportByBranchQuarter = computed(() => {
  const map = new Map<string, ReportRow>()
  for (const row of rows.value) map.set(`${row.branch}:${row.quarter}`, row)
  return map
})
function reportFor(branchId: string, quarter: string): ReportRow | undefined {
  return reportByBranchQuarter.value.get(`${branchId}:${quarter}`)
}

const branchChecks = computed<
  Array<{ branch: BranchOption; report: ReportRow | undefined; status: string }>
>(() =>
  branches.value.map((branch: BranchOption) => {
    const report = reportFor(branch.id, checkQuarter.value)
    return {
      branch,
      report,
      status: report?.status ?? 'missing',
    }
  }),
)
const visibleChecks = computed(() =>
  onlyPending.value
    ? branchChecks.value.filter((item: { status: string }) => item.status !== 'submitted')
    : branchChecks.value,
)
const stats = computed(() => {
  const checks = branchChecks.value
  return {
    branches: checks.length,
    submitted: checks.filter((item: { status: string }) => item.status === 'submitted')
      .length,
    drafts: checks.filter((item: { status: string }) => item.status === 'draft').length,
    missing: checks.filter((item: { status: string }) => item.status === 'missing')
      .length,
  }
})

const chartQuarters = computed(() => {
  const values = [
    ...new Set(
      [
        currentQuarter.value,
        checkQuarter.value,
        ...rows.value.map((row: ReportRow) => row.quarter),
      ].filter(Boolean),
    ),
  ]
  return values.sort()
})
const chartBranches = computed(() =>
  [...branches.value].sort(
    (a, b) =>
      String(a.zone_name ?? '').localeCompare(String(b.zone_name ?? '')) ||
      a.name.localeCompare(b.name),
  ),
)
function chartCellClass(report: ReportRow | undefined): string {
  if (!report) {
    return 'border-gray-200 bg-gray-50 text-gray-300 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-600'
  }
  if (report.status === 'draft') {
    return 'border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
  }
  return 'border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
}
function chartCellLabel(report: ReportRow | undefined): string {
  if (!report) return 'Not started'
  return report.status === 'draft' ? 'Draft' : 'Submitted'
}
function focusCell(branchId: string, quarter: string): void {
  quarterFilter.value = quarter
  branchFilter.value = branchId
}

/** Standard table controls (AGENTS.md): sortable headers via the global table
 *  sort plugin, filters, per-user column visibility and filtered CSV export. */
const reportColumns: TableColumnDef<ReportRow>[] = [
  { key: 'quarter', label: 'Quarter', value: (r) => quarterLabel(r.quarter) },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
  {
    key: 'updated_at',
    label: 'Last updated',
    value: (r) => formatDateTime(r.updated_at),
  },
  {
    key: 'submitted_at',
    label: 'Submitted at',
    defaultVisible: false,
    value: (r) => formatDateTime(r.submitted_at),
  },
  {
    key: 'worship',
    label: 'Worship & special programmes',
    defaultVisible: false,
    value: (r) => [r.worship_activities, r.special_programs].filter(Boolean).join(' · '),
  },
  {
    key: 'outreach',
    label: 'Outreach & evangelism',
    defaultVisible: false,
    value: (r) => r.outreach_evangelism ?? '',
  },
  {
    key: 'welfare',
    label: 'Welfare, follow-up & member care',
    defaultVisible: false,
    value: (r) => [r.welfare_followup, r.member_care].filter(Boolean).join(' · '),
  },
  {
    key: 'infrastructure',
    label: 'Infrastructure & projects',
    defaultVisible: false,
    value: (r) =>
      [r.infrastructure_status, r.ongoing_projects, r.recent_projects]
        .filter(Boolean)
        .join(' · '),
  },
  {
    key: 'challenges',
    label: 'Challenges',
    defaultVisible: false,
    value: (r) => r.challenges ?? '',
  },
  {
    key: 'plan',
    label: 'Next quarterly plan',
    defaultVisible: false,
    value: (r) => r.next_quarter_plan ?? '',
  },
  {
    key: 'testimony',
    label: 'Testimony',
    defaultVisible: false,
    value: (r) => r.testimony ?? '',
  },
  {
    key: 'other',
    label: 'Other notes',
    defaultVisible: false,
    value: (r) => r.other_notes ?? '',
  },
]
const { visibleKeys: reportVisibleKeys, orderedVisibleColumns: visibleReportColumns } =
  useColumnVisibility('church-quarterly-reports', reportColumns)

function cellText(column: TableColumnDef<ReportRow>, row: ReportRow): string {
  if (column.key === 'quarter') return quarterLabel(row.quarter)
  if (column.key === 'branch') return row.branch_name ?? '—'
  if (column.key === 'zone') return row.zone_name ?? '—'
  if (column.key === 'updated_at') return formatDateTime(row.updated_at)
  if (column.key === 'submitted_at') return formatDateTime(row.submitted_at)
  const value = column.value?.(row)
  return value === null || value === undefined || value === '' ? '—' : String(value)
}

function exportReportsCsv(): void {
  const columns: TableColumnDef<ReportRow>[] = visibleReportColumns.value
  downloadCsv(
    `church-quarterly-reports-${new Date().toISOString().slice(0, 10)}.csv`,
    columns.map((column) => column.label),
    filtered.value.map((row: ReportRow) =>
      columns.map((column: TableColumnDef<ReportRow>) => cellText(column, row)),
    ),
  )
}

const publicLink = computed(
  () =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/church-quarterly-report`,
)
const publicLinkCopied = ref(false)
async function copyPublicLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(publicLink.value)
    publicLinkCopied.value = true
    setTimeout(() => {
      publicLinkCopied.value = false
    }, 2500)
  } catch {
    // The link is visible on the page for manual copy.
  }
}

const photosReport = ref<ReportRow | null>(null)
const showPhotos = computed({
  get: () => photosReport.value !== null,
  set: (open: boolean) => {
    if (!open) photosReport.value = null
  },
})

const showForm = ref(false)
const editing = ref<ReportRow | null>(null)
const saving = ref(false)
const savingStatus = ref<'draft' | 'submitted' | null>(null)
const formError = ref('')

interface ReportForm {
  branch: string
  quarter: string
  worship_activities: string
  special_programs: string
  outreach_evangelism: string
  welfare_followup: string
  member_care: string
  infrastructure_status: string
  ongoing_projects: string
  recent_projects: string
  challenges: string
  next_quarter_plan: string
  testimony: string
  other_notes: string
}
const form = reactive<ReportForm>({
  branch: '',
  quarter: currentQuarterValue(),
  worship_activities: '',
  special_programs: '',
  outreach_evangelism: '',
  welfare_followup: '',
  member_care: '',
  infrastructure_status: '',
  ongoing_projects: '',
  recent_projects: '',
  challenges: '',
  next_quarter_plan: '',
  testimony: '',
  other_notes: '',
})

function resetForm(branchId: string, quarter: string): void {
  Object.assign(form, {
    branch: branchId,
    quarter,
    worship_activities: '',
    special_programs: '',
    outreach_evangelism: '',
    welfare_followup: '',
    member_care: '',
    infrastructure_status: '',
    ongoing_projects: '',
    recent_projects: '',
    challenges: '',
    next_quarter_plan: '',
    testimony: '',
    other_notes: '',
  })
}

function openCreate(branchId?: string, quarter?: string): void {
  if (!canSubmit.value) return
  editing.value = null
  formError.value = ''
  copyNotice.value = ''
  const defaultBranch =
    branchId ||
    (branchFilter.value !== 'all'
      ? branchFilter.value
      : branches.value.length === 1
        ? branches.value[0]!.id
        : '')
  resetForm(
    defaultBranch,
    quarter || (quarterFilter.value === 'all' ? checkQuarter.value : quarterFilter.value),
  )
  showForm.value = true
}

function openEdit(row: ReportRow): void {
  if (!canSubmit.value) return
  editing.value = row
  formError.value = ''
  copyNotice.value = ''
  Object.assign(form, {
    branch: row.branch,
    quarter: row.quarter,
    worship_activities: row.worship_activities ?? '',
    special_programs: row.special_programs ?? '',
    outreach_evangelism: row.outreach_evangelism ?? '',
    welfare_followup: row.welfare_followup ?? '',
    member_care: row.member_care ?? '',
    infrastructure_status: row.infrastructure_status ?? '',
    ongoing_projects: row.ongoing_projects ?? '',
    recent_projects: row.recent_projects ?? '',
    challenges: row.challenges ?? '',
    next_quarter_plan: row.next_quarter_plan ?? '',
    testimony: row.testimony ?? '',
    other_notes: row.other_notes ?? '',
  })
  showForm.value = true
}

const copyNotice = ref('')

function previousQuarterKey(value: string): string {
  const match = /^(\d{4})-Q([1-4])$/.exec(value)
  if (!match) return ''
  const year = Number(match[1])
  const quarter = Number(match[2])
  return quarter === 1 ? `${year - 1}-Q4` : `${year}-Q${quarter - 1}`
}

const previousQuarter = computed(() => previousQuarterKey(form.quarter))
const previousQuarterReport = computed<ReportRow | undefined>(() => {
  if (!form.branch || !previousQuarter.value) return undefined
  return reportFor(form.branch, previousQuarter.value)
})

function copyPreviousQuarter(): void {
  const previous = previousQuarterReport.value
  if (!previous) {
    formError.value = `No saved report found for ${quarterLabel(previousQuarter.value || 'the previous quarter')}.`
    return
  }
  formError.value = ''
  Object.assign(form, {
    worship_activities: previous.worship_activities ?? '',
    special_programs: previous.special_programs ?? '',
    outreach_evangelism: previous.outreach_evangelism ?? '',
    welfare_followup: previous.welfare_followup ?? '',
    member_care: previous.member_care ?? '',
    infrastructure_status: previous.infrastructure_status ?? '',
    ongoing_projects: previous.ongoing_projects ?? '',
    recent_projects: previous.recent_projects ?? '',
    challenges: previous.challenges ?? '',
    next_quarter_plan: previous.next_quarter_plan ?? '',
    testimony: previous.testimony ?? '',
    other_notes: previous.other_notes ?? '',
  })
  copyNotice.value = `Copied fields from ${quarterLabel(previous.quarter)}. Update anything that changed.`
}

function startForBranch(branchId: string): void {
  const existing = reportFor(branchId, checkQuarter.value)
  if (existing) openEdit(existing)
  else openCreate(branchId, checkQuarter.value)
}

async function save(status: 'draft' | 'submitted'): Promise<void> {
  formError.value = ''
  if (!form.branch || !/^\d{4}-Q[1-4]$/.test(form.quarter)) {
    formError.value = 'Choose a branch and a quarter (for example 2026-Q4).'
    return
  }
  saving.value = true
  savingStatus.value = status
  try {
    await api.post('/api/church-quarterly-reports', {
      id: editing.value?.id,
      branch: form.branch,
      quarter: form.quarter,
      worship_activities: form.worship_activities.trim() || null,
      special_programs: form.special_programs.trim() || null,
      outreach_evangelism: form.outreach_evangelism.trim() || null,
      welfare_followup: form.welfare_followup.trim() || null,
      member_care: form.member_care.trim() || null,
      infrastructure_status: form.infrastructure_status.trim() || null,
      ongoing_projects: form.ongoing_projects.trim() || null,
      recent_projects: form.recent_projects.trim() || null,
      challenges: form.challenges.trim() || null,
      next_quarter_plan: form.next_quarter_plan.trim() || null,
      testimony: form.testimony.trim() || null,
      other_notes: form.other_notes.trim() || null,
      status,
    })
    const savedQuarter = form.quarter
    showForm.value = false
    await refresh()
    quarterFilter.value = savedQuarter
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the quarterly report.'
  } finally {
    saving.value = false
    savingStatus.value = null
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Branch quarterly reports"
      description="Church quarterly returns from every branch: worship and special programmes, outreach, welfare, infrastructure, challenges, next-quarter plan and testimony. All report fields are optional."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-external-link"
          label="Public form"
          to="/church-quarterly-report"
          target="_blank"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-copy"
          :label="publicLinkCopied ? 'Link copied!' : 'Copy public link'"
          @click="copyPublicLink"
        />
        <UButton
          v-if="canSubmit"
          icon="i-lucide-plus"
          label="Submit quarterly report"
          @click="openCreate()"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="office" active="/churches/quarterly-reports" />
    <p class="mb-4 text-xs text-gray-500">
      Public form for branches:
      <NuxtLink to="/church-quarterly-report" class="font-mono underline" target="_blank">
        {{ publicLink }}
      </NuxtLink>
      — branches can submit without signing in.
    </p>

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard
        label="Branches"
        :value="stats.branches"
        :hint="quarterLabel(checkQuarter)"
      />
      <StatCard label="Submitted" :value="stats.submitted" />
      <StatCard label="Drafts" :value="stats.drafts" />
      <StatCard label="Not started" :value="stats.missing" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load quarterly reports"
      :description="error.message"
    />

    <div v-else-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else>
      <UCard class="mb-4">
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold" tabindex="-1">
                Submission checks — {{ quarterLabel(checkQuarter) }}
              </h2>
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Each visible branch is checked against the selected quarter. Create or
                open the report directly from its row.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <UButton
                size="xs"
                :variant="onlyPending ? 'soft' : 'outline'"
                :color="onlyPending ? 'warning' : 'neutral'"
                :label="`${onlyPending ? 'Showing' : 'Show only'} not submitted`"
                :aria-pressed="onlyPending"
                @click="onlyPending = !onlyPending"
              />
              <UBadge color="success" variant="subtle">
                {{ stats.submitted }} submitted
              </UBadge>
              <UBadge color="warning" variant="subtle"> {{ stats.drafts }} draft </UBadge>
              <UBadge color="neutral" variant="subtle">
                {{ stats.missing }} not started
              </UBadge>
            </div>
          </div>
        </template>
        <p v-if="visibleChecks.length === 0" class="text-sm text-gray-500">
          {{
            onlyPending
              ? 'Every branch has submitted for this quarter.'
              : 'No branches available in your scope.'
          }}
        </p>
        <ul v-else class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <li
            v-for="item in visibleChecks"
            :key="item.branch.id"
            class="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
          >
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium">{{ item.branch.name }}</p>
              <p class="truncate text-xs text-gray-500">
                {{ item.branch.zone_name || 'No zone' }}
              </p>
            </div>
            <UBadge
              :color="
                item.status === 'missing'
                  ? 'neutral'
                  : item.status === 'draft'
                    ? 'warning'
                    : 'success'
              "
              variant="subtle"
              size="xs"
            >
              {{
                item.status === 'missing'
                  ? 'Not started'
                  : item.status === 'draft'
                    ? 'Draft'
                    : 'Submitted'
              }}
            </UBadge>
            <UButton
              v-if="canSubmit"
              size="xs"
              color="neutral"
              variant="outline"
              :label="item.report ? 'Open' : 'Start'"
              @click="startForBranch(item.branch.id)"
            />
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold" tabindex="-1">
                Reports ({{ filtered.length }})
              </h2>
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Search, filter, choose columns and export the filtered rows to CSV. Click
                a column heading to sort.
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <ColumnVisibilityMenu
                v-model="reportVisibleKeys"
                :columns="reportColumns"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-download"
                label="Export CSV"
                aria-label="Export filtered quarterly reports as CSV"
                @click="exportReportsCsv"
              />
            </div>
          </div>
        </template>

        <div class="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <UFormField label="Search" class="lg:col-span-2">
            <UInput
              v-model="search"
              icon="i-lucide-search"
              placeholder="Branch, zone, challenges, testimony…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Quarter">
            <USelect
              v-model="quarterFilter"
              :items="quarterOptions"
              class="w-full"
              aria-label="Filter by quarter"
            />
          </UFormField>
          <UFormField label="Branch">
            <USelect
              v-model="branchFilter"
              :items="branchOptions"
              class="w-full"
              aria-label="Filter by branch"
            />
          </UFormField>
          <UFormField label="Status">
            <USelect
              v-model="statusFilter"
              :items="statusOptions"
              class="w-full"
              aria-label="Filter by status"
            />
          </UFormField>
        </div>

        <div v-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
          No quarterly reports match this selection.
          <UButton
            v-if="canSubmit"
            class="ml-2"
            size="xs"
            icon="i-lucide-plus"
            label="Submit quarterly report"
            @click="openCreate()"
          />
        </div>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                <th
                  v-for="column in visibleReportColumns"
                  :key="column.key"
                  class="px-3 py-2 font-medium"
                >
                  {{ column.label }}
                </th>
                <th class="px-3 py-2 font-medium" data-no-sort>Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in filtered" :key="row.id" class="align-top">
                <td
                  v-for="column in visibleReportColumns"
                  :key="column.key"
                  class="px-3 py-2"
                >
                  <UBadge
                    v-if="column.key === 'status'"
                    :color="statusColor(row.status)"
                    variant="subtle"
                  >
                    {{ row.status }}
                  </UBadge>
                  <span
                    v-else
                    class="block max-w-80 break-words"
                    :class="
                      column.key === 'quarter' || column.key === 'branch'
                        ? 'font-medium'
                        : column.key === 'zone' || column.key.endsWith('_at')
                          ? 'text-gray-500'
                          : ''
                    "
                  >
                    {{ cellText(column, row) }}
                  </span>
                </td>
                <td class="px-3 py-2">
                  <div class="flex flex-wrap gap-1">
                    <UButton
                      v-if="canSubmit"
                      size="xs"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-pencil"
                      :label="row.status === 'draft' ? 'Continue' : 'Edit'"
                      @click="openEdit(row)"
                    />
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-images"
                      label="Photos"
                      @click="photosReport = row"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard v-if="chartQuarters.length > 0 && chartBranches.length > 0" class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold" tabindex="-1">
                Submission chart — branch by quarter
              </h2>
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Each cell is one branch and quarter. Green means a report was submitted,
                amber means a draft and grey means not started. Click a cell to filter the
                table above.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs text-gray-500">
              <span class="inline-flex items-center gap-1">
                <span class="size-2.5 rounded-sm bg-emerald-400" /> Submitted
              </span>
              <span class="inline-flex items-center gap-1">
                <span class="size-2.5 rounded-sm bg-amber-400" /> Draft
              </span>
              <span class="inline-flex items-center gap-1">
                <span class="size-2.5 rounded-sm bg-gray-300 dark:bg-gray-700" /> Not
                started
              </span>
            </div>
          </div>
        </template>
        <div class="overflow-x-auto pb-1">
          <table class="min-w-full border-separate border-spacing-1 text-sm">
            <thead>
              <tr>
                <th
                  class="sticky left-0 z-10 bg-white px-2 py-1 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:bg-gray-900"
                >
                  Branch
                </th>
                <th
                  v-for="quarter in chartQuarters"
                  :key="`chart-head-${quarter}`"
                  class="min-w-16 px-1 py-1 text-center text-xs font-semibold uppercase tracking-wide text-gray-500"
                >
                  {{ quarterLabel(quarter) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="branch in chartBranches" :key="`chart-row-${branch.id}`">
                <th
                  class="sticky left-0 z-10 max-w-52 bg-white px-2 py-1 text-left font-medium dark:bg-gray-900"
                >
                  <span class="block truncate">{{ branch.name }}</span>
                  <span
                    v-if="branch.zone_name"
                    class="block truncate text-[11px] font-normal text-gray-500"
                  >
                    {{ branch.zone_name }}
                  </span>
                </th>
                <td
                  v-for="quarter in chartQuarters"
                  :key="`chart-cell-${branch.id}-${quarter}`"
                  class="p-0.5"
                >
                  <button
                    type="button"
                    class="flex h-8 w-full min-w-14 items-center justify-center rounded-md border text-xs font-semibold transition"
                    :class="chartCellClass(reportFor(branch.id, quarter))"
                    :title="`${branch.name} · ${quarterLabel(quarter)}: ${chartCellLabel(reportFor(branch.id, quarter))}`"
                    :aria-label="`${branch.name}, ${quarterLabel(quarter)}: ${chartCellLabel(reportFor(branch.id, quarter))}`"
                    @click="focusCell(branch.id, quarter)"
                  >
                    <span v-if="reportFor(branch.id, quarter)?.status === 'draft'"
                      >•</span
                    >
                    <span v-else-if="reportFor(branch.id, quarter)">✓</span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit branch quarterly report' : 'Branch quarterly report'"
      :dismissible="false"
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            color="info"
            variant="subtle"
            title="All report fields are optional"
            description="Only the branch and quarter identify this return. Fill what you have, save a draft if you need to come back later, and submit when ready."
          />
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Branch" required>
              <USelect
                v-model="form.branch"
                :items="branchSelectItems"
                placeholder="Choose a branch…"
                class="w-full"
                :disabled="editing !== null"
              />
            </UFormField>
            <UFormField label="Quarter" required hint="Format: YYYY-Q1 to YYYY-Q4">
              <USelect
                v-model="form.quarter"
                :items="formQuarterOptions"
                class="w-full"
                :disabled="editing !== null"
              />
            </UFormField>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-copy"
              :label="
                previousQuarterReport
                  ? `Copy from ${quarterLabel(previousQuarter)}`
                  : `No ${quarterLabel(previousQuarter || 'previous quarter')} report to copy`
              "
              :disabled="!previousQuarterReport"
              @click="copyPreviousQuarter"
            />
            <span
              v-if="copyNotice"
              class="text-xs text-green-700 dark:text-green-400"
              role="status"
            >
              {{ copyNotice }}
            </span>
          </div>

          <section class="space-y-3">
            <h3 class="text-sm font-semibold">Worship activities & special programmes</h3>
            <UFormField label="Worship activities and special programmes held">
              <UTextarea
                v-model="form.worship_activities"
                :rows="3"
                class="w-full"
                placeholder="Services, worship programmes, special programmes…"
              />
            </UFormField>
            <UFormField label="Special programmes (details, attendance, highlights)">
              <UTextarea
                v-model="form.special_programs"
                :rows="3"
                class="w-full"
                placeholder="Conventions, revivals, outreaches, special events…"
              />
            </UFormField>
          </section>

          <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
            <h3 class="text-sm font-semibold">Outreach — evangelism efforts</h3>
            <UFormField
              label="Evangelism efforts, souls won, follow-up outside the church"
            >
              <UTextarea
                v-model="form.outreach_evangelism"
                :rows="3"
                class="w-full"
                placeholder="Street evangelism, house-to-house, crusades, souls won…"
              />
            </UFormField>
          </section>

          <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
            <h3 class="text-sm font-semibold">Welfare — follow-up & member care</h3>
            <UFormField label="Follow-up of new converts, visitors and members">
              <UTextarea
                v-model="form.welfare_followup"
                :rows="3"
                class="w-full"
                placeholder="Visitation, calls, converts followed up…"
              />
            </UFormField>
            <UFormField label="Member care / welfare support">
              <UTextarea
                v-model="form.member_care"
                :rows="3"
                class="w-full"
                placeholder="Care for the sick, bereaved, needy, celebrations…"
              />
            </UFormField>
          </section>

          <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
            <h3 class="text-sm font-semibold">Infrastructure — project status</h3>
            <UFormField label="Current project status / general infrastructure condition">
              <UTextarea
                v-model="form.infrastructure_status"
                :rows="2"
                class="w-full"
                placeholder="Auditorium, land, utilities, equipment, maintenance…"
              />
            </UFormField>
            <UFormField label="Ongoing projects">
              <UTextarea
                v-model="form.ongoing_projects"
                :rows="2"
                class="w-full"
                placeholder="Current building or renovation projects and progress…"
              />
            </UFormField>
            <UFormField label="Recent projects completed">
              <UTextarea
                v-model="form.recent_projects"
                :rows="2"
                class="w-full"
                placeholder="Projects completed recently…"
              />
            </UFormField>
          </section>

          <section class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
            <h3 class="text-sm font-semibold">Challenges, next quarter & testimony</h3>
            <UFormField label="Challenges / needs">
              <UTextarea
                v-model="form.challenges"
                :rows="2"
                class="w-full"
                placeholder="Challenges faced during the quarter…"
              />
            </UFormField>
            <UFormField label="Next quarterly plan">
              <UTextarea
                v-model="form.next_quarter_plan"
                :rows="3"
                class="w-full"
                placeholder="Plans, targets and activities for next quarter…"
              />
            </UFormField>
            <UFormField label="Testimony / notable encouragement">
              <UTextarea
                v-model="form.testimony"
                :rows="2"
                class="w-full"
                placeholder="Testimonies and encouragements from the quarter…"
              />
            </UFormField>
            <UFormField label="Any other notes">
              <UTextarea v-model="form.other_notes" :rows="2" class="w-full" />
            </UFormField>
          </section>

          <UAlert
            v-if="formError"
            color="error"
            variant="subtle"
            title="Could not save"
            :description="formError"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap items-center justify-between gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <div class="flex flex-wrap gap-2">
            <UButton
              color="neutral"
              variant="outline"
              label="Save draft"
              :loading="savingStatus === 'draft'"
              :disabled="saving"
              @click="save('draft')"
            />
            <UButton
              icon="i-lucide-send"
              :label="
                editing?.status === 'submitted'
                  ? 'Update submitted report'
                  : 'Submit report'
              "
              :loading="savingStatus === 'submitted'"
              :disabled="saving"
              @click="save('submitted')"
            />
          </div>
        </div>
      </template>
    </UModal>

    <UModal
      :dismissible="false"
      v-model:open="showPhotos"
      :title="`Photos — ${photosReport?.branch_name ?? 'Branch'} · ${quarterLabel(photosReport?.quarter ?? '')}`"
    >
      <template #body>
        <PhotoAttachments
          v-if="photosReport"
          entity-type="church_quarterly_report"
          :entity-id="photosReport.id"
          :can-manage="canSubmit"
          heading="Quarterly report photos"
        />
      </template>
    </UModal>
  </div>
</template>
