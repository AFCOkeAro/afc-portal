<script setup lang="ts">
/**
 * Youth dashboard: all Youth modules at a glance — Secretariat, Academics,
 * Initiatives — with drill-down cards to every register.
 */
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

async function getOr<T>(
  path: string,
  fallback: T,
  query?: Record<string, unknown>,
): Promise<T> {
  try {
    return await api.get<T>(path, query ? { query } : undefined)
  } catch {
    return fallback
  }
}
interface ReportRow {
  report_month: string
  branch: string
  status: string
  youth_attendance_total: number
  prayer_attendance_total: number
}
interface ProgramRow {
  attendance_count: number
  souls_won: number
  status: string
  blessings_salvation?: number
  blessings_sanctification?: number
  blessings_baptism_holy_ghost?: number
  blessings_reanointing?: number
  blessings_healing?: number
  blessings_other?: number
}
interface CareerRow {
  track: string
  mentorship_needed: boolean
  status: string
}
interface MindshiftRow {
  month: string
  feedback_count?: number
  feedback_avg?: number | null
  attendance_count: number
}
interface BookRow {
  status: string
  attendance_count: number
}
interface CampusRow {
  status: string
  attendance_count: number
}
interface DigitalRow {
  status: string
  laptop_lent: boolean
}
interface PurseAccount {
  balance: number
}
interface CoverageSummary {
  total: number
  covered: number
  missing: number
  full: number
  partial: number
}

const { data, pending } = await useAsyncData('youth-dashboard-full', async () => {
  const [
    youth,
    officers,
    coverage,
    careers,
    mindshift,
    bookClub,
    campusForum,
    digitalSkills,
    reports,
    programs,
    purse,
    trackers,
  ] = await Promise.all([
    getOr<{ meta?: { total?: number } }>(
      '/api/youth',
      { meta: { total: 0 } },
      { limit: 1 },
    ),
    getOr<{ meta?: { total?: number } }>(
      '/api/youth/officers',
      { meta: { total: 0 } },
      { limit: 1 },
    ),
    getOr<{ data?: { summary?: { branches: CoverageSummary; zones: CoverageSummary } } }>(
      '/api/youth/officers/coverage',
      {},
    ),
    getOr<{ data?: CareerRow[] }>('/api/youth/careers', { data: [] }),
    getOr<{ data?: MindshiftRow[] }>('/api/youth/mindshift', { data: [] }),
    getOr<{ data?: BookRow[] }>('/api/youth/book-club', { data: [] }),
    getOr<{ data?: CampusRow[]; meta?: { students?: unknown[] } }>(
      '/api/youth/campus-forum',
      {
        data: [],
        meta: { students: [] },
      },
    ),
    getOr<{ data?: DigitalRow[] }>('/api/youth/digital-skills', { data: [] }),
    getOr<{ data?: ReportRow[]; meta?: { branches?: unknown[] } }>(
      '/api/youth/monthly-reports',
      { data: [], meta: { branches: [] } },
    ),
    getOr<{ data?: ProgramRow[] }>('/api/youth/special-programs', { data: [] }),
    getOr<{ data?: PurseAccount[] }>('/api/youth/purse/accounts', { data: [] }),
    getOr<{
      data?: {
        secondary?: { total: number }
        undergraduate?: {
          total: number
          byLevel?: Record<string, number>
          byAdmissionYear?: Record<string, number>
          byYearOnCampus?: Record<string, number>
          byCampusMatch?: Record<string, number>
        }
        graduates?: { total: number }
        exams?: { resultsTotal: number }
      }
    }>('/api/youth/trackers/overview', {}),
  ])
  return {
    youthTotal: youth.meta?.total ?? 0,
    officerTotal: officers.meta?.total ?? 0,
    coverage: coverage.data?.summary ?? null,
    careers: careers.data ?? [],
    mindshift: mindshift.data ?? [],
    bookClub: bookClub.data ?? [],
    campusSessions: campusForum.data ?? [],
    campusStudents: campusForum.meta?.students ?? [],
    digitalSkills: digitalSkills.data ?? [],
    reports: reports.data ?? [],
    reportBranches: reports.meta?.branches ?? [],
    programs: programs.data ?? [],
    purse: purse.data ?? [],
    trackers: trackers.data ?? {},
  }
})

const nowMonth = new Date().toISOString().slice(0, 7)
const s = computed(() => data.value)
const stats = computed(() => {
  const v = s.value
  if (!v) return null
  const monthReports = v.reports.filter((r: ReportRow) =>
    String(r.report_month).startsWith(nowMonth),
  )
  const reported = new Set(monthReports.map((r: ReportRow) => r.branch))
  const missingBranches = Math.max(0, v.reportBranches.length - reported.size)
  const youthAtt = monthReports.reduce(
    (sum: number, r: ReportRow) =>
      sum +
      Number(r.youth_attendance_total || 0) +
      Number(r.prayer_attendance_total || 0),
    0,
  )
  const feedback = v.mindshift.reduce(
    (acc: { count: number; sum: number }, m: MindshiftRow) => {
      const count = Number(m.feedback_count || 0)
      if (count > 0 && m.feedback_avg) {
        acc.count += count
        acc.sum += count * Number(m.feedback_avg)
      }
      return acc
    },
    { count: 0, sum: 0 },
  )
  return {
    reportsThisMonth: monthReports.length,
    missingBranches,
    youthAttendanceMonth: youthAtt,
    careers: v.careers.length,
    careerTrack: v.careers.filter(
      (c: CareerRow) => c.track === 'career' || c.track === 'both',
    ).length,
    entrepreneur: v.careers.filter(
      (c: CareerRow) => c.track === 'entrepreneur' || c.track === 'both',
    ).length,
    mentorship: v.careers.filter((c: CareerRow) => c.mentorship_needed).length,
    mindshiftMonths: v.mindshift.length,
    mindshiftAttendance: v.mindshift.reduce(
      (sum: number, m: MindshiftRow) => sum + Number(m.attendance_count || 0),
      0,
    ),
    feedbackCount: feedback.count,
    feedbackAvg: feedback.count > 0 ? (feedback.sum / feedback.count).toFixed(1) : '—',
    bookQuarters: v.bookClub.length,
    bookCompleted: v.bookClub.filter((b: BookRow) => b.status === 'completed').length,
    campusSessions: v.campusSessions.length,
    campusStudents: v.campusStudents.length,
    digitalTotal: v.digitalSkills.length,
    digitalActive: v.digitalSkills.filter(
      (d: DigitalRow) => d.status === 'active' || d.status === 'enrolled',
    ).length,
    laptops: v.digitalSkills.filter((d: DigitalRow) => d.laptop_lent).length,
    programs: v.programs.length,
    programAttendance: v.programs.reduce(
      (sum: number, p: ProgramRow) => sum + Number(p.attendance_count || 0),
      0,
    ),
    programSouls: v.programs.reduce(
      (sum: number, p: ProgramRow) => sum + Number(p.souls_won || 0),
      0,
    ),
    programBlessings: v.programs.reduce(
      (sum: number, p: ProgramRow) =>
        sum +
        Number(p.blessings_salvation || 0) +
        Number(p.blessings_sanctification || 0) +
        Number(p.blessings_baptism_holy_ghost || 0) +
        Number(p.blessings_reanointing || 0) +
        Number(p.blessings_healing || 0) +
        Number(p.blessings_other || 0),
      0,
    ),
    purseAccounts: v.purse.length,
    purseBalance: new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      maximumFractionDigits: 0,
    }).format(
      v.purse.reduce((sum: number, a: PurseAccount) => sum + Number(a.balance || 0), 0),
    ),
    branchCoverage: v.coverage?.branches.covered ?? 0,
    branchTotal: v.coverage?.branches.total ?? 0,
    branchMissing: v.coverage?.branches.missing ?? 0,
    candidateTotal: v.trackers.secondary?.total ?? 0,
    undergradTotal: v.trackers.undergraduate?.total ?? 0,
    undergradByLevel: v.trackers.undergraduate?.byLevel ?? {},
    undergradByAdmissionYear: v.trackers.undergraduate?.byAdmissionYear ?? {},
    undergradByYearOnCampus: v.trackers.undergraduate?.byYearOnCampus ?? {},
    undergradByCampusMatch: v.trackers.undergraduate?.byCampusMatch ?? {},
    graduateTotal: v.trackers.graduates?.total ?? 0,
    examResults: v.trackers.exams?.resultsTotal ?? 0,
  }
})
</script>

<template>
  <div>
    <PageHeader
      title="Youth dashboard"
      description="Everything in Youth at a glance — Secretariat, Academics and Initiatives."
    />
    <YouthHubTabs active="/youth/dashboard" />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <template v-else-if="stats">
      <section class="mb-6">
        <div class="mb-2 flex items-center gap-2">
          <UIcon name="i-lucide-clipboard-list" class="size-4 text-primary-600" />
          <h2 class="text-sm font-semibold uppercase tracking-wide text-gray-500">
            1. Secretariat
          </h2>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ScoreCard
            label="Youth profiles"
            :value="s?.youthTotal ?? 0"
            accent="blue"
            hint="Youth register in scope"
            to="/youth"
          />
          <ScoreCard
            label="Youth officers"
            :value="s?.officerTotal ?? 0"
            accent="violet"
            :hint="`${stats.branchCoverage}/${stats.branchTotal} branches covered · ${stats.branchMissing} missing`"
            to="/youth/trackers/officers"
          />
          <ScoreCard
            label="Youth Purse"
            :value="stats.purseBalance"
            accent="green"
            :hint="`${stats.purseAccounts} purse account${stats.purseAccounts === 1 ? '' : 's'}`"
            to="/youth/purse"
          />
          <ScoreCard
            label="Monthly reports (this month)"
            :value="stats.reportsThisMonth"
            accent="amber"
            :hint="`${stats.missingBranches} branch${stats.missingBranches === 1 ? '' : 'es'} yet to submit · ${stats.youthAttendanceMonth} attendance`"
            to="/youth/monthly-reports"
          />
          <ScoreCard
            label="Special programs"
            :value="stats.programs"
            accent="rose"
            :hint="`${stats.programAttendance} attendance · ${stats.programBlessings} blessings · ${stats.programSouls} souls`"
            to="/youth/special-programs"
          />
        </div>
      </section>

      <section class="mb-6">
        <div class="mb-2 flex items-center gap-2">
          <UIcon name="i-lucide-graduation-cap" class="size-4 text-primary-600" />
          <h2 class="text-sm font-semibold uppercase tracking-wide text-gray-500">
            2. Academics
          </h2>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ScoreCard
            label="Candidate pipeline"
            :value="stats.candidateTotal"
            accent="blue"
            hint="Secondary candidates in scope"
            to="/youth/trackers/secondary"
          />
          <ScoreCard
            label="Higher education"
            :value="stats.undergradTotal"
            accent="violet"
            hint="Undergraduate students"
            to="/youth/trackers/undergraduate"
          />
          <ScoreCard
            label="Exam results"
            :value="stats.examResults"
            accent="green"
            hint="WAEC / UTME results recorded"
            to="/youth/trackers/exams"
          />
          <ScoreCard
            label="Academic reports"
            :value="stats.graduateTotal"
            accent="amber"
            hint="Graduates / NYSC tracked · open reports"
            to="/youth/trackers/reports"
          />
        </div>
        <UCard class="mt-3">
          <div class="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
            <div>
              <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Undergrad by admission year
              </p>
              <div class="mt-1 flex flex-wrap gap-1.5">
                <UBadge
                  v-for="entry in Object.entries(stats.undergradByAdmissionYear)"
                  :key="entry[0]"
                  color="info"
                  variant="subtle"
                >
                  {{ entry[0] }}: {{ entry[1] }}
                </UBadge>
                <span
                  v-if="Object.keys(stats.undergradByAdmissionYear).length === 0"
                  class="text-xs text-gray-400"
                >
                  None recorded
                </span>
              </div>
            </div>
            <div>
              <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Undergrad by level
              </p>
              <div class="mt-1 flex flex-wrap gap-1.5">
                <UBadge
                  v-for="entry in Object.entries(stats.undergradByLevel)"
                  :key="entry[0]"
                  color="neutral"
                  variant="subtle"
                >
                  {{ entry[0] }}: {{ entry[1] }}
                </UBadge>
                <span
                  v-if="Object.keys(stats.undergradByLevel).length === 0"
                  class="text-xs text-gray-400"
                >
                  None recorded
                </span>
              </div>
            </div>
            <div>
              <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Undergrad year on campus
              </p>
              <div class="mt-1 flex flex-wrap gap-1.5">
                <UBadge
                  v-for="entry in Object.entries(stats.undergradByYearOnCampus)"
                  :key="entry[0]"
                  color="success"
                  variant="subtle"
                >
                  Year {{ entry[0] }}: {{ entry[1] }}
                </UBadge>
                <span
                  v-if="Object.keys(stats.undergradByYearOnCampus).length === 0"
                  class="text-xs text-gray-400"
                >
                  None recorded
                </span>
              </div>
            </div>
            <div>
              <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Campus matching
              </p>
              <div class="mt-1 flex flex-wrap gap-1.5">
                <UBadge
                  v-for="entry in Object.entries(stats.undergradByCampusMatch)"
                  :key="entry[0]"
                  color="warning"
                  variant="subtle"
                >
                  {{ entry[0] }}: {{ entry[1] }}
                </UBadge>
                <span
                  v-if="Object.keys(stats.undergradByCampusMatch).length === 0"
                  class="text-xs text-gray-400"
                >
                  None recorded
                </span>
              </div>
            </div>
          </div>
        </UCard>
      </section>

      <section>
        <div class="mb-2 flex items-center gap-2">
          <UIcon name="i-lucide-sparkles" class="size-4 text-primary-600" />
          <h2 class="text-sm font-semibold uppercase tracking-wide text-gray-500">
            3. Initiatives
          </h2>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ScoreCard
            label="Careers & entrepreneurship"
            :value="stats.careers"
            accent="blue"
            :hint="`${stats.careerTrack} career · ${stats.entrepreneur} entrepreneur · ${stats.mentorship} need mentorship`"
            to="/youth/careers"
          />
          <ScoreCard
            label="MINDShift"
            :value="stats.mindshiftMonths"
            accent="violet"
            :hint="`Avg feedback ${stats.feedbackAvg}/5 · ${stats.feedbackCount} response${stats.feedbackCount === 1 ? '' : 's'} · ${stats.mindshiftAttendance} attendance`"
            to="/youth/mindshift"
          />
          <ScoreCard
            label="Book Club"
            :value="stats.bookQuarters"
            accent="green"
            :hint="`${stats.bookCompleted} completed quarter${stats.bookCompleted === 1 ? '' : 's'}`"
            to="/youth/book-club"
          />
          <ScoreCard
            label="Campus Forum"
            :value="stats.campusSessions"
            accent="amber"
            :hint="`${stats.campusStudents} campus student${stats.campusStudents === 1 ? '' : 's'}`"
            to="/youth/campus-forum"
          />
          <ScoreCard
            label="Digital Skills"
            :value="stats.digitalTotal"
            accent="rose"
            :hint="`${stats.digitalActive} active/enrolled · ${stats.laptops} laptop${stats.laptops === 1 ? '' : 's'} lent`"
            to="/youth/digital-skills"
          />
        </div>
      </section>
    </template>
  </div>
</template>
