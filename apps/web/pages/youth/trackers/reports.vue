<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  YOUTH_SECONDARY_CLASS_LABELS,
  YOUTH_SECONDARY_DEPARTMENT_LABELS,
  YOUTH_POC_ROLE_LABELS,
} from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface CountRow {
  label: string
  count: number
}
interface ExamLite {
  exam: string
  exam_year: number | null
  status: string
  breakdown?: {
    credits: number
    fiveCredits: boolean
    englishCredit: boolean
    mathsCredit: boolean
    totalScore: number | null
  }
}
interface AdmissionLite {
  status: string
  institution: string | null
  course: string | null
  five_credits: boolean
}
interface CampusLite {
  id: string
  person_name: string | null
  institution_name: string | null
  level: string | null
  status: string
  afcf_handshake_status: string | null
  nysc_status: string | null
  afcmf_linked: boolean | null
  branch_name: string | null
}
interface ChecklistLite {
  person_name: string | null
  progress: { done: number; total: number; percent: number }
}
interface PocLite {
  role: string
  branch_name: string | null
  status: string
}

const { data, pending, error } = await useAsyncData(
  'youth-trackers-reports',
  async () => {
    const [secondary, exams, admissions, undergrad, graduates, checklists, pocs] =
      await Promise.all([
        api.get<{ data: Array<Record<string, unknown>> }>(
          '/api/youth/trackers/secondary',
        ),
        api.get<{ data: ExamLite[] }>('/api/youth/trackers/exams'),
        api.get<{ data: AdmissionLite[] }>('/api/youth/trackers/admissions'),
        api.get<{ data: CampusLite[] }>('/api/youth/trackers/undergraduate'),
        api.get<{ data: CampusLite[] }>('/api/youth/trackers/graduates'),
        api.get<{ data: ChecklistLite[] }>('/api/youth/trackers/checklists'),
        api.get<{ data: PocLite[] }>('/api/youth/pocs'),
      ])
    return {
      secondary: secondary.data ?? [],
      exams: exams.data ?? [],
      admissions: admissions.data ?? [],
      undergrad: undergrad.data ?? [],
      graduates: graduates.data ?? [],
      checklists: checklists.data ?? [],
      pocs: pocs.data ?? [],
    }
  },
)

function countBy<T>(
  list: T[],
  keyFn: (row: T) => string,
  labelFn: (key: string) => string = (k) => k,
): CountRow[] {
  const map = new Map<string, number>()
  for (const row of list) {
    const raw = keyFn(row)
    map.set(raw, (map.get(raw) ?? 0) + 1)
  }
  return [...map.entries()]
    .map(([label, count]) => ({ label: labelFn(label), count }))
    .sort((a, b) => b.count - a.count)
}

const secondaryByClass = computed<CountRow[]>(() =>
  countBy(
    data.value?.secondary ?? [],
    (r: Record<string, unknown>) => String(r.secondary_class ?? 'not_set'),
    (k: string) => YOUTH_SECONDARY_CLASS_LABELS[k] ?? 'Not set',
  ),
)
const secondaryByDept = computed<CountRow[]>(() =>
  countBy(
    data.value?.secondary ?? [],
    (r: Record<string, unknown>) => String(r.secondary_department ?? 'not_set'),
    (k: string) => YOUTH_SECONDARY_DEPARTMENT_LABELS[k] ?? 'Not set',
  ),
)

const waecRows = computed<ExamLite[]>(() =>
  (data.value?.exams ?? []).filter((r: ExamLite) => r.exam === 'waec'),
)
const utmeRows = computed<ExamLite[]>(() =>
  (data.value?.exams ?? []).filter((r: ExamLite) => r.exam === 'utme'),
)
const waecSummary = computed(() => {
  const rows = waecRows.value
  const credits = rows.map((r: ExamLite) => r.breakdown?.credits ?? 0)
  return {
    total: rows.length,
    fiveCredits: rows.filter((r: ExamLite) => r.breakdown?.fiveCredits).length,
    english: rows.filter((r: ExamLite) => r.breakdown?.englishCredit).length,
    maths: rows.filter((r: ExamLite) => r.breakdown?.mathsCredit).length,
    avgCredits:
      credits.length > 0
        ? Math.round(
            (credits.reduce((a: number, b: number) => a + b, 0) / credits.length) * 10,
          ) / 10
        : 0,
  }
})
const utmeSummary = computed(() => {
  const totals = utmeRows.value
    .map((r: ExamLite) => r.breakdown?.totalScore ?? 0)
    .filter((n: number) => n > 0)
  return {
    total: utmeRows.value.length,
    avg:
      totals.length > 0
        ? Math.round(totals.reduce((a: number, b: number) => a + b, 0) / totals.length)
        : 0,
    best: totals.length > 0 ? Math.max(...totals) : 0,
  }
})
const examsByYear = computed<CountRow[]>(() =>
  countBy(data.value?.exams ?? [], (r: ExamLite) => String(r.exam_year ?? 'unknown')),
)

const admissionsByStatus = computed<CountRow[]>(() =>
  countBy(data.value?.admissions ?? [], (r: AdmissionLite) => r.status),
)
const admissionsByInstitution = computed<CountRow[]>(() =>
  countBy(
    data.value?.admissions ?? [],
    (r: AdmissionLite) => r.institution ?? 'Not recorded',
  ),
)
const admissionsFiveCredits = computed(
  () =>
    (data.value?.admissions ?? []).filter((r: AdmissionLite) => r.five_credits).length,
)

const undergradByInstitution = computed<CountRow[]>(() =>
  countBy(
    data.value?.undergrad ?? [],
    (r: CampusLite) => r.institution_name ?? 'Not recorded',
  ),
)
const undergradByLevel = computed<CountRow[]>(() =>
  countBy(data.value?.undergrad ?? [], (r: CampusLite) => r.level ?? 'unknown'),
)
const undergradByAfcf = computed<CountRow[]>(() =>
  countBy(
    data.value?.undergrad ?? [],
    (r: CampusLite) => r.afcf_handshake_status ?? 'not_contacted',
  ),
)

const gradByNysc = computed<CountRow[]>(() =>
  countBy(
    data.value?.graduates ?? [],
    (r: CampusLite) => r.nysc_status ?? 'not_deployed',
  ),
)
const gradAfcmf = computed(
  () =>
    (data.value?.graduates ?? []).filter((r: CampusLite) => r.afcmf_linked === true)
      .length,
)

const checklistAverage = computed(() => {
  const rows = data.value?.checklists ?? []
  if (rows.length === 0) return 0
  return Math.round(
    rows.reduce((acc: number, r: ChecklistLite) => acc + (r.progress?.percent ?? 0), 0) /
      rows.length,
  )
})
const pocsByRole = computed<CountRow[]>(() =>
  countBy(
    data.value?.pocs ?? [],
    (r: PocLite) => r.role,
    (k: string) => YOUTH_POC_ROLE_LABELS[k] ?? k,
  ),
)

function exportTable(filename: string, headers: string[], rows: CountRow[]): void {
  downloadCsv(
    `youth-report-${filename}-${new Date().toISOString().slice(0, 10)}.csv`,
    headers,
    rows.map((r) => [r.label, r.count]),
  )
}
</script>

<template>
  <div>
    <PageHeader
      title="Youth tracker reports"
      description="Summary reporting across the secondary, exam, admission, undergraduate, graduate, checklist and POC trackers — each table exports to CSV."
    />
    <SectionHubTabs group="youth" active="/youth/trackers" />
    <YouthTrackerTabs active="/youth/trackers/reports" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load reports"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <div v-else-if="data" class="grid gap-4 lg:grid-cols-2">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Secondary by class</h2>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="CSV"
              @click="
                exportTable('secondary-by-class', ['class', 'count'], secondaryByClass)
              "
            />
          </div>
        </template>
        <ul class="space-y-1 text-sm">
          <li
            v-for="row in secondaryByClass"
            :key="row.label"
            class="flex justify-between"
          >
            <span>{{ row.label }}</span>
            <span class="font-medium tabular-nums">{{ row.count }}</span>
          </li>
        </ul>
        <div class="mt-3 border-t pt-3">
          <div class="mb-1 flex items-center justify-between">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              By department
            </h3>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-download"
              label="CSV"
              @click="
                exportTable(
                  'secondary-by-department',
                  ['department', 'count'],
                  secondaryByDept,
                )
              "
            />
          </div>
          <ul class="space-y-1 text-sm">
            <li
              v-for="row in secondaryByDept"
              :key="row.label"
              class="flex justify-between"
            >
              <span>{{ row.label }}</span>
              <span class="font-medium tabular-nums">{{ row.count }}</span>
            </li>
          </ul>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">WAEC / UTME outcomes</h2>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="CSV"
              @click="exportTable('exams-by-year', ['year', 'count'], examsByYear)"
            />
          </div>
        </template>
        <div class="grid grid-cols-2 gap-3 text-sm">
          <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
            <p class="text-xs text-gray-500">WAEC candidates</p>
            <p class="text-2xl font-bold tabular-nums">{{ waecSummary.total }}</p>
            <p class="text-xs text-gray-500">
              {{ waecSummary.fiveCredits }} with 5 credits (Eng + Maths) · avg
              {{ waecSummary.avgCredits }} credits
            </p>
          </div>
          <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
            <p class="text-xs text-gray-500">UTME candidates</p>
            <p class="text-2xl font-bold tabular-nums">{{ utmeSummary.total }}</p>
            <p class="text-xs text-gray-500">
              avg {{ utmeSummary.avg }} · best {{ utmeSummary.best }}
            </p>
          </div>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Admissions by institution</h2>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="CSV"
              @click="
                exportTable(
                  'admissions-by-institution',
                  ['institution', 'count'],
                  admissionsByInstitution,
                )
              "
            />
          </div>
        </template>
        <p class="mb-2 text-xs text-gray-500">
          {{ admissionsFiveCredits }} of {{ data.admissions.length }} admission records
          have the 5-credit WAEC rule (incl. English & Maths).
        </p>
        <ul class="space-y-1 text-sm">
          <li
            v-for="row in admissionsByInstitution.slice(0, 10)"
            :key="row.label"
            class="flex justify-between"
          >
            <span class="truncate">{{ row.label }}</span>
            <span class="font-medium tabular-nums">{{ row.count }}</span>
          </li>
        </ul>
        <div class="mt-3 flex flex-wrap gap-2">
          <UBadge
            v-for="row in admissionsByStatus"
            :key="row.label"
            color="neutral"
            variant="subtle"
          >
            {{ row.label }}: {{ row.count }}
          </UBadge>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Undergraduates</h2>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="CSV"
              @click="
                exportTable(
                  'undergraduates-by-institution',
                  ['institution', 'count'],
                  undergradByInstitution,
                )
              "
            />
          </div>
        </template>
        <p class="mb-2 text-xs text-gray-500">
          {{ data.undergrad.length }} undergraduates · by AFCF handshake:
          <span v-for="row in undergradByAfcf" :key="row.label" class="mr-2">
            {{ row.label }} {{ row.count }}
          </span>
        </p>
        <ul class="space-y-1 text-sm">
          <li
            v-for="row in undergradByInstitution.slice(0, 10)"
            :key="row.label"
            class="flex justify-between"
          >
            <span class="truncate">{{ row.label }}</span>
            <span class="font-medium tabular-nums">{{ row.count }}</span>
          </li>
        </ul>
        <div class="mt-3 flex flex-wrap gap-2">
          <UBadge
            v-for="row in undergradByLevel"
            :key="row.label"
            color="neutral"
            variant="subtle"
          >
            {{ row.label }}: {{ row.count }}
          </UBadge>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Graduates & NYSC</h2>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="CSV"
              @click="
                exportTable('graduates-by-nysc', ['nysc_stage', 'count'], gradByNysc)
              "
            />
          </div>
        </template>
        <p class="mb-2 text-xs text-gray-500">
          {{ data.graduates.length }} graduates · {{ gradAfcmf }} AFCMF handshake
        </p>
        <ul class="space-y-1 text-sm">
          <li v-for="row in gradByNysc" :key="row.label" class="flex justify-between">
            <span>{{ row.label }}</span>
            <span class="font-medium tabular-nums">{{ row.count }}</span>
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Candidate checklist & POCs</h2>
          </div>
        </template>
        <p class="text-sm">
          Average checklist completion:
          <strong>{{ checklistAverage }}%</strong> across
          {{ data.checklists.length }} candidates.
        </p>
        <p class="mt-2 text-xs text-gray-500">POCs recorded: {{ data.pocs.length }}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <UBadge
            v-for="row in pocsByRole"
            :key="row.label"
            color="neutral"
            variant="subtle"
          >
            {{ row.label }}: {{ row.count }}
          </UBadge>
        </div>
      </UCard>
    </div>
  </div>
</template>
