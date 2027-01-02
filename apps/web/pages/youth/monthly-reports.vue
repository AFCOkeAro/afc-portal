<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const auth = useAuth()
const publicLink = computed(
  () =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/youth-monthly-report`,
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
  report_month: string
  reporter_name: string | null
  reporter_phone: string | null
  youth_service_held: boolean
  youth_services_count: number
  youth_attendance_total: number
  prayer_meeting_held: boolean
  prayer_meetings_count: number
  prayer_attendance_total: number
  outreach_held: boolean
  outreach_count: number
  outreach_types: string | null
  souls_won: number
  follow_ups: number
  campuses_covered: string | null
  campus_fellowships_count: number
  campus_student_attendance: number
  major_activities: string | null
  revivals_count: number
  special_programs: string | null
  youth_initiatives: string | null
  challenges: string | null
  achievements: string | null
  next_month_plans: string | null
  status: string
  submitted_at: string | null
  updated_at: string | null
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-monthly-reports',
  () =>
    api.get<{
      data: ReportRow[]
      meta?: {
        branches?: BranchOption[]
        reporter?: { name: string; phone: string | null }
      }
    }>('/api/youth/monthly-reports'),
)
const reporterName = computed(
  () => data.value?.meta?.reporter?.name ?? auth.user.value?.firstName ?? 'Login user',
)
const reporterPhone = computed(() => data.value?.meta?.reporter?.phone ?? '')
const rows = computed<ReportRow[]>(() => data.value?.data ?? [])
const branches = computed<BranchOption[]>(() => data.value?.meta?.branches ?? [])
const branchOptions = computed(() =>
  branches.value.map((b: BranchOption) => ({
    label: `${b.name}${b.zone_name ? ` · ${b.zone_name}` : ''}`,
    value: b.id,
  })),
)

function monthValue(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}
function formatMonth(value: string): string {
  const date = new Date(`${value.slice(0, 7)}-01T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}
const monthFilter = ref(monthValue())
const latestReportMonth = computed(() => {
  const months = rows.value
    .map((row: ReportRow) => String(row.report_month).slice(0, 7))
    .filter(Boolean)
  return months.sort().at(-1) ?? ''
})
let monthDefaultApplied = false
watch(
  [rows, pending],
  ([list, isLoading]: [ReportRow[], boolean]) => {
    if (monthDefaultApplied || isLoading) return
    if (!list.length) {
      monthDefaultApplied = true
      return
    }
    const current = monthValue()
    if (
      !list.some((row: ReportRow) => String(row.report_month).startsWith(current)) &&
      latestReportMonth.value
    ) {
      monthFilter.value = latestReportMonth.value
    }
    monthDefaultApplied = true
  },
  { immediate: true },
)
const branchFilter = ref('all')
const statusFilter = ref('all')
const statusOptions = [
  { label: 'Submitted', value: 'submitted' },
  { label: 'Draft', value: 'draft' },
  { label: 'Reviewed', value: 'reviewed' },
]
const filtered = computed(() => {
  const month = monthFilter.value
  return rows.value.filter((row: ReportRow) => {
    if (month && !String(row.report_month).startsWith(month)) return false
    if (branchFilter.value !== 'all' && row.branch !== branchFilter.value) return false
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    return true
  })
})
const monthReports = computed(() =>
  rows.value.filter((r: ReportRow) =>
    String(r.report_month).startsWith(monthFilter.value),
  ),
)
const reportedBranchIds = computed(
  () => new Set(monthReports.value.map((r: ReportRow) => r.branch)),
)
const missingBranches = computed(() =>
  branches.value.filter((b: BranchOption) => !reportedBranchIds.value.has(b.id)),
)
const stats = computed(() => ({
  reports: monthReports.value.length,
  submitted: monthReports.value.filter((r: ReportRow) => r.status !== 'draft').length,
  missing: missingBranches.value.length,
  attendance: monthReports.value.reduce(
    (sum: number, r: ReportRow) =>
      sum +
      Number(r.youth_attendance_total || 0) +
      Number(r.prayer_attendance_total || 0),
    0,
  ),
}))

const chartMonths = computed(() =>
  [...new Set(rows.value.map((r: ReportRow) => String(r.report_month).slice(0, 7)))]
    .filter(Boolean)
    .sort(),
)
const chartBranches = computed(() =>
  [...branches.value].sort(
    (a: BranchOption, b: BranchOption) =>
      String(a.zone_name ?? '').localeCompare(String(b.zone_name ?? '')) ||
      a.name.localeCompare(b.name),
  ),
)
const reportByBranchMonth = computed(() => {
  const map = new Map<string, ReportRow>()
  for (const row of rows.value) {
    map.set(`${row.branch}:${String(row.report_month).slice(0, 7)}`, row)
  }
  return map
})
function reportCell(branchId: string, month: string): ReportRow | undefined {
  return reportByBranchMonth.value.get(`${branchId}:${month}`)
}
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
  if (!report) return 'Not submitted'
  return report.status === 'draft' ? 'Draft' : 'Submitted'
}
function chartMonthLabel(month: string): string {
  const date = new Date(`${month}-01T00:00:00`)
  if (Number.isNaN(date.getTime())) return month
  return date.toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
}
function focusReportCell(branchId: string, month: string): void {
  monthFilter.value = month
  branchFilter.value = branchId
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
const formError = ref('')
const step = ref(1)
const steps = [
  { id: 1, label: 'Period' },
  { id: 2, label: 'Services' },
  { id: 3, label: 'Outreach & campus' },
  { id: 4, label: 'Programs' },
  { id: 5, label: 'Reflections' },
]
const form = reactive({
  month: monthValue(),
  branch: '',
  reporter_phone: '',
  youth_service_held: false,
  youth_services_count: 0,
  youth_attendance_total: 0,
  prayer_meeting_held: false,
  prayer_meetings_count: 0,
  prayer_attendance_total: 0,
  outreach_held: false,
  outreach_count: 0,
  outreach_types: '',
  souls_won: 0,
  follow_ups: 0,
  campuses_covered: '',
  campus_fellowships_count: 0,
  campus_student_attendance: 0,
  major_activities: '',
  revivals_count: 0,
  special_programs: '',
  youth_initiatives: '',
  challenges: '',
  achievements: '',
  next_month_plans: '',
})

function openCreate(): void {
  editing.value = null
  step.value = 1
  formError.value = ''
  copyNotice.value = ''
  const defaultBranch =
    branchFilter.value !== 'all'
      ? branchFilter.value
      : branches.value.length === 1
        ? branches.value[0]!.id
        : (auth.user.value?.branchId ?? '')
  Object.assign(form, {
    month: monthFilter.value || monthValue(),
    branch: defaultBranch,
    reporter_phone: reporterPhone.value,
    youth_service_held: false,
    youth_services_count: 0,
    youth_attendance_total: 0,
    prayer_meeting_held: false,
    prayer_meetings_count: 0,
    prayer_attendance_total: 0,
    outreach_held: false,
    outreach_count: 0,
    outreach_types: '',
    souls_won: 0,
    follow_ups: 0,
    campuses_covered: '',
    campus_fellowships_count: 0,
    campus_student_attendance: 0,
    major_activities: '',
    revivals_count: 0,
    special_programs: '',
    youth_initiatives: '',
    challenges: '',
    achievements: '',
    next_month_plans: '',
  })
  showForm.value = true
}
function openEdit(row: ReportRow): void {
  editing.value = row
  step.value = 1
  formError.value = ''
  copyNotice.value = ''
  Object.assign(form, {
    month: String(row.report_month).slice(0, 7),
    branch: row.branch,
    reporter_phone: row.reporter_phone ?? reporterPhone.value,
    youth_service_held: row.youth_service_held === true,
    youth_services_count: row.youth_services_count ?? 0,
    youth_attendance_total: row.youth_attendance_total ?? 0,
    prayer_meeting_held: row.prayer_meeting_held === true,
    prayer_meetings_count: row.prayer_meetings_count ?? 0,
    prayer_attendance_total: row.prayer_attendance_total ?? 0,
    outreach_held: row.outreach_held === true,
    outreach_count: row.outreach_count ?? 0,
    outreach_types: row.outreach_types ?? '',
    souls_won: row.souls_won ?? 0,
    follow_ups: row.follow_ups ?? 0,
    campuses_covered: row.campuses_covered ?? '',
    campus_fellowships_count: row.campus_fellowships_count ?? 0,
    campus_student_attendance: row.campus_student_attendance ?? 0,
    major_activities: row.major_activities ?? '',
    revivals_count: row.revivals_count ?? 0,
    special_programs: row.special_programs ?? '',
    youth_initiatives: row.youth_initiatives ?? '',
    challenges: row.challenges ?? '',
    achievements: row.achievements ?? '',
    next_month_plans: row.next_month_plans ?? '',
  })
  showForm.value = true
}
function nextStep(): void {
  formError.value = ''
  if (step.value === 1 && (!form.month || !form.branch)) {
    formError.value = 'Choose the month and branch before continuing.'
    return
  }
  if (step.value < steps.length) step.value += 1
}
function prevStep(): void {
  formError.value = ''
  if (step.value > 1) step.value -= 1
}
const copyNotice = ref('')

function previousMonthKey(value: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(value)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  if (month === 1) return `${year - 1}-12`
  return `${year}-${String(month - 1).padStart(2, '0')}`
}

const previousMonth = computed(() => previousMonthKey(form.month))
const previousMonthReport = computed<ReportRow | undefined>(() => {
  if (!form.branch || !previousMonth.value) return undefined
  return rows.value.find(
    (row: ReportRow) =>
      row.branch === form.branch &&
      String(row.report_month ?? '').slice(0, 7) === previousMonth.value,
  )
})

function goStep(target: number): void {
  if (target === step.value) return
  if (target > step.value && step.value === 1 && (!form.month || !form.branch)) {
    formError.value = 'Choose the month and branch before continuing.'
    return
  }
  formError.value = ''
  step.value = target
}

function copyPreviousMonth(): void {
  const previous = previousMonthReport.value
  if (!previous) {
    formError.value = `No saved report found for ${formatMonth(previousMonth.value || 'the previous month')}.`
    return
  }
  formError.value = ''
  Object.assign(form, {
    youth_service_held: previous.youth_service_held === true,
    youth_services_count: previous.youth_services_count ?? 0,
    youth_attendance_total: previous.youth_attendance_total ?? 0,
    prayer_meeting_held: previous.prayer_meeting_held === true,
    prayer_meetings_count: previous.prayer_meetings_count ?? 0,
    prayer_attendance_total: previous.prayer_attendance_total ?? 0,
    outreach_held: previous.outreach_held === true,
    outreach_count: previous.outreach_count ?? 0,
    outreach_types: previous.outreach_types ?? '',
    souls_won: previous.souls_won ?? 0,
    follow_ups: previous.follow_ups ?? 0,
    campuses_covered: previous.campuses_covered ?? '',
    campus_fellowships_count: previous.campus_fellowships_count ?? 0,
    campus_student_attendance: previous.campus_student_attendance ?? 0,
    major_activities: previous.major_activities ?? '',
    revivals_count: previous.revivals_count ?? 0,
    special_programs: previous.special_programs ?? '',
    youth_initiatives: previous.youth_initiatives ?? '',
    challenges: previous.challenges ?? '',
    achievements: previous.achievements ?? '',
    next_month_plans: previous.next_month_plans ?? '',
  })
  copyNotice.value = `Copied values from ${formatMonth(previousMonth.value)}. Update anything that changed.`
}
async function save(status: 'draft' | 'submitted'): Promise<void> {
  formError.value = ''
  if (!form.month || !form.branch) {
    step.value = 1
    formError.value = 'Choose the month and branch.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/youth/monthly-reports', {
      id: editing.value?.id,
      branch: form.branch,
      report_month: `${form.month}-01`,
      reporter_phone: form.reporter_phone.trim() || null,
      youth_service_held: form.youth_service_held,
      youth_services_count: Number(form.youth_services_count) || 0,
      youth_attendance_total: Number(form.youth_attendance_total) || 0,
      prayer_meeting_held: form.prayer_meeting_held,
      prayer_meetings_count: Number(form.prayer_meetings_count) || 0,
      prayer_attendance_total: Number(form.prayer_attendance_total) || 0,
      outreach_held: form.outreach_held,
      outreach_count: Number(form.outreach_count) || 0,
      outreach_types: form.outreach_types.trim() || null,
      souls_won: Number(form.souls_won) || 0,
      follow_ups: Number(form.follow_ups) || 0,
      campuses_covered: form.campuses_covered.trim() || null,
      campus_fellowships_count: Number(form.campus_fellowships_count) || 0,
      campus_student_attendance: Number(form.campus_student_attendance) || 0,
      major_activities: form.major_activities.trim() || null,
      revivals_count: Number(form.revivals_count) || 0,
      special_programs: form.special_programs.trim() || null,
      youth_initiatives: form.youth_initiatives.trim() || null,
      challenges: form.challenges.trim() || null,
      achievements: form.achievements.trim() || null,
      next_month_plans: form.next_month_plans.trim() || null,
      status,
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save the monthly report'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Monthly reports"
      description="Each branch submits a compact monthly youth report: services, prayer, outreach, campus, programs and reflections."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-party-popper"
          label="Special programs"
          to="/youth/special-programs"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-external-link"
          label="Public form"
          to="/youth-monthly-report"
          target="_blank"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-copy"
          :label="publicLinkCopied ? 'Link copied!' : 'Copy public link'"
          @click="copyPublicLink"
        />
        <UButton icon="i-lucide-plus" label="Submit monthly report" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <p class="mb-4 text-xs text-gray-500">
      Public form for branches:
      <NuxtLink to="/youth-monthly-report" class="font-mono underline" target="_blank">
        {{ publicLink }}
      </NuxtLink>
      — branches can submit without signing in.
    </p>

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Reports this month" :value="stats.reports" />
      <StatCard label="Submitted" :value="stats.submitted" />
      <StatCard label="Branches yet to report" :value="stats.missing" />
      <StatCard label="Total attendance" :value="stats.attendance" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load monthly reports"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UFormField label="Month">
          <UInput v-model="monthFilter" type="month" class="w-full" />
        </UFormField>
        <USelect
          v-model="branchFilter"
          :items="[{ label: 'All branches', value: 'all' }, ...branchOptions]"
          placeholder="All branches"
          aria-label="Filter by branch"
        />
        <USelect
          v-model="statusFilter"
          :items="[{ label: 'Any status', value: 'all' }, ...statusOptions]"
          placeholder="Any status"
          aria-label="Filter by status"
        />
        <div class="flex items-end justify-end">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-lucide-refresh-cw"
            label="Refresh"
            :loading="pending"
            @click="refresh()"
          />
        </div>
      </div>

      <div
        v-if="missingBranches.length > 0"
        class="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/30"
      >
        <p class="font-medium text-amber-800 dark:text-amber-200">
          Branches yet to submit for {{ formatMonth(monthFilter) }}
        </p>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <UBadge
            v-for="b in missingBranches"
            :key="b.id"
            color="warning"
            variant="subtle"
          >
            {{ b.name }}
          </UBadge>
        </div>
      </div>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        No monthly reports for this selection yet. Use “Submit monthly report” to add one.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">Month</th>
              <th class="px-3 py-2 font-medium">Branch</th>
              <th class="px-3 py-2 font-medium">Zone</th>
              <th class="px-3 py-2 font-medium">Youth service</th>
              <th class="px-3 py-2 font-medium">Prayer</th>
              <th class="px-3 py-2 font-medium">Outreach</th>
              <th class="px-3 py-2 font-medium">Campus</th>
              <th class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td class="px-3 py-2 font-medium">{{ formatMonth(r.report_month) }}</td>
              <td class="px-3 py-2">{{ r.branch_name ?? '—' }}</td>
              <td class="px-3 py-2">{{ r.zone_name ?? '—' }}</td>
              <td class="px-3 py-2 text-xs">
                <span class="block">{{
                  r.youth_service_held ? 'Held' : 'Not held'
                }}</span>
                <span v-if="r.youth_service_held" class="text-gray-500">
                  {{ r.youth_services_count }}× ·
                  {{ r.youth_attendance_total }} attendance
                </span>
              </td>
              <td class="px-3 py-2 text-xs">
                <span class="block">{{
                  r.prayer_meeting_held ? 'Held' : 'Not held'
                }}</span>
                <span v-if="r.prayer_meeting_held" class="text-gray-500">
                  {{ r.prayer_meetings_count }}× ·
                  {{ r.prayer_attendance_total }} attendance
                </span>
              </td>
              <td class="px-3 py-2 text-xs">
                <span class="block">{{ r.outreach_held ? 'Held' : 'Not held' }}</span>
                <span v-if="r.outreach_held" class="text-gray-500">
                  {{ r.outreach_count }}× · {{ r.souls_won }} souls
                </span>
              </td>
              <td class="px-3 py-2 text-xs">
                <span class="block">{{ r.campus_fellowships_count }} fellowships</span>
                <span class="text-gray-500"
                  >{{ r.campus_student_attendance }} students</span
                >
              </td>
              <td class="px-3 py-2">
                <UBadge
                  :color="
                    r.status === 'submitted'
                      ? 'success'
                      : r.status === 'draft'
                        ? 'warning'
                        : 'info'
                  "
                  variant="subtle"
                >
                  {{ r.status }}
                </UBadge>
              </td>
              <td class="px-3 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEdit(r)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-images"
                    label="Photos"
                    @click="photosReport = r"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UCard v-if="rows.length > 0 && chartMonths.length > 0" class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold">Submission chart — branch by month</h2>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Each cell is one branch and month. Green means a report was submitted, amber
              means a draft, and grey means no report. Click a cell to filter the table
              above.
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
              <span class="size-2.5 rounded-sm bg-gray-300 dark:bg-gray-700" /> Missing
            </span>
          </div>
        </div>
      </template>
      <div class="overflow-x-auto pb-1">
        <table
          v-table-standard
          class="min-w-full border-separate border-spacing-1 text-sm"
        >
          <thead>
            <tr>
              <th
                class="sticky left-0 z-10 bg-white px-2 py-1 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:bg-gray-900"
              >
                Branch
              </th>
              <th
                v-for="month in chartMonths"
                :key="`chart-head-${month}`"
                class="min-w-14 px-1 py-1 text-center text-xs font-semibold uppercase tracking-wide text-gray-500"
              >
                {{ chartMonthLabel(month) }}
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
                v-for="month in chartMonths"
                :key="`chart-cell-${branch.id}-${month}`"
                class="p-0.5"
              >
                <button
                  type="button"
                  class="flex h-8 w-full min-w-12 items-center justify-center rounded-md border text-xs font-semibold transition"
                  :class="chartCellClass(reportCell(branch.id, month))"
                  :title="`${branch.name} · ${chartMonthLabel(month)}: ${chartCellLabel(reportCell(branch.id, month))}`"
                  :aria-label="`${branch.name}, ${chartMonthLabel(month)}: ${chartCellLabel(reportCell(branch.id, month))}`"
                  @click="focusReportCell(branch.id, month)"
                >
                  <span v-if="reportCell(branch.id, month)?.status === 'draft'">•</span>
                  <span v-else-if="reportCell(branch.id, month)">✓</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit monthly report' : 'Submit monthly report'"
      :dismissible="false"
    >
      <template #body>
        <div class="mb-4 flex flex-wrap items-center gap-1">
          <div v-for="s in steps" :key="s.id" class="flex items-center gap-1">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium"
              :class="
                step === s.id
                  ? 'bg-primary-600 text-white'
                  : step > s.id
                    ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300'
                    : 'bg-gray-100 text-gray-500 dark:bg-gray-800'
              "
              :aria-current="step === s.id ? 'step' : undefined"
              @click="goStep(s.id)"
            >
              {{ s.id }}. {{ s.label }}
            </button>
          </div>
        </div>

        <div v-if="step === 1" class="mb-3 flex flex-wrap items-center gap-2">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-copy"
            :label="
              previousMonthReport
                ? `Copy values from ${formatMonth(previousMonth)}`
                : `No ${formatMonth(previousMonth || 'previous month')} report to copy`
            "
            :disabled="!previousMonthReport"
            @click="copyPreviousMonth"
          />
          <span
            v-if="copyNotice"
            class="text-xs text-green-700 dark:text-green-400"
            role="status"
          >
            {{ copyNotice }}
          </span>
        </div>

        <div v-if="step === 1" class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Month" required>
            <UInput v-model="form.month" type="month" class="w-full" />
          </UFormField>
          <UFormField label="Branch" required>
            <USelect
              v-model="form.branch"
              :items="branchOptions"
              placeholder="Choose branch"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Reporter's full name">
            <p
              class="rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
            >
              {{ reporterName }}
            </p>
          </UFormField>
          <UFormField label="Reporter's phone">
            <UInput v-model="form.reporter_phone" type="tel" class="w-full" />
          </UFormField>
          <p class="text-xs text-gray-500 sm:col-span-2">
            The rest of the form is split into short steps — only the fields that apply
            are shown, so it should take a couple of minutes.
          </p>
        </div>

        <div v-else-if="step === 2" class="grid gap-4 sm:grid-cols-2">
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <label class="flex items-center gap-2 text-sm font-medium">
              <input
                v-model="form.youth_service_held"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              Youth service held
            </label>
            <div v-if="form.youth_service_held" class="mt-3 grid grid-cols-2 gap-2">
              <UFormField label="Number of services">
                <UInput
                  v-model.number="form.youth_services_count"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Total attendance">
                <UInput
                  v-model.number="form.youth_attendance_total"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <label class="flex items-center gap-2 text-sm font-medium">
              <input
                v-model="form.prayer_meeting_held"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              Prayer meeting held
            </label>
            <div v-if="form.prayer_meeting_held" class="mt-3 grid grid-cols-2 gap-2">
              <UFormField label="Number of times held">
                <UInput
                  v-model.number="form.prayer_meetings_count"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Total attendance">
                <UInput
                  v-model.number="form.prayer_attendance_total"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
        </div>

        <div v-else-if="step === 3" class="grid gap-3 sm:grid-cols-2">
          <div
            class="rounded-lg border border-gray-200 p-3 sm:col-span-2 dark:border-gray-800"
          >
            <label class="flex items-center gap-2 text-sm font-medium">
              <input
                v-model="form.outreach_held"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              Evangelism / outreach held
            </label>
            <div v-if="form.outreach_held" class="mt-3 grid gap-3 sm:grid-cols-2">
              <UFormField label="Number of outreaches">
                <UInput
                  v-model.number="form.outreach_count"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Type of outreach">
                <UInput
                  v-model="form.outreach_types"
                  placeholder="Street, Campus, Visitation, Online…"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Souls won">
                <UInput
                  v-model.number="form.souls_won"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Follow-ups">
                <UInput
                  v-model.number="form.follow_ups"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
          <UFormField label="Campuses covered" class="sm:col-span-2">
            <UInput
              v-model="form.campuses_covered"
              placeholder="Names of campuses"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Number of campus fellowships">
            <UInput
              v-model.number="form.campus_fellowships_count"
              type="number"
              min="0"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Total campus student attendance">
            <UInput
              v-model.number="form.campus_student_attendance"
              type="number"
              min="0"
              class="w-full"
            />
          </UFormField>
        </div>

        <div v-else-if="step === 4" class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Major activities / programs held" class="sm:col-span-2">
            <UTextarea v-model="form.major_activities" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Number of young people revivals held">
            <UInput
              v-model.number="form.revivals_count"
              type="number"
              min="0"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Special programs organised">
            <UInput v-model="form.special_programs" class="w-full" />
          </UFormField>
          <UFormField label="Youth initiatives" class="sm:col-span-2">
            <UTextarea v-model="form.youth_initiatives" :rows="2" class="w-full" />
          </UFormField>
          <p class="text-xs text-gray-500 sm:col-span-2">
            For a branch or zone special programme (youth concert, youth day, etc.) with
            attendance and blessings, also add it on the
            <NuxtLink to="/youth/special-programs" class="text-primary-600 underline">
              Special programs
            </NuxtLink>
            page.
          </p>
        </div>

        <div v-else class="grid gap-3">
          <UFormField label="Challenges faced">
            <UTextarea v-model="form.challenges" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Achievements">
            <UTextarea v-model="form.achievements" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Plans for next month / quarter">
            <UTextarea v-model="form.next_month_plans" :rows="2" class="w-full" />
          </UFormField>
        </div>

        <UAlert
          v-if="formError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="formError"
        />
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
              v-if="step > 1"
              color="neutral"
              variant="outline"
              label="Back"
              @click="prevStep"
            />
            <UButton
              v-if="step < steps.length"
              icon="i-lucide-arrow-right"
              label="Next"
              @click="nextStep"
            />
            <UButton
              color="neutral"
              variant="outline"
              label="Save draft"
              :loading="saving"
              :disabled="saving"
              @click="save('draft')"
            />
            <UButton
              v-if="step === steps.length"
              icon="i-lucide-send"
              label="Submit report"
              :loading="saving"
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
      :title="`Photos — ${photosReport?.branch_name ?? 'Branch'} · ${formatMonth(photosReport?.report_month ?? '')}`"
    >
      <template #body>
        <PhotoAttachments
          v-if="photosReport"
          entity-type="youth_monthly_report"
          :entity-id="photosReport.id"
          :can-manage="true"
          heading="Monthly report photos"
        />
      </template>
    </UModal>
  </div>
</template>
