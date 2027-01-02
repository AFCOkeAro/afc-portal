<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface EnrollmentRow {
  id: string
  person: string
  person_name: string | null
  cohort: string
  status: string
  soft_skills: string | null
  laptop_lent: boolean
  laptop_serial: string | null
  attendance_count: number
  notes: string | null
  branch_name: string | null
  zone_name: string | null
}

const { data, pending, error, refresh } = await useAsyncData('youth-digital-skills', () =>
  api.get<{ data: EnrollmentRow[] }>('/api/youth/digital-skills'),
)
const rows = computed<EnrollmentRow[]>(() => data.value?.data ?? [])
const search = ref('')
const statusFilter = ref('all')
const cohortFilter = ref('all')
const statusOptions = [
  { label: 'Enrolled', value: 'enrolled' },
  { label: 'Active', value: 'active' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
]
const cohortOptions = computed(() => [
  { label: 'All cohorts', value: 'all' },
  ...[...new Set(rows.value.map((r: EnrollmentRow) => r.cohort).filter(Boolean))].map(
    (c) => ({
      label: c,
      value: c,
    }),
  ),
])
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((row: EnrollmentRow) => {
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    if (cohortFilter.value !== 'all' && row.cohort !== cohortFilter.value) return false
    if (!q) return true
    return `${row.person_name ?? ''} ${row.cohort} ${row.soft_skills ?? ''} ${row.laptop_serial ?? ''} ${row.branch_name ?? ''} ${row.notes ?? ''}`
      .toLowerCase()
      .includes(q)
  })
})
const stats = computed(() => ({
  total: rows.value.length,
  active: rows.value.filter(
    (r: EnrollmentRow) => r.status === 'active' || r.status === 'enrolled',
  ).length,
  completed: rows.value.filter((r: EnrollmentRow) => r.status === 'completed').length,
  laptops: rows.value.filter((r: EnrollmentRow) => r.laptop_lent).length,
}))

const showForm = ref(false)
const editing = ref<EnrollmentRow | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  person: '',
  cohort: 'General',
  status: 'enrolled',
  soft_skills: '',
  laptop_lent: false,
  laptop_serial: '',
  attendance_count: 0,
  notes: '',
})
function openCreate(): void {
  editing.value = null
  Object.assign(form, {
    person: '',
    cohort: 'General',
    status: 'enrolled',
    soft_skills: '',
    laptop_lent: false,
    laptop_serial: '',
    attendance_count: 0,
    notes: '',
  })
  formError.value = ''
  showForm.value = true
}
function openEdit(row: EnrollmentRow): void {
  editing.value = row
  Object.assign(form, {
    person: row.person,
    cohort: row.cohort || 'General',
    status: row.status || 'enrolled',
    soft_skills: row.soft_skills ?? '',
    laptop_lent: row.laptop_lent === true,
    laptop_serial: row.laptop_serial ?? '',
    attendance_count: row.attendance_count ?? 0,
    notes: row.notes ?? '',
  })
  formError.value = ''
  showForm.value = true
}
async function save(): Promise<void> {
  formError.value = ''
  if (!form.person) {
    formError.value = 'Choose the school leaver / person.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/youth/digital-skills', {
      id: editing.value?.id,
      person: form.person,
      cohort: form.cohort.trim() || 'General',
      status: form.status,
      soft_skills: form.soft_skills.trim() || null,
      laptop_lent: form.laptop_lent,
      laptop_serial: form.laptop_serial.trim() || null,
      attendance_count: Number(form.attendance_count) || 0,
      notes: form.notes.trim() || null,
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value = cause instanceof Error ? cause.message : 'Could not save enrolment'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Digital Skills"
      description="Keep school leavers engaged while awaiting admission: Digital Skills Training cohorts, soft skills, attendance and laptop lending."
    >
      <template #actions>
        <UButton icon="i-lucide-plus" label="Add enrolment" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Enrolments" :value="stats.total" />
      <StatCard label="Enrolled / active" :value="stats.active" />
      <StatCard label="Completed" :value="stats.completed" />
      <StatCard label="Laptops lent" :value="stats.laptops" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load digital skills"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search person, cohort, skills…"
          aria-label="Search digital skills enrolments"
          class="sm:col-span-2"
        />
        <USelect
          v-model="statusFilter"
          :items="[{ label: 'Any status', value: 'all' }, ...statusOptions]"
          aria-label="Filter by status"
        />
        <USelect
          v-model="cohortFilter"
          :items="cohortOptions"
          aria-label="Filter by cohort"
        />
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
        No digital skills enrolments yet. Add a school leaver to start tracking
        engagement.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">School leaver</th>
              <th class="px-3 py-2 font-medium">Cohort</th>
              <th class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 font-medium">Soft skills</th>
              <th class="px-3 py-2 font-medium">Attendance</th>
              <th class="px-3 py-2 font-medium">Laptop</th>
              <th class="px-3 py-2 font-medium">Branch</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td class="px-3 py-2 font-medium">
                <NuxtLink :to="`/people/${r.person}`" class="hover:text-primary-600">{{
                  r.person_name ?? '—'
                }}</NuxtLink>
                <p v-if="r.notes" class="text-xs text-gray-500">{{ r.notes }}</p>
              </td>
              <td class="px-3 py-2">{{ r.cohort }}</td>
              <td class="px-3 py-2">
                <UBadge
                  :color="
                    r.status === 'completed'
                      ? 'success'
                      : r.status === 'dropped'
                        ? 'neutral'
                        : r.status === 'active'
                          ? 'info'
                          : 'warning'
                  "
                  variant="subtle"
                  >{{ r.status }}</UBadge
                >
              </td>
              <td class="px-3 py-2 text-xs">
                <p class="max-w-xs whitespace-pre-line text-gray-500">
                  {{ r.soft_skills || '—' }}
                </p>
              </td>
              <td class="px-3 py-2 tabular-nums">{{ r.attendance_count }}</td>
              <td class="px-3 py-2 text-xs">
                <UBadge v-if="r.laptop_lent" color="info" variant="subtle">Lent</UBadge>
                <p v-if="r.laptop_serial" class="mt-1 font-mono text-gray-500">
                  {{ r.laptop_serial }}
                </p>
                <span v-if="!r.laptop_lent && !r.laptop_serial" class="text-gray-400"
                  >—</span
                >
              </td>
              <td class="px-3 py-2">{{ r.branch_name || '—' }}</td>
              <td class="px-3 py-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  label="Edit"
                  @click="openEdit(r)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit enrolment' : 'Add enrolment'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="School leaver / person" class="sm:col-span-2" required>
            <EntitySelect
              v-if="!editing"
              v-model="form.person"
              :items="personOptions"
              server-search
              :loading="personPending"
              placeholder="Search person…"
              class="w-full"
              @update:search-term="onPersonSearch"
            />
            <p
              v-else
              class="rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
            >
              {{ editing.person_name }}
            </p>
          </UFormField>
          <UFormField label="Cohort"
            ><UInput v-model="form.cohort" class="w-full"
          /></UFormField>
          <UFormField label="Status"
            ><USelect v-model="form.status" :items="statusOptions" class="w-full"
          /></UFormField>
          <UFormField label="Soft skills" class="sm:col-span-2"
            ><UTextarea v-model="form.soft_skills" :rows="3" class="w-full"
          /></UFormField>
          <UFormField label="Attendance count"
            ><UInput
              v-model.number="form.attendance_count"
              type="number"
              min="0"
              class="w-full"
          /></UFormField>
          <UFormField label="Laptop serial"
            ><UInput v-model="form.laptop_serial" class="w-full"
          /></UFormField>
          <label class="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              v-model="form.laptop_lent"
              type="checkbox"
              class="size-4 accent-primary-600"
            />
            Laptop lent to participant
          </label>
          <UFormField label="Notes" class="sm:col-span-2"
            ><UTextarea v-model="form.notes" :rows="3" class="w-full"
          /></UFormField>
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
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save enrolment"
            :loading="saving"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
