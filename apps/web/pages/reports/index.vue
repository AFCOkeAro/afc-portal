<script setup lang="ts">
/**
 * Reports hub (restructure Phase 1).
 *
 * One parent page for report families. Attendance, weekly attendance and
 * blessings are live report entries today; the other report families link to
 * their existing module surfaces while their dedicated report tabs are built
 * in the next phase. Every read uses the caller's existing scoped endpoints.
 */
import { COLLECTIONS, type CollectionName, type PermissionAction } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()

interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: { total?: number }
}

async function countOf(
  url: string,
  query: Record<string, unknown> = {},
): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 1, ...query },
    })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

const pageScope = ref({ area: '', zone: '', branch: '' })
const scopeQuery = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))

const HISTORY = { date_from: '2024-01-01' }
const { data: counts } = await useAsyncData(
  'reports-dashboard-counts',
  async () => ({
    attendance: await countOf('/api/attendance', { ...HISTORY, ...scopeQuery.value }),
    weekly: await countOf('/api/attendance/weekly', {
      ...HISTORY,
      ...scopeQuery.value,
    }),
    blessings: await countOf('/api/blessings', {
      period: 'custom',
      ...HISTORY,
      ...scopeQuery.value,
    }),
    events: await countOf('/api/events', scopeQuery.value),
  }),
  { watch: [scopeQuery] },
)

interface ReportFamily {
  key: string
  label: string
  description: string
  to: string
  icon: string
  requires: readonly [CollectionName, PermissionAction]
  accent: 'blue' | 'green' | 'amber' | 'violet' | 'teal' | 'rose'
}
const reportFamilies: ReportFamily[] = [
  {
    key: 'attendance',
    label: 'Attendance',
    description:
      'Sunday Service, Bible Study, Special Programs with titles, Retreat/Rally reports.',
    to: '/reports/attendance',
    icon: 'i-lucide-chart-column',
    requires: ['attendance_sessions', 'read'] as const,
    accent: 'blue' as const,
  },
  {
    key: 'annual',
    label: 'Annual reports & growth',
    description:
      'Year report, Q1–Q4 comparisons, monthly and weekly growth, branch projects, celebrations and funerals with DOCX download.',
    to: '/reports/annual',
    icon: 'i-lucide-file-bar-chart',
    requires: ['attendance_sessions', 'read'] as const,
    accent: 'violet' as const,
  },
  {
    key: 'church-growth',
    label: 'Church growth 2023–2026',
    description:
      'Unified 2023–2026 comparison and growth analytics: attendance by service, special programmes, newcomers, blessings by type, Bible Study centres, targets and downloadable workbook.',
    to: '/reports/church-growth',
    icon: 'i-lucide-trending-up',
    requires: ['attendance_sessions', 'read'] as const,
    accent: 'teal' as const,
  },
  {
    key: 'programmes',
    label: 'Programme reports',
    description:
      'Special programmes with titles — weddings, concerts, Youth Program, Christmas, Watch Night, New Year, Retreat, Rally and more.',
    to: '/reports/programmes',
    icon: 'i-lucide-calendar-range',
    requires: ['attendance_sheets', 'read'] as const,
    accent: 'blue' as const,
  },
  {
    key: 'weekly',
    label: 'Weekly attendance',
    description: 'Branch weekly sheets, service breakdowns and submission status.',
    to: '/attendance/weekly',
    icon: 'i-lucide-clipboard-list',
    requires: ['attendance_sheets', 'read'] as const,
    accent: 'green' as const,
  },
  {
    key: 'finance',
    label: 'Finance reports',
    description: 'Remittances, returns, formulas, source balances and event finance.',
    to: '/finance/summary',
    icon: 'i-lucide-landmark',
    requires: ['branch_financial_records', 'read'] as const,
    accent: 'amber' as const,
  },
  {
    key: 'people',
    label: 'People & membership',
    description: 'Membership, age, branches, profile completeness and verification.',
    to: '/people/dashboard',
    icon: 'i-lucide-users',
    requires: ['people', 'read'] as const,
    accent: 'violet' as const,
  },
  {
    key: 'workers',
    label: 'Workers',
    description:
      'Worker directory by office and branch, appointment years, claims and distribution.',
    to: '/workers',
    icon: 'i-lucide-badge-check',
    requires: ['people', 'read'] as const,
    accent: 'blue' as const,
  },
  {
    key: 'sunday-school',
    label: 'Sunday School',
    description: 'Class attendance, enrolment, Teachers Conference and child care.',
    to: '/sunday-school',
    icon: 'i-lucide-book-open',
    requires: ['sunday_school_classes', 'read'] as const,
    accent: 'teal' as const,
  },
  {
    key: 'youth',
    label: 'Youth',
    description:
      'Monthly, academic, Campus Fellowship, WAEC/UTME, coaching and handshake reports.',
    to: '/youth/dashboard',
    icon: 'i-lucide-sparkles',
    requires: ['youth_profiles', 'read'] as const,
    accent: 'violet' as const,
  },
  {
    key: 'welfare',
    label: 'Welfare & newcomers',
    description: 'Newcomer funnel, follow-up outcomes, cases and celebrations.',
    to: '/welfare?tab=reports',
    icon: 'i-lucide-heart-handshake',
    requires: ['welfare_cases', 'read'] as const,
    accent: 'rose' as const,
  },
  {
    key: 'outreach',
    label: 'Outreach & AVS',
    description:
      'AVS locations, outreach list, secretary coverage, categories and ownership.',
    to: '/reports/outreach',
    icon: 'i-lucide-radar',
    requires: ['outreach_locations', 'read'] as const,
    accent: 'blue' as const,
  },
  {
    key: 'departments',
    label: 'Departments & Groups',
    description: 'Department/group membership, activities and finances.',
    to: '/departments',
    icon: 'i-lucide-network',
    requires: ['departments', 'read'] as const,
    accent: 'amber' as const,
  },
  {
    key: 'events',
    label: 'Events & programmes',
    description: 'Attendance, registrations, feedback, unit reports and reports.',
    to: '/events',
    icon: 'i-lucide-calendar-days',
    requires: ['events', 'read'] as const,
    accent: 'teal' as const,
  },
  {
    key: 'blessings',
    label: 'Blessings',
    description: 'Blessings totals, trends and reports.',
    to: '/blessings',
    icon: 'i-lucide-sparkles',
    requires: ['blessings', 'read'] as const,
    accent: 'green' as const,
  },
]
const visibleFamilies = computed(() =>
  reportFamilies.filter((family) =>
    permissions.can(family.requires[0], family.requires[1]),
  ),
)

function withScope(path: string): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(scopeQuery.value)) {
    if (value) params.set(key, String(value))
  }
  const text = params.toString()
  return text ? `${path}?${text}` : path
}
</script>

<template>
  <div>
    <PageHeader
      title="Reports"
      description="Attendance, programmes, finance, people, workers, Sunday School, Youth, Welfare and Outreach reports — in one hub."
    />
    <SectionHubTabs group="reports" active="dashboard" />
    <PageFilterBar v-model:scope="pageScope" class="mb-3" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
        v-if="permissions.can(COLLECTIONS.attendanceSessions, 'read')"
        label="Attendance sessions"
        :value="counts?.attendance ?? '—'"
        accent="blue"
        :to="withScope('/attendance')"
      />
      <ScoreCard
        v-if="permissions.can(COLLECTIONS.attendanceSheets, 'read')"
        label="Weekly attendance sheets"
        :value="counts?.weekly ?? '—'"
        accent="green"
        :to="withScope('/attendance/weekly')"
      />
      <ScoreCard
        v-if="permissions.can(COLLECTIONS.blessings, 'read')"
        label="Blessing records"
        :value="counts?.blessings ?? '—'"
        accent="amber"
        :to="withScope('/blessings')"
      />
      <ScoreCard
        v-if="permissions.can(COLLECTIONS.events, 'read')"
        label="Events & programmes"
        :value="counts?.events ?? '—'"
        accent="violet"
        :to="withScope('/events')"
      />
    </div>

    <UCard class="mt-4">
      <template #header>
        <div>
          <h2 class="text-sm font-semibold">Report families</h2>
          <p class="mt-0.5 text-xs text-gray-500">
            Phase 1 Attendance and Programme reports are now live; other families open
            their existing report surfaces until dedicated tabs are added.
          </p>
        </div>
      </template>
      <div
        v-if="visibleFamilies.length > 0"
        class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        <NuxtLink
          v-for="family in visibleFamilies"
          :key="family.key"
          :to="family.to"
          class="rounded-xl border border-gray-200 p-4 transition hover:border-primary-400 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900/60"
        >
          <div class="flex items-start gap-3">
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              <UIcon :name="family.icon" class="size-5" />
            </span>
            <span class="min-w-0">
              <span class="block text-sm font-semibold text-gray-900 dark:text-white">
                {{ family.label }}
              </span>
              <span class="mt-1 block text-xs leading-relaxed text-gray-500">
                {{ family.description }}
              </span>
            </span>
          </div>
        </NuxtLink>
      </div>
      <p v-else class="py-2 text-sm text-gray-500">
        No report families are available to this account.
      </p>
    </UCard>
  </div>
</template>
