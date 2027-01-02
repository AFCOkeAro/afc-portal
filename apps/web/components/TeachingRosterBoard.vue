<script setup lang="ts">
/**
 * Weekly Teaching Roster board (batch 60).
 *
 * Reused by Sunday School → Weekly Teaching Roster and inside Teacher's
 * Conference as the central assignment screen. There is no permanent class
 * teacher: assignments are stored on that Sunday's class registers only.
 */
interface RosterTeacher {
  id: string
  name: string
  phone?: string | null
  branch?: string | null
  worker_roles?: string[]
}
interface RosterClass {
  id: string
  class_name: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  level: string | null
  age_min: number | null
  age_max: number | null
  language: string | null
  gender: string | null
  students_count: number | null
  register_id: string | null
  teacher_person: string | null
  teacher_assistant_person: string | null
  teacher_name: string | null
  assistant_name: string | null
  combined_class: boolean
  has_register: boolean
}
interface RosterPayload {
  service_date: string
  branch: string | null
  classes: RosterClass[]
  teachers: RosterTeacher[]
  meta: { class_count: number; assigned_count: number; missing_count: number }
}
interface Assignment {
  teacher_person: string
  teacher_assistant_person: string
}

const props = withDefaults(
  defineProps<{
    branch?: string
    serviceDate?: string
    lockBranch?: boolean
    heading?: string
  }>(),
  {
    branch: '',
    serviceDate: '',
    lockBranch: false,
    heading: 'Weekly Teaching Roster',
  },
)

const api = useApi()
const permissions = usePermissions()
const { branchOptions, branchesPending } = useBranchOptions()

function upcomingSundayIso(): string {
  const today = new Date()
  const add = today.getDay() === 0 ? 0 : 7 - today.getDay()
  today.setDate(today.getDate() + add)
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
}

const selectedBranch = ref(props.branch || '')
const selectedDate = ref(props.serviceDate || upcomingSundayIso())
const roster = ref<RosterPayload | null>(null)
const assignments = ref<Record<string, Assignment>>({})
const pending = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')

const canEdit = computed(
  () =>
    permissions.can('sunday_school_registers', 'create') ||
    permissions.can('sunday_school_registers', 'update'),
)

const lockedBranchLabel = computed(
  () =>
    branchOptions.value.find(
      (option: { label: string; value: string }) => option.value === selectedBranch.value,
    )?.label ?? '',
)

const dateLabel = computed(() => {
  if (!selectedDate.value) return ''
  const date = new Date(`${selectedDate.value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? selectedDate.value
    : date.toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
})

const teacherOptions = computed(() => {
  const map = new Map<string, string>()
  for (const teacher of roster.value?.teachers ?? []) {
    const roles = (teacher.worker_roles ?? []).filter(Boolean)
    map.set(
      teacher.id,
      `${teacher.name}${roles.length > 0 ? ` · ${roles.join(', ')}` : ''}`,
    )
  }
  for (const row of roster.value?.classes ?? []) {
    if (row.teacher_person && !map.has(row.teacher_person)) {
      map.set(row.teacher_person, row.teacher_name || row.teacher_person)
    }
    if (row.teacher_assistant_person && !map.has(row.teacher_assistant_person)) {
      map.set(
        row.teacher_assistant_person,
        row.assistant_name || row.teacher_assistant_person,
      )
    }
  }
  return [
    { label: '— None —', value: '' },
    ...[...map.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => ({ label, value })),
  ]
})

function ageBandLabel(row: RosterClass): string {
  if (row.age_min != null && row.age_max != null) return `${row.age_min}–${row.age_max}`
  if (row.age_min != null) return `${row.age_min}+`
  if (row.age_max != null) return `Up to ${row.age_max}`
  return 'All ages'
}

function languageLabel(value: string | null): string {
  const labels: Record<string, string> = {
    english: 'English',
    yoruba: 'Yoruba',
    igbo: 'Igbo',
    sign_language: 'Sign Language',
    other: 'Other',
  }
  return value ? (labels[value] ?? value) : ''
}

function setAssignment(
  classId: string,
  field: keyof Assignment,
  value: string | string[] | undefined,
): void {
  const next = Array.isArray(value) ? (value[0] ?? '') : (value ?? '')
  assignments.value = {
    ...assignments.value,
    [classId]: {
      ...(assignments.value[classId] ?? {
        teacher_person: '',
        teacher_assistant_person: '',
      }),
      [field]: next,
    },
  }
}

async function loadRoster(): Promise<void> {
  if (!selectedDate.value) return
  pending.value = true
  error.value = ''
  try {
    const res = await api.get<{ data: RosterPayload }>(
      '/api/sunday-school/teaching-roster',
      {
        query: {
          service_date: selectedDate.value,
          ...(selectedBranch.value ? { branch: selectedBranch.value } : {}),
        },
      },
    )
    roster.value = res.data
    const next: Record<string, Assignment> = {}
    for (const row of res.data.classes ?? []) {
      next[row.id] = {
        teacher_person: row.teacher_person ?? '',
        teacher_assistant_person: row.teacher_assistant_person ?? '',
      }
    }
    assignments.value = next
  } catch (cause) {
    roster.value = null
    error.value =
      (cause as { message?: string }).message ?? 'Could not load the teaching roster'
  } finally {
    pending.value = false
  }
}

async function saveRoster(): Promise<void> {
  if (!roster.value) return
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const payload = roster.value.classes.map((row: RosterClass) => ({
      class: row.id,
      teacher_person: assignments.value[row.id]?.teacher_person || null,
      teacher_assistant_person:
        assignments.value[row.id]?.teacher_assistant_person || null,
    }))
    const res = await api.put<{
      data: { created: number; updated: number; skipped: number }
    }>('/api/sunday-school/teaching-roster', {
      service_date: selectedDate.value,
      branch: selectedBranch.value || null,
      assignments: payload,
    })
    notice.value = `Teaching roster saved — ${res.data.created} new register${res.data.created === 1 ? '' : 's'}, ${res.data.updated} updated.`
    await loadRoster()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not save the teaching roster'
  } finally {
    saving.value = false
  }
}

watch(
  branchOptions,
  (items: Array<{ label: string; value: string }>) => {
    if (props.lockBranch) {
      if (props.branch) selectedBranch.value = props.branch
      return
    }
    if (
      !selectedBranch.value ||
      (items.length > 0 && !items.some((item) => item.value === selectedBranch.value))
    ) {
      selectedBranch.value = items[0]?.value ?? ''
    }
  },
  { immediate: true },
)

watch(
  () => props.branch,
  (value: string | undefined) => {
    if (value !== undefined) selectedBranch.value = value ?? ''
  },
)

watch(
  () => props.serviceDate,
  (value: string | undefined) => {
    if (value) selectedDate.value = value
  },
)

watch([selectedBranch, selectedDate], () => {
  notice.value = ''
  void loadRoster()
})

onMounted(() => {
  if (!roster.value) void loadRoster()
})
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold">{{ heading }}</h2>
          <p class="mt-1 text-sm text-gray-500">
            Assign teachers and assistants for one Sunday across every class. No permanent
            class teacher is stored; saving creates or updates that Sunday's class
            registers.
          </p>
        </div>
        <div class="flex flex-wrap items-end gap-2">
          <UFormField v-if="!lockBranch" label="Branch">
            <EntitySelect
              v-model="selectedBranch"
              :items="branchOptions"
              :loading="branchesPending"
              placeholder="Choose branch…"
              class="min-w-56"
              aria-label="Teaching roster branch"
            />
          </UFormField>
          <div v-else-if="lockedBranchLabel" class="text-right">
            <p class="text-xs uppercase tracking-wide text-gray-500">Branch</p>
            <p class="text-sm font-medium">{{ lockedBranchLabel }}</p>
          </div>
          <UFormField label="Sunday">
            <UInput
              v-model="selectedDate"
              type="date"
              aria-label="Teaching roster Sunday"
            />
          </UFormField>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-refresh-cw"
            label="Refresh"
            :loading="pending"
            @click="loadRoster()"
          />
          <UButton
            v-if="canEdit"
            size="sm"
            icon="i-lucide-save"
            label="Save roster"
            :loading="saving"
            :disabled="pending || !roster || roster.classes.length === 0"
            @click="saveRoster()"
          />
        </div>
      </div>
    </template>

    <UAlert
      v-if="error"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Teaching roster"
      :description="error"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />

    <div class="mb-3 flex flex-wrap items-center gap-2 text-xs text-gray-500">
      <span class="font-medium text-gray-700 dark:text-gray-200">{{ dateLabel }}</span>
      <template v-if="roster">
        <UBadge color="neutral" variant="subtle" size="xs">
          {{ roster.meta.class_count }} classes
        </UBadge>
        <UBadge color="success" variant="subtle" size="xs">
          {{ roster.meta.assigned_count }} with teacher
        </UBadge>
        <UBadge
          :color="roster.meta.missing_count > 0 ? 'warning' : 'neutral'"
          variant="subtle"
          size="xs"
        >
          {{ roster.meta.missing_count }} unassigned
        </UBadge>
      </template>
    </div>

    <div
      v-if="pending && !roster"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <EmptyState
      v-else-if="roster && roster.classes.length === 0"
      title="No active classes found"
      description="Create Sunday School classes for this branch first, then assign teachers for the Sunday here."
    />
    <div v-else-if="roster" class="overflow-x-auto">
      <table v-table-standard class="min-w-full text-sm">
        <thead>
          <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
            <th class="px-2 py-2 font-medium">Class</th>
            <th class="px-2 py-2 font-medium">Teacher</th>
            <th class="px-2 py-2 font-medium">Assistant</th>
            <th class="px-2 py-2 font-medium">Register</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
          <tr v-for="cls in roster.classes" :key="cls.id">
            <td class="px-2 py-2.5 align-top">
              <NuxtLink
                :to="`/sunday-school/${cls.id}`"
                class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
              >
                {{ cls.class_name }}
              </NuxtLink>
              <p class="mt-0.5 text-xs text-gray-500">
                {{ cls.branch_name || 'Area class' }} · {{ ageBandLabel(cls) }}
                <span v-if="cls.language"> · {{ languageLabel(cls.language) }}</span>
                <span v-if="cls.gender === 'male'"> · Boys/Men</span>
                <span v-if="cls.gender === 'female'"> · Girls/Women</span>
              </p>
            </td>
            <td class="px-2 py-2.5 align-top">
              <EntitySelect
                :model-value="assignments[cls.id]?.teacher_person ?? ''"
                :items="teacherOptions"
                :disabled="!canEdit"
                placeholder="Teacher of the day…"
                class="min-w-56"
                :aria-label="`Teacher for ${cls.class_name}`"
                @update:model-value="
                  (value: string | string[] | undefined) =>
                    setAssignment(cls.id, 'teacher_person', value)
                "
              />
            </td>
            <td class="px-2 py-2.5 align-top">
              <EntitySelect
                :model-value="assignments[cls.id]?.teacher_assistant_person ?? ''"
                :items="teacherOptions"
                :disabled="!canEdit"
                placeholder="Assistant (optional)…"
                class="min-w-56"
                :aria-label="`Assistant teacher for ${cls.class_name}`"
                @update:model-value="
                  (value: string | string[] | undefined) =>
                    setAssignment(cls.id, 'teacher_assistant_person', value)
                "
              />
            </td>
            <td class="px-2 py-2.5 align-top">
              <UButton
                v-if="cls.register_id"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-clipboard-list"
                label="Open register"
                :to="`/sunday-school/registers/${cls.register_id}`"
              />
              <UBadge v-else color="neutral" variant="subtle" size="xs">
                Not opened yet
              </UBadge>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </UCard>
</template>
