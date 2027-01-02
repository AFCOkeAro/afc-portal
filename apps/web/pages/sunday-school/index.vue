<script setup lang="ts">
import { COLLECTIONS, ELEMENTARY_MAX_AGE, resolveSundaySchoolAgeBand } from '@afc/shared'
import type { BranchSummary, Paginated, SundaySchoolClassRow } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const searchInput = ref('')
const search = ref('')

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}
const branch = ref(queryParam('branch') ?? 'all')
const status = ref(queryParam('status') ?? 'active')
const page = ref(1)
const limit = 25

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

watch([status, branch, search], () => {
  page.value = 1
})

/** Same-page strip navigation (AFC-588 pattern): query-only link, sync the filter. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const statusNext = typeof next.status === 'string' ? next.status : null
    status.value = statusNext ?? 'active'
  },
)

const query = computed(() => ({
  page: page.value,
  limit,
  ...(search.value ? { search: search.value } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'sunday-school-list',
  () =>
    api.get<Paginated<SundaySchoolClassRow>>('/api/sunday-school', {
      query: query.value,
    }),
  { watch: [query] },
)

const branches = await useAsyncData('sunday-school-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

const rows = computed(() => data.value?.data ?? [])
const total = computed(() => data.value?.meta.total ?? 0)

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
const classColumns: TableColumnDef<SundaySchoolClassRow>[] = [
  { key: 'class', label: 'Class', value: (r) => r.class_name ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? 'Area class' },
  { key: 'section', label: 'Section', value: (r) => r.level ?? '' },
  { key: 'ages', label: 'Ages', value: (r) => ageBandLabel(r) },
  { key: 'language', label: 'Language', value: (r) => languageLabel(r.language) },
  {
    key: 'audience',
    label: 'Audience',
    value: (r) =>
      r.gender === 'male' ? 'Male' : r.gender === 'female' ? 'Female' : 'All',
  },
  { key: 'enrolled', label: 'Enrolled', value: (r) => r.students_count ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
]
const {
  visibleKeys: classVisibleKeys,
  orderedVisibleColumns: classVisibleColumns,
  isVisible: classColumnVisible,
} = useColumnVisibility('sunday-school-classes', classColumns)

const exportingClasses = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportClassesCsv(): Promise<void> {
  exportingClasses.value = true
  try {
    const all = await fetchAllPages<SundaySchoolClassRow>((page) =>
      api.get<Paginated<SundaySchoolClassRow>>('/api/sunday-school', {
        query: { ...query.value, page, limit: 200 },
      }),
    )
    const cols: TableColumnDef<SundaySchoolClassRow>[] = classVisibleColumns.value
    downloadCsv(
      `sunday-school-classes-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingClasses.value = false
  }
}
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const statusOptions = [
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
  { label: 'Any status', value: 'all' },
]

const levelOptions = [
  { label: 'Elementary (2–13)', value: 'elementary' },
  { label: 'Junior (fixed 13–17)', value: 'junior' },
  { label: 'Senior (fixed 18+)', value: 'senior' },
]
const languageOptions = [
  { label: 'English', value: 'english' },
  { label: 'Yoruba', value: 'yoruba' },
  { label: 'Igbo', value: 'igbo' },
  { label: 'Sign Language', value: 'sign_language' },
  { label: 'Other', value: 'other' },
]
const genderOptions = [
  { label: 'All', value: 'all' },
  { label: 'Male only', value: 'male' },
  { label: 'Female only', value: 'female' },
]

function ageBandLabel(row: SundaySchoolClassRow): string {
  if (row.age_min != null && row.age_max != null) return `${row.age_min}–${row.age_max}`
  if (row.age_min != null) return `${row.age_min}+`
  if (row.age_max != null) return `Up to ${row.age_max}`
  return 'All ages'
}

function languageLabel(value: string | null | undefined): string {
  return languageOptions.find((o) => o.value === value)?.label ?? value ?? '—'
}

/** Create-class form (branches create their own classes, Dec 2026). */
const showClassForm = ref(false)
const creatingClass = ref(false)
const createClassError = ref('')
const classForm = ref({
  class_name: '',
  branch: '',
  level: 'elementary',
  age_min: '2',
  age_max: '13',
  language: 'english',
  gender: 'all',
})
function applyClassAgeBand(level: string): void {
  if (level === 'junior') {
    classForm.value.age_min = '13'
    classForm.value.age_max = '17'
  } else if (level === 'senior') {
    classForm.value.age_min = '18'
    classForm.value.age_max = ''
  } else {
    classForm.value.age_min = '2'
    classForm.value.age_max = String(ELEMENTARY_MAX_AGE)
  }
}
watch(
  () => classForm.value.level,
  (level: string, oldLevel: string) => {
    if (level !== oldLevel) applyClassAgeBand(level)
  },
)
const createBranchOptions = computed(() => [
  { label: 'Area-wide (no branch)', value: '' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

function ageInputToNumber(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  const num = Number(trimmed)
  return Number.isFinite(num) ? Math.round(num) : null
}

async function createClass(): Promise<void> {
  creatingClass.value = true
  createClassError.value = ''
  try {
    const band = resolveSundaySchoolAgeBand({
      level: classForm.value.level || null,
      age_min: ageInputToNumber(classForm.value.age_min),
      age_max: ageInputToNumber(classForm.value.age_max),
    })
    await api.post('/api/sunday-school', {
      class_name: classForm.value.class_name.trim(),
      branch: classForm.value.branch || null,
      level: classForm.value.level || null,
      age_min: band.age_min ?? null,
      age_max: band.age_max ?? null,
      language: classForm.value.language || null,
      gender: classForm.value.gender,
    })
    showClassForm.value = false
    classForm.value.class_name = ''
    await refresh()
  } catch (error) {
    createClassError.value = (error as Error).message
  } finally {
    creatingClass.value = false
  }
}

/** Sunday registers: pick a Sunday, map a teacher, open the register. */
function lastSundayIso(): string {
  const today = new Date()
  today.setDate(today.getDate() - today.getDay())
  return today.toISOString().slice(0, 10)
}
const registerDate = ref(lastSundayIso())
const { data: teachersData, pending: teachersPending } = await useAsyncData(
  'sunday-school-teacher-options',
  () =>
    api.get<{ data: Array<{ id: string; name: string }> }>('/api/sunday-school/teachers'),
)
const teacherOptions = computed(() =>
  (teachersData.value?.data ?? []).map((t: { id: string; name: string }) => ({
    label: t.name,
    value: t.id,
  })),
)
const teacherByClass = ref<Record<string, string>>({})
const openingRegister = ref('')
const registerError = ref('')

const { data: registerClassesData } = await useAsyncData(
  'sunday-school-register-classes',
  () =>
    api.get<Paginated<SundaySchoolClassRow>>('/api/sunday-school', {
      query: { limit: 100, status: 'active' },
    }),
)
const registerClasses = computed(() => registerClassesData.value?.data ?? [])

const { data: recentRegistersData, refresh: refreshRegisters } = await useAsyncData(
  'sunday-school-recent-registers',
  () =>
    api.get<{
      data: Array<{
        id: string
        class_name: string | null
        service_date: string
        teacher_name: string | null
        present_count: number
      }>
      meta: { total: number }
    }>('/api/sunday-school/registers', { query: { limit: 10 } }),
)
const recentRegisters = computed(() => recentRegistersData.value?.data ?? [])

const runningGraduations = ref(false)
const graduationMessage = ref('')
async function runGraduations(): Promise<void> {
  runningGraduations.value = true
  graduationMessage.value = ''
  try {
    const res = await api.post<{
      data: {
        moved: Array<{ person: string; from: string; to: string; age: number }>
        stuck: Array<{ person: string; reason: string }>
      }
    }>('/api/sunday-school/graduation', {
      branch: branch.value !== 'all' ? branch.value : undefined,
    })
    const moved = res.data.moved.length
    const stuck = res.data.stuck.length
    graduationMessage.value = `Graduations checked: ${moved} moved to their next class${stuck > 0 ? `, ${stuck} could not be placed (no matching class or no date of birth)` : ''}.`
    await Promise.all([refresh(), refreshRegisters()])
  } catch (error) {
    graduationMessage.value = (error as Error).message
  } finally {
    runningGraduations.value = false
  }
}

async function openRegister(classId: string): Promise<void> {
  openingRegister.value = classId
  registerError.value = ''
  try {
    const res = await api.post<{ data: { id: string } }>('/api/sunday-school/registers', {
      class: classId,
      service_date: registerDate.value,
      teacher_person: teacherByClass.value[classId] || null,
    })
    await navigateTo(`/sunday-school/registers/${res.data.id}`)
  } catch (error) {
    registerError.value = (error as Error).message
  } finally {
    openingRegister.value = ''
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Sunday School"
      description="Branch classes by section, age, language and audience. Enrolment is strictly by age; teachers are mapped per Sunday on the register."
    >
      <template #actions>
        <UButton
          to="/sunday-school/kiosk"
          color="neutral"
          variant="outline"
          icon="i-lucide-clipboard-check"
          label="Attendance kiosk"
        />
        <UButton
          to="/sunday-school/teaching-roster"
          color="neutral"
          variant="outline"
          icon="i-lucide-user-check"
          label="Weekly teaching roster"
        />
        <UButton
          to="/sunday-school/teachers-conference"
          color="neutral"
          variant="outline"
          icon="i-lucide-users"
          label="Teacher's Conference"
        />
        <PermissionGate :collection="COLLECTIONS.sundaySchoolClasses" action="create">
          <UButton
            label="New class"
            icon="i-lucide-plus"
            @click="showClassForm = !showClassForm"
          />
        </PermissionGate>
      </template>
    </PageHeader>

    <UModal v-model:open="showClassForm" title="Create a class" :dismissible="false">
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Class name">
            <UInput
              v-model="classForm.class_name"
              placeholder="e.g. Junior English Male"
              class="w-full"
              aria-label="Class name"
            />
          </UFormField>
          <UFormField label="Branch">
            <EntitySelect
              v-model="classForm.branch"
              :items="createBranchOptions"
              placeholder="Select branch…"
              class="w-full"
              aria-label="Class branch"
            />
          </UFormField>
          <UFormField label="Section">
            <USelect
              v-model="classForm.level"
              :items="levelOptions"
              class="w-full"
              aria-label="Class section"
            />
          </UFormField>
          <template v-if="classForm.level === 'elementary'">
            <UFormField label="Age from">
              <UInput
                v-model="classForm.age_min"
                type="number"
                min="0"
                :max="ELEMENTARY_MAX_AGE"
                placeholder="e.g. 2"
                class="w-full"
                aria-label="Minimum age"
              />
            </UFormField>
            <UFormField label="Age to (max 13)">
              <UInput
                v-model="classForm.age_max"
                type="number"
                min="0"
                :max="ELEMENTARY_MAX_AGE"
                placeholder="13"
                class="w-full"
                aria-label="Maximum age"
              />
            </UFormField>
          </template>
          <p
            v-else
            class="sm:col-span-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-950 dark:text-gray-300"
          >
            {{
              classForm.level === 'junior'
                ? 'Junior classes are fixed at ages 13–17.'
                : 'Senior classes are fixed at ages 18 and above.'
            }}
          </p>
          <UFormField label="Language">
            <USelect
              v-model="classForm.language"
              :items="languageOptions"
              class="w-full"
              aria-label="Teaching language"
            />
          </UFormField>
          <UFormField label="Audience">
            <USelect
              v-model="classForm.gender"
              :items="genderOptions"
              class="w-full"
              aria-label="Class audience"
            />
          </UFormField>
        </div>
        <UAlert
          v-if="createClassError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not create the class"
          :description="createClassError"
        />
        <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Tip: only Elementary classes choose an age range (maximum age 13); Junior
          (13–17) and Senior (18+) are fixed. The teacher is mapped per Sunday on the
          register.
        </p>
        <div class="mt-4 flex justify-end gap-2">
          <UButton
            label="Create class"
            icon="i-lucide-plus"
            :loading="creatingClass"
            :disabled="!classForm.class_name.trim()"
            @click="createClass"
          />
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showClassForm = false"
          />
        </div>
      </template>
    </UModal>
    <SectionHubTabs group="sunday_school" active="dashboard" />

    <PermissionGate :collection="COLLECTIONS.sundaySchoolClasses" action="read">
      <UCard>
        <div class="grid gap-3 sm:grid-cols-3">
          <UInput
            v-model="searchInput"
            icon="i-lucide-search"
            placeholder="Search classes"
            aria-label="Search classes"
          />
          <EntitySelect
            v-model="branch"
            :items="branchOptions"
            placeholder="Select branch…"
            aria-label="Filter by branch"
            class="w-full"
          />
          <USelect v-model="status" :items="statusOptions" class="w-full" />
        </div>

        <UAlert
          v-if="error"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not load classes"
          :description="error.message"
        />

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <ColumnVisibilityMenu v-model="classVisibleKeys" :columns="classColumns" />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export CSV"
            :loading="exportingClasses"
            aria-label="Export filtered Sunday School classes as CSV"
            @click="exportClassesCsv"
          />
        </div>

        <div
          v-if="pending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="mt-8 flex justify-center py-10"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>

        <EmptyState
          v-else-if="rows.length === 0"
          title="No classes match these filters"
          description="No Sunday School classes in scope."
        />

        <div v-else class="mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th v-if="classColumnVisible('class')" class="px-3 py-2 font-medium">
                  Class
                </th>
                <th v-if="classColumnVisible('branch')" class="px-3 py-2 font-medium">
                  Branch
                </th>
                <th v-if="classColumnVisible('section')" class="px-3 py-2 font-medium">
                  Section
                </th>
                <th v-if="classColumnVisible('ages')" class="px-3 py-2 font-medium">
                  Ages
                </th>
                <th v-if="classColumnVisible('language')" class="px-3 py-2 font-medium">
                  Language
                </th>
                <th v-if="classColumnVisible('audience')" class="px-3 py-2 font-medium">
                  Audience
                </th>
                <th v-if="classColumnVisible('enrolled')" class="px-3 py-2 font-medium">
                  Enrolled
                </th>
                <th v-if="classColumnVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
                <th class="px-3 py-2"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="row in rows"
                :key="row.id"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td v-if="classColumnVisible('class')" class="px-3 py-3">
                  <NuxtLink
                    :to="`/sunday-school/${row.id}`"
                    class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                  >
                    {{ row.class_name }}
                  </NuxtLink>
                </td>
                <td
                  v-if="classColumnVisible('branch')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.branch_name || 'Area class' }}
                </td>
                <td
                  v-if="classColumnVisible('section')"
                  class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
                >
                  {{ row.level || '—' }}
                </td>
                <td
                  v-if="classColumnVisible('ages')"
                  class="px-3 py-3 whitespace-nowrap text-gray-600 dark:text-gray-300"
                >
                  {{ ageBandLabel(row) }}
                </td>
                <td
                  v-if="classColumnVisible('language')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ languageLabel(row.language) }}
                </td>
                <td
                  v-if="classColumnVisible('audience')"
                  class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
                >
                  {{
                    row.gender === 'male'
                      ? 'Male'
                      : row.gender === 'female'
                        ? 'Female'
                        : 'All'
                  }}
                </td>
                <td
                  v-if="classColumnVisible('enrolled')"
                  class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
                >
                  {{ row.students_count ?? '—' }}
                </td>
                <td
                  v-if="classColumnVisible('status')"
                  class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
                >
                  {{ row.status }}
                </td>
                <td class="px-3 py-3 text-right">
                  <UButton
                    :to="`/sunday-school/${row.id}`"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    icon="i-lucide-arrow-right"
                    aria-label="Open class"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
          <p class="text-gray-500 dark:text-gray-400">
            {{ total }} classes · page {{ page }} of {{ pageCount }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              label="Previous"
              :disabled="page <= 1"
              @click="page -= 1"
            />
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              label="Next"
              :disabled="page >= pageCount"
              @click="page += 1"
            />
          </div>
        </div>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">Sunday registers</h2>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-graduation-cap"
              label="Run graduations"
              :loading="runningGraduations"
              aria-label="Move students who aged out of their class band"
              @click="runGraduations"
            />
            <UFormField label="Sunday">
              <UInput
                v-model="registerDate"
                type="date"
                aria-label="Register Sunday date"
              />
            </UFormField>
          </div>
        </template>
        <p class="text-sm text-gray-500 dark:text-gray-400">
          Map a teacher to each class for this Sunday (no permanent class teachers), then
          open the register to mark attendance.
        </p>
        <UAlert
          v-if="graduationMessage"
          class="mt-3"
          color="success"
          variant="subtle"
          :title="graduationMessage"
        />
        <UAlert
          v-if="registerError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not open the register"
          :description="registerError"
        />
        <ul
          v-if="registerClasses.length > 0"
          class="mt-3 divide-y divide-gray-100 text-sm dark:divide-gray-800"
        >
          <li
            v-for="cls in registerClasses"
            :key="cls.id"
            class="flex flex-wrap items-center gap-2 py-2"
          >
            <NuxtLink
              :to="`/sunday-school/${cls.id}`"
              class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
            >
              {{ cls.class_name }}
            </NuxtLink>
            <span class="text-xs text-gray-500 dark:text-gray-400">
              {{ cls.branch_name || 'Area class' }} · {{ ageBandLabel(cls) }}
            </span>
            <span class="ms-auto flex items-center gap-2">
              <EntitySelect
                :model-value="teacherByClass[cls.id] ?? ''"
                :items="teacherOptions"
                placeholder="Teacher of the day…"
                :loading="teachersPending"
                class="w-56"
                :aria-label="`Teacher for ${cls.class_name}`"
                @update:model-value="(v: string) => (teacherByClass[cls.id] = v)"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-clipboard-list"
                label="Open register"
                :loading="openingRegister === cls.id"
                @click="openRegister(cls.id)"
              />
            </span>
          </li>
        </ul>
        <div v-if="recentRegisters.length > 0" class="mt-4">
          <h3 class="text-xs font-bold uppercase tracking-wide text-gray-500">
            Recent registers
          </h3>
          <ul class="mt-2 space-y-1 text-sm">
            <li v-for="reg in recentRegisters" :key="reg.id">
              <NuxtLink
                :to="`/sunday-school/registers/${reg.id}`"
                class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
              >
                {{ reg.service_date }} — {{ reg.class_name || 'Class' }}
              </NuxtLink>
              <span class="text-gray-500 dark:text-gray-400">
                · {{ reg.teacher_name || 'No teacher mapped' }} ·
                {{ reg.present_count }} present
              </span>
            </li>
          </ul>
        </div>
      </UCard>

      <div class="mt-4 flex justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          label="Refresh"
          icon="i-lucide-refresh-cw"
          @click="refresh()"
        />
      </div>
    </PermissionGate>
  </div>
</template>
