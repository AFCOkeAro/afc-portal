<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface ProgramRow {
  id: string
  title: string
  program_type: string
  scope_level: string
  branch: string | null
  zone: string | null
  area: string | null
  branch_name: string | null
  zone_name: string | null
  area_name: string | null
  start_date: string
  end_date: string | null
  venue: string | null
  description: string | null
  attendance_count: number
  male_count: number
  female_count: number
  souls_won: number
  follow_ups: number
  blessings_salvation: number
  blessings_sanctification: number
  blessings_baptism_holy_ghost: number
  blessings_reanointing: number
  blessings_healing: number
  blessings_other: number
  blessings: string | null
  challenges: string | null
  status: string
}
interface Entities {
  branches: Array<{
    id: string
    name: string
    zone: string | null
    zone_name: string | null
  }>
  zones: Array<{ id: string; name: string }>
  areas: Array<{ id: string; name: string }>
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-special-programs',
  () =>
    api.get<{ data: ProgramRow[]; meta?: { entities?: Entities } }>(
      '/api/youth/special-programs',
    ),
)
const rows = computed<ProgramRow[]>(() => data.value?.data ?? [])
const entities = computed<Entities>(() => ({
  branches: data.value?.meta?.entities?.branches ?? [],
  zones: data.value?.meta?.entities?.zones ?? [],
  areas: data.value?.meta?.entities?.areas ?? [],
}))

const BLESSING_FIELDS = [
  { key: 'blessings_salvation', label: 'Salvation' },
  { key: 'blessings_sanctification', label: 'Sanctification' },
  { key: 'blessings_baptism_holy_ghost', label: 'Holy Ghost baptism' },
  { key: 'blessings_reanointing', label: 'Re-anointing' },
  { key: 'blessings_healing', label: 'Healing' },
  { key: 'blessings_other', label: 'Other' },
] as const
const TYPE_LABELS: Record<string, string> = {
  youth_concert: 'Youth concert',
  youth_day: 'Youth day',
  revival: 'Revival',
  outreach: 'Outreach',
  camp: 'Camp',
  conference: 'Conference',
  sports: 'Sports / games',
  other: 'Other',
}
const SCOPE_LABELS: Record<string, string> = {
  branch: 'Branch initiative',
  zone: 'Zone initiative',
  area: 'Area initiative',
}
const typeOptions = Object.entries(TYPE_LABELS).map(([value, label]) => ({
  label,
  value,
}))
const statusOptions = [
  { label: 'Completed', value: 'completed' },
  { label: 'Planned', value: 'planned' },
  { label: 'Cancelled', value: 'cancelled' },
]
const scopeLevelOptions = computed(() => {
  const options: Array<{ label: string; value: string }> = []
  if (entities.value.branches.length > 0)
    options.push({ label: 'Branch', value: 'branch' })
  if (entities.value.zones.length > 0) options.push({ label: 'Zone', value: 'zone' })
  if (entities.value.areas.length > 0) options.push({ label: 'Area', value: 'area' })
  return options
})

const search = ref('')
const typeFilter = ref('all')
const statusFilter = ref('all')
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((row: ProgramRow) => {
    if (typeFilter.value !== 'all' && row.program_type !== typeFilter.value) return false
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    if (!q) return true
    return `${row.title} ${row.branch_name ?? ''} ${row.zone_name ?? ''} ${row.venue ?? ''} ${row.description ?? ''} ${row.blessings ?? ''}`
      .toLowerCase()
      .includes(q)
  })
})
const stats = computed(() => ({
  total: rows.value.length,
  completed: rows.value.filter((r: ProgramRow) => r.status === 'completed').length,
  attendance: rows.value.reduce(
    (sum: number, r: ProgramRow) => sum + Number(r.attendance_count || 0),
    0,
  ),
  souls: rows.value.reduce(
    (sum: number, r: ProgramRow) => sum + Number(r.souls_won || 0),
    0,
  ),
}))
function blessingCounts(row: ProgramRow): Array<{ label: string; value: number }> {
  return BLESSING_FIELDS.map((field) => ({
    label: field.label,
    value: Number(row[field.key] || 0),
  })).filter((item) => item.value > 0)
}
function scopeLabel(row: ProgramRow): string {
  if (row.scope_level === 'branch') return row.branch_name ?? 'Branch'
  if (row.scope_level === 'zone') return row.zone_name ?? 'Zone'
  return row.area_name ?? 'Area'
}

const photosProgram = ref<ProgramRow | null>(null)
const showPhotos = computed({
  get: () => photosProgram.value !== null,
  set: (open: boolean) => {
    if (!open) photosProgram.value = null
  },
})

const showForm = ref(false)
const editing = ref<ProgramRow | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  title: '',
  program_type: 'other',
  scope_level: 'branch',
  branch: '',
  zone: '',
  area: '',
  start_date: new Date().toISOString().slice(0, 10),
  end_date: '',
  venue: '',
  description: '',
  male_count: 0,
  female_count: 0,
  souls_won: 0,
  follow_ups: 0,
  blessings_salvation: 0,
  blessings_sanctification: 0,
  blessings_baptism_holy_ghost: 0,
  blessings_reanointing: 0,
  blessings_healing: 0,
  blessings_other: 0,
  blessings: '',
  challenges: '',
  status: 'completed',
})
const branchOptions = computed(() =>
  entities.value.branches.map(
    (b: { id: string; name: string; zone_name: string | null }) => ({
      label: `${b.name}${b.zone_name ? ` · ${b.zone_name}` : ''}`,
      value: b.id,
    }),
  ),
)
const zoneOptions = computed(() =>
  entities.value.zones.map((z: { id: string; name: string }) => ({
    label: z.name,
    value: z.id,
  })),
)
const areaOptions = computed(() =>
  entities.value.areas.map((a: { id: string; name: string }) => ({
    label: a.name,
    value: a.id,
  })),
)
const entityOptions = computed(() => {
  if (form.scope_level === 'branch') return branchOptions.value
  if (form.scope_level === 'zone') return zoneOptions.value
  return areaOptions.value
})
const entityModel = computed({
  get: () =>
    form.scope_level === 'branch'
      ? form.branch
      : form.scope_level === 'zone'
        ? form.zone
        : form.area,
  set: (value: string) => {
    if (form.scope_level === 'branch') form.branch = value
    else if (form.scope_level === 'zone') form.zone = value
    else form.area = value
  },
})
const entityPlaceholder = computed(() =>
  form.scope_level === 'branch'
    ? 'Choose branch'
    : form.scope_level === 'zone'
      ? 'Choose zone'
      : 'Choose area',
)
watch(
  () => form.scope_level,
  (level: string) => {
    const options =
      level === 'branch'
        ? branchOptions.value
        : level === 'zone'
          ? zoneOptions.value
          : areaOptions.value
    if (level === 'branch') {
      form.zone = ''
      form.area = ''
      if (!options.some((o: { value: string }) => o.value === form.branch))
        form.branch = options[0]?.value ?? ''
    } else if (level === 'zone') {
      form.branch = ''
      form.area = ''
      if (!options.some((o: { value: string }) => o.value === form.zone))
        form.zone = options[0]?.value ?? ''
    } else {
      form.branch = ''
      form.zone = ''
      if (!options.some((o: { value: string }) => o.value === form.area))
        form.area = options[0]?.value ?? ''
    }
  },
)
function openCreate(): void {
  editing.value = null
  formError.value = ''
  const level = scopeLevelOptions.value[0]?.value ?? 'branch'
  const firstEntity =
    level === 'branch'
      ? branchOptions.value[0]?.value
      : level === 'zone'
        ? zoneOptions.value[0]?.value
        : areaOptions.value[0]?.value
  Object.assign(form, {
    title: '',
    program_type: 'other',
    scope_level: level,
    branch: level === 'branch' ? (firstEntity ?? '') : '',
    zone: level === 'zone' ? (firstEntity ?? '') : '',
    area: level === 'area' ? (firstEntity ?? '') : '',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    venue: '',
    description: '',
    male_count: 0,
    female_count: 0,
    souls_won: 0,
    follow_ups: 0,
    blessings_salvation: 0,
    blessings_sanctification: 0,
    blessings_baptism_holy_ghost: 0,
    blessings_reanointing: 0,
    blessings_healing: 0,
    blessings_other: 0,
    blessings: '',
    challenges: '',
    status: 'completed',
  })
  showForm.value = true
}
function openEdit(row: ProgramRow): void {
  editing.value = row
  formError.value = ''
  Object.assign(form, {
    title: row.title,
    program_type: row.program_type || 'other',
    scope_level: row.scope_level || 'branch',
    branch: row.branch ?? '',
    zone: row.zone ?? '',
    area: row.area ?? '',
    start_date: row.start_date?.slice(0, 10) ?? '',
    end_date: row.end_date ? row.end_date.slice(0, 10) : '',
    venue: row.venue ?? '',
    description: row.description ?? '',
    male_count: row.male_count ?? 0,
    female_count: row.female_count ?? 0,
    souls_won: row.souls_won ?? 0,
    follow_ups: row.follow_ups ?? 0,
    blessings_salvation: row.blessings_salvation ?? 0,
    blessings_sanctification: row.blessings_sanctification ?? 0,
    blessings_baptism_holy_ghost: row.blessings_baptism_holy_ghost ?? 0,
    blessings_reanointing: row.blessings_reanointing ?? 0,
    blessings_healing: row.blessings_healing ?? 0,
    blessings_other: row.blessings_other ?? 0,
    blessings: row.blessings ?? '',
    challenges: row.challenges ?? '',
    status: row.status || 'completed',
  })
  showForm.value = true
}
async function save(): Promise<void> {
  formError.value = ''
  if (!form.title.trim() || !form.start_date) {
    formError.value = 'Enter the programme title and start date.'
    return
  }
  if (form.end_date && form.end_date < form.start_date) {
    formError.value = 'The end date cannot be before the start date.'
    return
  }
  const entityId =
    form.scope_level === 'branch'
      ? form.branch
      : form.scope_level === 'zone'
        ? form.zone
        : form.area
  if (!entityId) {
    formError.value = entityPlaceholder.value.replace('Choose ', 'Choose the ') + '.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/youth/special-programs', {
      id: editing.value?.id,
      title: form.title.trim(),
      program_type: form.program_type,
      scope_level: form.scope_level,
      branch: form.scope_level === 'branch' ? form.branch || null : null,
      zone: form.scope_level === 'zone' ? form.zone || null : null,
      area: form.scope_level === 'area' ? form.area || null : null,
      start_date: form.start_date,
      end_date: form.end_date || null,
      venue: form.venue.trim() || null,
      description: form.description.trim() || null,
      attendance_count: (Number(form.male_count) || 0) + (Number(form.female_count) || 0),
      male_count: Number(form.male_count) || 0,
      female_count: Number(form.female_count) || 0,
      souls_won: Number(form.souls_won) || 0,
      follow_ups: Number(form.follow_ups) || 0,
      blessings_salvation: Number(form.blessings_salvation) || 0,
      blessings_sanctification: Number(form.blessings_sanctification) || 0,
      blessings_baptism_holy_ghost: Number(form.blessings_baptism_holy_ghost) || 0,
      blessings_reanointing: Number(form.blessings_reanointing) || 0,
      blessings_healing: Number(form.blessings_healing) || 0,
      blessings_other: Number(form.blessings_other) || 0,
      blessings: form.blessings.trim() || null,
      challenges: form.challenges.trim() || null,
      status: form.status,
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save the special programme'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Special programs"
      description="Branch, zone and area youth initiatives — youth concert, youth day, revivals, outreach, camps — with attendance, blessings and follow-up details."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-clipboard-list"
          label="Monthly reports"
          to="/youth/monthly-reports"
        />
        <UButton icon="i-lucide-plus" label="Add special program" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Programmes" :value="stats.total" />
      <StatCard label="Completed" :value="stats.completed" />
      <StatCard label="Total attendance" :value="stats.attendance" />
      <StatCard label="Souls won" :value="stats.souls" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load special programs"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search title, venue, blessings…"
          class="sm:col-span-2"
        />
        <USelect
          v-model="typeFilter"
          :items="[{ label: 'All types', value: 'all' }, ...typeOptions]"
          aria-label="Filter by type"
        />
        <USelect
          v-model="statusFilter"
          :items="[{ label: 'Any status', value: 'all' }, ...statusOptions]"
          aria-label="Filter by status"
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
        No special programmes yet. Add a branch or zone initiative such as a youth concert
        or youth day.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">Date</th>
              <th class="px-3 py-2 font-medium">Programme</th>
              <th class="px-3 py-2 font-medium">Type</th>
              <th class="px-3 py-2 font-medium">Scope</th>
              <th class="px-3 py-2 font-medium">Attendance</th>
              <th class="px-3 py-2 font-medium">Souls / follow-up</th>
              <th class="px-3 py-2 font-medium">Blessings</th>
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
              <td class="px-3 py-2">
                {{ r.start_date ? r.start_date.slice(0, 10) : '—' }}
              </td>
              <td class="px-3 py-2">
                <p class="font-medium">{{ r.title }}</p>
                <p v-if="r.venue" class="text-xs text-gray-500">{{ r.venue }}</p>
              </td>
              <td class="px-3 py-2">
                <UBadge color="info" variant="subtle" size="xs">
                  {{ TYPE_LABELS[r.program_type] ?? r.program_type }}
                </UBadge>
              </td>
              <td class="px-3 py-2 text-xs">
                <span class="block">{{
                  SCOPE_LABELS[r.scope_level] ?? r.scope_level
                }}</span>
                <span class="text-gray-500">{{ scopeLabel(r) }}</span>
              </td>
              <td class="px-3 py-2 text-xs">
                <span class="block font-medium tabular-nums">{{
                  r.attendance_count
                }}</span>
                <span class="text-gray-500"
                  >{{ r.male_count }} M · {{ r.female_count }} F</span
                >
              </td>
              <td class="px-3 py-2 text-xs tabular-nums">
                {{ r.souls_won }} souls · {{ r.follow_ups }} follow-ups
              </td>
              <td class="px-3 py-2 text-xs">
                <div
                  v-if="blessingCounts(r).length > 0"
                  class="flex max-w-xs flex-wrap gap-1"
                >
                  <UBadge
                    v-for="blessing in blessingCounts(r)"
                    :key="blessing.label"
                    color="success"
                    variant="subtle"
                    size="xs"
                  >
                    {{ blessing.label }}: {{ blessing.value }}
                  </UBadge>
                </div>
                <p
                  v-if="r.blessings"
                  class="mt-1 max-w-xs whitespace-pre-line text-gray-500"
                >
                  {{ r.blessings }}
                </p>
                <span
                  v-if="blessingCounts(r).length === 0 && !r.blessings"
                  class="text-gray-400"
                >
                  —
                </span>
              </td>
              <td class="px-3 py-2">
                <UBadge
                  :color="
                    r.status === 'completed'
                      ? 'success'
                      : r.status === 'cancelled'
                        ? 'neutral'
                        : 'warning'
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
                    @click="photosProgram = r"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit special program' : 'Add special program'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Programme title" class="sm:col-span-2" required>
            <UInput
              v-model="form.title"
              placeholder="e.g. Youth Concert / Youth Day"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Type">
            <USelect v-model="form.program_type" :items="typeOptions" class="w-full" />
          </UFormField>
          <UFormField label="Status">
            <USelect v-model="form.status" :items="statusOptions" class="w-full" />
          </UFormField>
          <UFormField label="Initiative level">
            <USelect
              v-model="form.scope_level"
              :items="scopeLevelOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="entityPlaceholder.replace('Choose ', '')" required>
            <USelect
              v-model="entityModel"
              :items="entityOptions"
              :placeholder="entityPlaceholder"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Start date" required>
            <UInput v-model="form.start_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="End date">
            <UInput v-model="form.end_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Venue" class="sm:col-span-2">
            <UInput v-model="form.venue" class="w-full" />
          </UFormField>
          <UFormField label="Description" class="sm:col-span-2">
            <UTextarea v-model="form.description" :rows="2" class="w-full" />
          </UFormField>
          <div class="grid grid-cols-2 gap-2">
            <UFormField label="Male">
              <UInput
                v-model.number="form.male_count"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Female">
              <UInput
                v-model.number="form.female_count"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
          </div>
          <UFormField label="Attendance (total = male + female)">
            <p
              class="rounded-md border border-gray-200 px-3 py-2 text-sm tabular-nums dark:border-gray-800"
            >
              {{ (Number(form.male_count) || 0) + (Number(form.female_count) || 0) }}
            </p>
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
          <div
            class="rounded-lg border border-gray-200 p-3 sm:col-span-2 dark:border-gray-800"
          >
            <h3 class="mb-2 text-sm font-semibold">Blessings (six counts)</h3>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <UFormField
                v-for="field in BLESSING_FIELDS"
                :key="field.key"
                :label="field.label"
              >
                <UInput
                  v-model.number="form[field.key]"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
          <UFormField label="Other highlights / notes" class="sm:col-span-2">
            <UTextarea v-model="form.blessings" :rows="2" class="w-full" />
          </UFormField>
          <UFormField label="Challenges" class="sm:col-span-2">
            <UTextarea v-model="form.challenges" :rows="2" class="w-full" />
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
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save programme"
            :loading="saving"
            @click="save"
          />
        </div>
      </template>
    </UModal>

    <UModal
      :dismissible="false"
      v-model:open="showPhotos"
      :title="`Photos — ${photosProgram?.title ?? 'Special programme'}`"
    >
      <template #body>
        <PhotoAttachments
          v-if="photosProgram"
          entity-type="youth_special_program"
          :entity-id="photosProgram.id"
          :can-manage="true"
          heading="Special programme photos"
        />
      </template>
    </UModal>
  </div>
</template>
