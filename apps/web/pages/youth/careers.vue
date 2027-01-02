<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface CareerRow {
  id: string
  person: string
  person_name: string | null
  track: 'career' | 'entrepreneur' | 'both'
  career_interest: string | null
  industry: string | null
  employer: string | null
  job_title: string | null
  skills: string | null
  mentorship_needed: boolean
  cv_ready: boolean
  business_name: string | null
  business_sector: string | null
  business_stage: string | null
  business_registered: boolean
  funding_needs: string | null
  mentor_name: string | null
  notes: string | null
  pbj_category: string | null
  pbj_registered: boolean
  open_to_mentor: boolean
  pbj_notes: string | null
  status: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  updated_at: string | null
  source?: string
  employment_status?: string | null
  professional_status?: string | null
  is_entrepreneur?: boolean
}

const { data, pending, error, refresh } = await useAsyncData('youth-careers', () =>
  api.get<{ data: CareerRow[] }>('/api/youth/careers'),
)
const rows = computed<CareerRow[]>(() => data.value?.data ?? [])
const search = ref('')
const trackFilter = ref('all')
const zoneFilter = ref('all')

const TRACK_LABELS: Record<string, string> = {
  career: 'Career pathways',
  entrepreneur: 'Entrepreneurs',
  both: 'Career + Entrepreneur',
}
const PBJ_LABELS: Record<string, string> = {
  professional: 'Professional',
  business_owner: 'Business owner',
  job_seeker: 'Job seeker',
}
const STAGE_LABELS: Record<string, string> = {
  idea: 'Idea stage',
  startup: 'Startup',
  growing: 'Growing',
  established: 'Established',
}
const zoneOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const row of rows.value)
    if (row.zone) seen.set(row.zone, row.zone_name ?? row.zone)
  return [
    { label: 'All zones', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})
const filtered = computed<CareerRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((row: CareerRow) => {
    if (trackFilter.value !== 'all' && row.track !== trackFilter.value) return false
    if (zoneFilter.value !== 'all' && row.zone !== zoneFilter.value) return false
    if (!q) return true
    const hay =
      `${row.person_name ?? ''} ${row.career_interest ?? ''} ${row.industry ?? ''} ${row.employer ?? ''} ${row.job_title ?? ''} ${row.skills ?? ''} ${row.business_name ?? ''} ${row.business_sector ?? ''} ${row.branch_name ?? ''} ${row.pbj_category ?? ''}`.toLowerCase()
    return hay.includes(q)
  })
})
const stats = computed(() => ({
  total: rows.value.length,
  career: rows.value.filter((r: CareerRow) => r.track === 'career' || r.track === 'both')
    .length,
  entrepreneur: rows.value.filter(
    (r: CareerRow) => r.track === 'entrepreneur' || r.track === 'both',
  ).length,
  mentorship: rows.value.filter((r: CareerRow) => r.mentorship_needed).length,
}))

const columns: TableColumnDef<CareerRow>[] = [
  { key: 'person', label: 'Youth', value: (r) => r.person_name ?? '' },
  { key: 'track', label: 'Track', value: (r) => TRACK_LABELS[r.track] ?? r.track },
  {
    key: 'career',
    label: 'Career pathway',
    value: (r) =>
      [r.job_title, r.employer, r.industry, r.career_interest]
        .filter(Boolean)
        .join(' · '),
  },
  {
    key: 'business',
    label: 'Business',
    value: (r) =>
      [
        r.business_name,
        r.business_sector,
        r.business_stage ? (STAGE_LABELS[r.business_stage] ?? r.business_stage) : '',
        r.business_registered ? 'Registered' : '',
      ]
        .filter(Boolean)
        .join(' · '),
  },
  {
    key: 'support',
    label: 'Support needs',
    value: (r) =>
      [
        r.mentorship_needed ? 'Mentorship needed' : '',
        r.cv_ready ? 'CV ready' : '',
        r.funding_needs ? `Funding: ${r.funding_needs}` : '',
        r.mentor_name ? `Mentor: ${r.mentor_name}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
  },
  {
    key: 'pbj',
    label: 'PBJ-Care',
    value: (r) =>
      [
        r.pbj_category ? (PBJ_LABELS[r.pbj_category] ?? r.pbj_category) : '',
        r.pbj_registered ? 'Registered' : '',
        r.open_to_mentor ? 'Open to mentor' : '',
      ]
        .filter(Boolean)
        .join(' · '),
  },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-careers',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<CareerRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-careers-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: CareerRow) =>
      cols.map((c: TableColumnDef<CareerRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const showForm = ref(false)
const editing = ref<CareerRow | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  person: '',
  track: 'career',
  career_interest: '',
  industry: '',
  employer: '',
  job_title: '',
  skills: '',
  mentorship_needed: false,
  cv_ready: false,
  business_name: '',
  business_sector: '',
  business_stage: '',
  business_registered: false,
  funding_needs: '',
  mentor_name: '',
  notes: '',
  pbj_category: '',
  pbj_registered: false,
  open_to_mentor: false,
  pbj_notes: '',
  status: 'active',
})
const trackOptions = [
  { label: 'Career pathways', value: 'career' },
  { label: 'Entrepreneur', value: 'entrepreneur' },
  { label: 'Career + Entrepreneur', value: 'both' },
]
const stageOptions = [
  { label: 'Not set', value: '' },
  { label: 'Idea stage', value: 'idea' },
  { label: 'Startup', value: 'startup' },
  { label: 'Growing', value: 'growing' },
  { label: 'Established', value: 'established' },
]
const pbjCategoryOptions = [
  { label: 'Not set', value: '' },
  { label: 'Professional', value: 'professional' },
  { label: 'Business owner', value: 'business_owner' },
  { label: 'Job seeker', value: 'job_seeker' },
]
const statusOptions = [
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
]

function openCreate(track: 'career' | 'entrepreneur' = 'career'): void {
  editing.value = null
  Object.assign(form, {
    person: '',
    track,
    career_interest: '',
    industry: '',
    employer: '',
    job_title: '',
    skills: '',
    mentorship_needed: false,
    cv_ready: false,
    business_name: '',
    business_sector: '',
    business_stage: '',
    business_registered: false,
    funding_needs: '',
    mentor_name: '',
    notes: '',
    pbj_category: '',
    pbj_registered: false,
    open_to_mentor: false,
    pbj_notes: '',
    status: 'active',
  })
  formError.value = ''
  showForm.value = true
}
function openEdit(row: CareerRow): void {
  editing.value = row
  Object.assign(form, {
    person: row.person,
    track: row.track,
    career_interest: row.career_interest ?? '',
    industry: row.industry ?? '',
    employer: row.employer ?? '',
    job_title: row.job_title ?? '',
    skills: row.skills ?? '',
    mentorship_needed: row.mentorship_needed === true,
    cv_ready: row.cv_ready === true,
    business_name: row.business_name ?? '',
    business_sector: row.business_sector ?? '',
    business_stage: row.business_stage ?? '',
    business_registered: row.business_registered === true,
    funding_needs: row.funding_needs ?? '',
    mentor_name: row.mentor_name ?? '',
    notes: row.notes ?? '',
    pbj_category: row.pbj_category ?? '',
    pbj_registered: row.pbj_registered === true,
    open_to_mentor: row.open_to_mentor === true,
    pbj_notes: row.pbj_notes ?? '',
    status: row.status || 'active',
  })
  formError.value = ''
  showForm.value = true
}
async function save(): Promise<void> {
  formError.value = ''
  if (!form.person) {
    formError.value = 'Choose the youth/person first.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/youth/careers', {
      person: form.person,
      track: form.track,
      career_interest: form.career_interest.trim() || null,
      industry: form.industry.trim() || null,
      employer: form.employer.trim() || null,
      job_title: form.job_title.trim() || null,
      skills: form.skills.trim() || null,
      mentorship_needed: form.mentorship_needed,
      cv_ready: form.cv_ready,
      business_name: form.business_name.trim() || null,
      business_sector: form.business_sector.trim() || null,
      business_stage: form.business_stage || null,
      business_registered: form.business_registered,
      funding_needs: form.funding_needs.trim() || null,
      mentor_name: form.mentor_name.trim() || null,
      notes: form.notes.trim() || null,
      pbj_category: form.pbj_category || null,
      pbj_registered: form.pbj_registered,
      open_to_mentor: form.open_to_mentor,
      pbj_notes: form.pbj_notes.trim() || null,
      status: form.status,
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save career profile'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Careers & entrepreneurship"
      description="Post-graduation career pathways and youth entrepreneurs: interests, employer/role, business stage, mentorship, CV readiness and funding needs."
    >
      <template #actions>
        <UButton
          icon="i-lucide-briefcase"
          label="Add career profile"
          @click="openCreate('career')"
        />
        <UButton
          icon="i-lucide-store"
          color="neutral"
          variant="outline"
          label="Add entrepreneur"
          @click="openCreate('entrepreneur')"
        />
      </template>
    </PageHeader>
    <YouthHubTabs />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Total profiles" :value="stats.total" />
      <StatCard label="Career pathways" :value="stats.career" />
      <StatCard label="Entrepreneurs" :value="stats.entrepreneur" />
      <StatCard label="Mentorship needed" :value="stats.mentorship" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load careers"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-5">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search person, career, business…"
          aria-label="Search careers"
          class="sm:col-span-2"
        />
        <USelect
          v-model="trackFilter"
          :items="[{ label: 'All tracks', value: 'all' }, ...trackOptions]"
          aria-label="Filter by track"
        />
        <USelect v-model="zoneFilter" :items="zoneOptions" aria-label="Filter by zone" />
        <div class="flex items-center justify-end gap-2">
          <ColumnVisibilityMenu v-model="visibleKeys" :columns="columns" />
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-lucide-download"
            label="Export CSV"
            @click="exportCsv"
          />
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
        No career or entrepreneur profiles match. Use “Add career profile” to record one
        for a youth.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">Youth</th>
              <th v-if="isVisible('track')" class="px-3 py-2 font-medium">Track</th>
              <th v-if="isVisible('career')" class="px-3 py-2 font-medium">
                Career pathway
              </th>
              <th v-if="isVisible('business')" class="px-3 py-2 font-medium">Business</th>
              <th v-if="isVisible('support')" class="px-3 py-2 font-medium">
                Support needs
              </th>
              <th v-if="isVisible('pbj')" class="px-3 py-2 font-medium">PBJ-Care</th>
              <th v-if="isVisible('zone')" class="px-3 py-2 font-medium">Zone</th>
              <th v-if="isVisible('branch')" class="px-3 py-2 font-medium">Branch</th>
              <th v-if="isVisible('status')" class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td v-if="isVisible('person')" class="px-3 py-2 font-medium">
                <NuxtLink :to="`/people/${r.person}`" class="hover:text-primary-600">{{
                  r.person_name ?? '—'
                }}</NuxtLink>
              </td>
              <td v-if="isVisible('track')" class="px-3 py-2">
                <UBadge
                  :color="
                    r.track === 'entrepreneur'
                      ? 'info'
                      : r.track === 'both'
                        ? 'success'
                        : 'neutral'
                  "
                  variant="subtle"
                  >{{ TRACK_LABELS[r.track] ?? r.track }}</UBadge
                >
              </td>
              <td v-if="isVisible('career')" class="px-3 py-2 text-xs">
                <span class="block">{{
                  [r.job_title, r.employer].filter(Boolean).join(' · ') || '—'
                }}</span>
                <span v-if="r.industry || r.career_interest" class="text-gray-500">{{
                  [r.industry, r.career_interest].filter(Boolean).join(' · ')
                }}</span>
              </td>
              <td v-if="isVisible('business')" class="px-3 py-2 text-xs">
                <span class="block">{{ r.business_name || '—' }}</span>
                <span
                  v-if="r.business_sector || r.business_stage || r.business_registered"
                  class="text-gray-500"
                >
                  {{
                    [
                      r.business_sector,
                      r.business_stage
                        ? (STAGE_LABELS[r.business_stage] ?? r.business_stage)
                        : '',
                      r.business_registered ? 'Registered' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </span>
              </td>
              <td v-if="isVisible('support')" class="px-3 py-2 text-xs">
                <div class="flex flex-wrap gap-1">
                  <UBadge v-if="r.mentorship_needed" color="warning" variant="subtle"
                    >Mentorship</UBadge
                  >
                  <UBadge v-if="r.cv_ready" color="success" variant="subtle"
                    >CV ready</UBadge
                  >
                  <UBadge v-if="r.funding_needs" color="info" variant="subtle"
                    >Funding</UBadge
                  >
                  <span
                    v-if="!r.mentorship_needed && !r.cv_ready && !r.funding_needs"
                    class="text-gray-400"
                    >—</span
                  >
                </div>
                <p v-if="r.mentor_name" class="mt-1 text-gray-500">
                  Mentor: {{ r.mentor_name }}
                </p>
                <p v-if="r.funding_needs" class="mt-1 text-gray-500">
                  {{ r.funding_needs }}
                </p>
              </td>
              <td v-if="isVisible('pbj')" class="px-3 py-2 text-xs">
                <UBadge v-if="r.pbj_category" color="primary" variant="subtle" size="xs">
                  {{ PBJ_LABELS[r.pbj_category] ?? r.pbj_category }}
                </UBadge>
                <UBadge
                  v-if="r.pbj_registered"
                  color="success"
                  variant="subtle"
                  size="xs"
                  class="ml-1"
                >
                  PBJ registered
                </UBadge>
                <UBadge
                  v-if="r.open_to_mentor"
                  color="info"
                  variant="subtle"
                  size="xs"
                  class="ml-1"
                >
                  Open to mentor
                </UBadge>
                <p v-if="r.pbj_notes" class="mt-1 text-gray-500">{{ r.pbj_notes }}</p>
                <span
                  v-if="
                    !r.pbj_category &&
                    !r.pbj_registered &&
                    !r.open_to_mentor &&
                    !r.pbj_notes
                  "
                  class="text-gray-400"
                  >—</span
                >
              </td>
              <td v-if="isVisible('zone')" class="px-3 py-2">{{ r.zone_name ?? '—' }}</td>
              <td v-if="isVisible('branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="isVisible('status')" class="px-3 py-2">
                <UBadge
                  :color="r.status === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                  >{{ r.status }}</UBadge
                >
              </td>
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
      :title="editing ? 'Edit career profile' : 'Add career profile'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Youth / person" class="sm:col-span-2">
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
          <UFormField label="Track"
            ><USelect v-model="form.track" :items="trackOptions" class="w-full"
          /></UFormField>
          <UFormField label="Status"
            ><USelect v-model="form.status" :items="statusOptions" class="w-full"
          /></UFormField>
        </div>
        <div
          v-if="form.track === 'career' || form.track === 'both'"
          class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <h3 class="mb-2 text-sm font-semibold">Career pathways</h3>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Career interest"
              ><UInput
                v-model="form.career_interest"
                placeholder="e.g. Data analysis, Nursing"
                class="w-full"
            /></UFormField>
            <UFormField label="Industry"
              ><UInput
                v-model="form.industry"
                placeholder="e.g. Technology, Healthcare"
                class="w-full"
            /></UFormField>
            <UFormField label="Employer"
              ><UInput v-model="form.employer" class="w-full"
            /></UFormField>
            <UFormField label="Job title / role"
              ><UInput v-model="form.job_title" class="w-full"
            /></UFormField>
            <UFormField label="Skills" class="sm:col-span-2"
              ><UInput
                v-model="form.skills"
                placeholder="Skills / certifications"
                class="w-full"
            /></UFormField>
            <div class="flex flex-wrap items-center gap-5 sm:col-span-2">
              <label class="flex items-center gap-2 text-sm"
                ><input
                  v-model="form.cv_ready"
                  type="checkbox"
                  class="size-4 accent-primary-600"
                />
                CV / portfolio ready</label
              >
              <label class="flex items-center gap-2 text-sm"
                ><input
                  v-model="form.mentorship_needed"
                  type="checkbox"
                  class="size-4 accent-primary-600"
                />
                Mentorship needed</label
              >
            </div>
          </div>
        </div>
        <div
          v-if="form.track === 'entrepreneur' || form.track === 'both'"
          class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <h3 class="mb-2 text-sm font-semibold">Entrepreneurship</h3>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Business name"
              ><UInput v-model="form.business_name" class="w-full"
            /></UFormField>
            <UFormField label="Sector"
              ><UInput
                v-model="form.business_sector"
                placeholder="e.g. Fashion, Agri-business"
                class="w-full"
            /></UFormField>
            <UFormField label="Business stage"
              ><USelect
                v-model="form.business_stage"
                :items="stageOptions"
                class="w-full"
            /></UFormField>
            <UFormField label="Mentor name"
              ><UInput v-model="form.mentor_name" class="w-full"
            /></UFormField>
            <UFormField label="Funding / support needs" class="sm:col-span-2"
              ><UInput v-model="form.funding_needs" class="w-full"
            /></UFormField>
            <label class="flex items-center gap-2 text-sm sm:col-span-2"
              ><input
                v-model="form.business_registered"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              Business is formally registered</label
            >
            <UFormField label="Notes" class="sm:col-span-2"
              ><UInput v-model="form.notes" class="w-full"
            /></UFormField>
          </div>
        </div>
        <div class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <h3 class="mb-1 text-sm font-semibold">PBJ-Care initiative</h3>
          <p class="mb-2 text-xs text-gray-500">
            Professionals, Business Owners &amp; Job Seekers Care Initiative registration
            and mentoring support.
          </p>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="PBJ category">
              <USelect
                v-model="form.pbj_category"
                :items="pbjCategoryOptions"
                class="w-full"
              />
            </UFormField>
            <div class="flex flex-wrap items-center gap-5 pt-5">
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="form.pbj_registered"
                  type="checkbox"
                  class="size-4 accent-primary-600"
                />
                PBJ-Care registered
              </label>
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="form.open_to_mentor"
                  type="checkbox"
                  class="size-4 accent-primary-600"
                />
                Open to mentor others
              </label>
            </div>
            <UFormField label="PBJ-Care notes" class="sm:col-span-2">
              <UInput v-model="form.pbj_notes" class="w-full" />
            </UFormField>
          </div>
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
            label="Save career profile"
            :loading="saving"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
