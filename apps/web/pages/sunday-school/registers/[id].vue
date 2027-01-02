<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const id = String(route.params.id)

interface RegisterStudent {
  id: string
  display_name: string
  age: number | null
  gender: string | null
  branch_name: string | null
  present: boolean
  notes: string | null
  away_status: string | null
  away_note: string | null
}
interface RegisterDetail {
  id: string
  class: string
  class_name: string | null
  class_level: string | null
  service_date: string
  teacher_person: string | null
  teacher_name: string | null
  teacher_assistant_person: string | null
  assistant_name: string | null
  combined_class: boolean | null
  extended_into_devotional: boolean | null
  notes: string | null
  students: RegisterStudent[]
  present_count: number
  absent_count: number
  away_count: number
  enrolled_count: number
}

const {
  data: register,
  pending,
  error,
  refresh,
} = await useAsyncData(`sunday-school-register-${id}`, () =>
  api.get<{ data: RegisterDetail }>(`/api/sunday-school/registers/${id}`),
)

const detail = computed(() => register.value?.data ?? null)

const presentMap = ref<Record<string, boolean>>({})
// Always mirror the latest server marks when the register detail refreshes
// (teacher save, attendance save, Telegram-marked attendance). Seeding only
// once left the ticks stale until a full page reload.
watch(
  detail,
  (value: RegisterDetail | null) => {
    if (!value) return
    const map: Record<string, boolean> = {}
    for (const student of value.students) map[student.id] = student.present
    presentMap.value = map
  },
  { immediate: true },
)

const checkedCount = computed(
  () => Object.values(presentMap.value).filter(Boolean).length,
)
const AWAY_LABELS: Record<string, string> = {
  in_school: 'In school',
  travelling: 'Travelling',
  sick: 'Sick',
  other: 'Other',
}
const awayGroups = computed(() => {
  const rows: RegisterStudent[] = detail.value?.students ?? []
  return Object.entries(AWAY_LABELS)
    .map(([key, label]) => ({
      key,
      label,
      students: rows.filter((student) => student.away_status === key),
    }))
    .filter((group) => group.students.length > 0)
})

const { data: teachersData } = await useAsyncData('sunday-register-teachers', () =>
  api.get<{ data: Array<{ id: string; name: string }> }>('/api/sunday-school/teachers'),
)
const baseTeacherItems = computed(() =>
  (teachersData.value?.data ?? []).map((t) => ({ label: t.name, value: t.id })),
)
const teacherValue = ref<string>('')
const assistantValue = ref<string>('')
const combinedClass = ref(false)
const extendedDevotional = ref(false)
let teacherSeeded = false
watch(detail, (value: RegisterDetail | null) => {
  if (value) {
    combinedClass.value = value.combined_class === true
    extendedDevotional.value = value.extended_into_devotional === true
  }
  if (value && !teacherSeeded) {
    teacherSeeded = true
    teacherValue.value = value.teacher_person ?? ''
    assistantValue.value = value.teacher_assistant_person ?? ''
  }
})
const teacherSelectItems = computed(() => {
  const base = baseTeacherItems.value
  const extra: Array<{ label: string; value: string }> = []
  if (detail.value?.teacher_person && detail.value.teacher_name) {
    if (!base.some((o: { value: string }) => o.value === detail.value?.teacher_person)) {
      extra.push({ label: detail.value.teacher_name, value: detail.value.teacher_person })
    }
  }
  return [...extra, ...base]
})
const assistantSelectItems = computed(() => {
  const base = baseTeacherItems.value
  const extra: Array<{ label: string; value: string }> = []
  if (
    detail.value?.teacher_assistant_person &&
    detail.value.assistant_name &&
    !base.some(
      (o: { value: string }) => o.value === detail.value?.teacher_assistant_person,
    )
  ) {
    extra.push({
      label: detail.value.assistant_name,
      value: detail.value.teacher_assistant_person,
    })
  }
  return [...extra, ...base]
})

const savingTeacher = ref(false)
const savingAttendance = ref(false)
const saveError = ref('')
const saveMessage = ref('')

async function saveTeacher(): Promise<void> {
  savingTeacher.value = true
  saveError.value = ''
  saveMessage.value = ''
  try {
    await api.patch(`/api/sunday-school/registers/${id}`, {
      teacher_person: teacherValue.value || null,
      teacher_assistant_person: assistantValue.value || null,
      combined_class: combinedClass.value,
      extended_into_devotional: extendedDevotional.value,
    })
    saveMessage.value = 'Teacher and class flags saved.'
    await refresh()
  } catch (error) {
    saveError.value = (error as Error).message
  } finally {
    savingTeacher.value = false
  }
}

async function saveAttendance(): Promise<void> {
  savingAttendance.value = true
  saveError.value = ''
  saveMessage.value = ''
  try {
    const present = Object.entries(presentMap.value)
      .filter(([, checked]) => checked)
      .map(([personId]) => personId)
    await api.patch(`/api/sunday-school/registers/${id}`, {
      combined_class: combinedClass.value,
      extended_into_devotional: extendedDevotional.value,
    })
    await api.post(`/api/sunday-school/registers/${id}/attendance`, { present })
    saveMessage.value = `Attendance saved — ${present.length} present.`
    await refresh()
  } catch (error) {
    saveError.value = (error as Error).message
  } finally {
    savingAttendance.value = false
  }
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}
</script>

<template>
  <div>
    <PageHeader
      :title="
        detail ? `${detail.class_name ?? 'Class'} — Sunday register` : 'Sunday register'
      "
      :description="
        detail
          ? `${formatDate(detail.service_date)} · ${detail.enrolled_count} enrolled · teacher of the day is mapped per Sunday`
          : 'Weekly class attendance register'
      "
    >
      <template #actions>
        <UButton
          v-if="detail"
          :to="`/sunday-school/${detail.class}`"
          color="neutral"
          variant="outline"
          icon="i-lucide-arrow-left"
          label="Back to class"
        />
      </template>
    </PageHeader>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load the register"
      :description="error.message"
    />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="detail">
      <UAlert
        v-if="saveError"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Could not save"
        :description="saveError"
      />
      <UAlert
        v-if="saveMessage"
        class="mb-4"
        color="success"
        variant="subtle"
        :title="saveMessage"
      />

      <UCard class="mb-4">
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Teacher of the day" class="min-w-64 flex-1">
            <EntitySelect
              v-model="teacherValue"
              :items="teacherSelectItems"
              placeholder="Choose a Teacher or Minister…"
              class="w-full"
              aria-label="Teacher of the day"
            />
          </UFormField>
          <UFormField label="Assistant teacher" class="min-w-64 flex-1">
            <EntitySelect
              v-model="assistantValue"
              :items="assistantSelectItems"
              placeholder="Choose a Teacher or Minister…"
              class="w-full"
              aria-label="Assistant teacher"
            />
          </UFormField>
          <PermissionGate :collection="COLLECTIONS.sundaySchoolRegisters" action="update">
            <UButton
              icon="i-lucide-check"
              label="Save teachers & flags"
              :loading="savingTeacher"
              @click="saveTeacher"
            />
          </PermissionGate>
        </div>
        <div
          class="mt-3 flex flex-wrap gap-4 border-t border-gray-100 pt-3 dark:border-gray-800"
        >
          <UCheckbox
            v-model="combinedClass"
            label="Combined class (one teacher serves combined classes; each class still keeps its register)"
          />
          <UCheckbox
            v-model="extendedDevotional"
            label="Sunday School extended into Devotional Service (marks Devotional as Extended Sunday School)"
          />
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="font-semibold">Mark attendance</h2>
            <span class="text-sm tabular-nums text-gray-500 dark:text-gray-400">
              {{ checkedCount }} of {{ detail.enrolled_count }} present ·
              {{ detail.away_count ?? 0 }} temporarily away ·
              {{ detail.absent_count ?? 0 }} absent
            </span>
          </div>
        </template>
        <p v-if="detail.enrolled_count === 0" class="text-sm text-gray-500">
          No students are enrolled in this class yet. Enrol members from the
          <NuxtLink
            :to="`/sunday-school/${detail.class}`"
            class="text-primary-700 underline dark:text-afc-300"
          >
            class page
          </NuxtLink>
          first — enrolment is strictly by age.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li
            v-for="student in detail.students"
            :key="student.id"
            class="flex items-center gap-3 py-2"
          >
            <UCheckbox
              v-model="presentMap[student.id]"
              :aria-label="`Mark ${student.display_name} present`"
            />
            <NuxtLink
              :to="`/people/${student.id}`"
              class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
            >
              {{ student.display_name }}
            </NuxtLink>
            <span class="text-xs text-gray-500 dark:text-gray-400">
              {{ student.age != null ? `Age ${student.age}` : 'Age unknown' }}
              <span v-if="student.gender"> · {{ student.gender }}</span>
              <span v-if="student.branch_name"> · {{ student.branch_name }}</span>
            </span>
            <UBadge
              v-if="student.away_status"
              color="warning"
              variant="subtle"
              size="xs"
              :title="student.away_note ?? undefined"
            >
              Temporary away ·
              {{ AWAY_LABELS[student.away_status] ?? student.away_status }}
            </UBadge>
            <span v-if="student.notes" class="text-xs italic text-gray-500">
              {{ student.notes }}
            </span>
          </li>
        </ul>
        <div
          v-if="awayGroups.length > 0"
          class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/30"
        >
          <p
            class="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200"
          >
            Temporarily away — not counted as absent
          </p>
          <div class="grid gap-2 sm:grid-cols-2">
            <div v-for="group in awayGroups" :key="group.key">
              <p class="text-xs font-semibold">{{ group.label }}</p>
              <ul class="mt-1 space-y-0.5 text-xs">
                <li v-for="student in group.students" :key="student.id">
                  {{ student.display_name }}
                  <span v-if="student.away_note">· {{ student.away_note }}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <div class="mt-4 flex justify-end">
          <PermissionGate
            :collection="COLLECTIONS.sundaySchoolAttendance"
            action="create"
          >
            <UButton
              icon="i-lucide-save"
              label="Save attendance"
              :loading="savingAttendance"
              :disabled="detail.enrolled_count === 0"
              @click="saveAttendance"
            />
          </PermissionGate>
        </div>
      </UCard>
    </template>
  </div>
</template>
