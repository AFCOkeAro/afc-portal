<script setup lang="ts">
/**
 * Organisers (Dec 2026): per-event collaborator access. Each organiser
 * carries areas (details/schedule/speakers/resources/budget/registration)
 * enforced server-side on the write routes; their reads stay inside
 * their own branch/zone scope, so a branch organiser sees their
 * branch's registrations and can record expenses, but nothing beyond.
 * Presets are shortcuts over the same area set — never a second model.
 */
interface Props {
  eventId: string
  canManage: boolean
}

const props = defineProps<Props>()
const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface CollaboratorRow {
  id: string
  person: string
  person_name: string
  areas: string[]
  read_only_areas: string[]
}
type AreaMode = 'none' | 'read' | 'write'
const MODE_OPTIONS = [
  { label: 'No access', value: 'none' },
  { label: 'Read only', value: 'read' },
  { label: 'Read & write', value: 'write' },
]

const AREA_LABELS: Record<string, string> = {
  details: 'Programme details',
  schedule: 'Schedule & sessions',
  speakers: 'Speakers',
  resources: 'Resources',
  budget: 'Budget & expenses',
  registration: 'Registrations & check-in',
  announcements: 'Announcements',
  drive: 'Event Drive',
}
const AREA_KEYS = Object.keys(AREA_LABELS)
const PRESETS: Array<{
  label: string
  areas: string[]
  readOnly?: string[]
  hint: string
}> = [
  {
    label: 'Full access',
    areas: [...AREA_KEYS],
    hint: 'Everything on this programme',
  },
  { label: 'Finance', areas: ['budget'], hint: 'Record expenses and income' },
  {
    label: 'Registration desk',
    areas: ['registration'],
    hint: 'Registrations and check-in',
  },
  {
    label: 'Programme team',
    areas: ['schedule', 'speakers', 'resources', 'drive'],
    hint: 'Schedule, speakers, resources, Event Drive',
  },
  { label: 'Details only', areas: ['details'], hint: 'Programme details and reports' },
  {
    label: 'Read-only viewer',
    areas: [...AREA_KEYS],
    readOnly: [...AREA_KEYS],
    hint: 'Can open every area but change nothing',
  },
]

const rows = ref<CollaboratorRow[]>([])
const pending = ref(false)
const error = ref('')
const notice = ref('')
const newPerson = ref('')
const newAreas = ref<string[]>(['registration'])
const newReadOnly = ref<string[]>([])
const preset = ref('Registration desk')
const saving = ref(false)
const busyId = ref<string | null>(null)

const presetOptions = PRESETS.map((p: (typeof PRESETS)[number]) => ({
  label: `${p.label} — ${p.hint}`,
  value: p.label,
}))

function applyPreset(label: string): void {
  preset.value = label
  const found = PRESETS.find((p: (typeof PRESETS)[number]) => p.label === label)
  if (found) {
    newAreas.value = [...found.areas]
    newReadOnly.value = [...(found.readOnly ?? [])]
  }
}

function modeFor(areas: string[], readOnly: string[], key: string): AreaMode {
  if (!areas.includes(key)) return 'none'
  return readOnly.includes(key) ? 'read' : 'write'
}
function setMode(
  areas: string[],
  readOnly: string[],
  key: string,
  mode: AreaMode,
): { areas: string[]; readOnly: string[] } {
  const nextAreas = areas.filter((entry: string) => entry !== key)
  const nextReadOnly = readOnly.filter((entry: string) => entry !== key)
  if (mode !== 'none') nextAreas.push(key)
  if (mode === 'read') nextReadOnly.push(key)
  return { areas: nextAreas, readOnly: nextReadOnly }
}
function newMode(key: string): AreaMode {
  return modeFor(newAreas.value, newReadOnly.value, key)
}
function setNewMode(key: string, mode: string): void {
  const next = setMode(newAreas.value, newReadOnly.value, key, mode as AreaMode)
  newAreas.value = next.areas
  newReadOnly.value = next.readOnly
}
function rowMode(row: CollaboratorRow, key: string): AreaMode {
  return modeFor(row.areas, row.read_only_areas, key)
}
function setRowMode(row: CollaboratorRow, key: string, mode: string): void {
  const next = setMode(row.areas, row.read_only_areas, key, mode as AreaMode)
  row.areas = next.areas
  row.read_only_areas = next.readOnly
}

async function load(): Promise<void> {
  pending.value = true
  error.value = ''
  try {
    const res = await api.get<{ data: CollaboratorRow[] }>(
      `/api/events/${props.eventId}/collaborators`,
    )
    rows.value = (res.data ?? []).map((row: CollaboratorRow) => ({
      ...row,
      areas: Array.isArray(row.areas) ? row.areas : [],
      read_only_areas: Array.isArray(row.read_only_areas) ? row.read_only_areas : [],
    }))
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not load organisers'
  } finally {
    pending.value = false
  }
}

async function addOrganiser(): Promise<void> {
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    await api.post(`/api/events/${props.eventId}/collaborators`, {
      person: newPerson.value,
      areas: newAreas.value,
      read_only_areas: newReadOnly.value,
    })
    newPerson.value = ''
    newReadOnly.value = []
    notice.value = 'Organiser added.'
    await load()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not add that organiser'
  } finally {
    saving.value = false
  }
}

async function saveAreas(row: CollaboratorRow): Promise<void> {
  busyId.value = row.id
  error.value = ''
  try {
    await api.patch(`/api/events/${props.eventId}/collaborators/${row.id}`, {
      areas: row.areas,
      read_only_areas: row.read_only_areas,
    })
    notice.value = `Access updated for ${row.person_name}.`
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not update that access'
    await load()
  } finally {
    busyId.value = null
  }
}

async function removeOrganiser(row: CollaboratorRow): Promise<void> {
  const ok = await confirmAction({
    title: 'Remove organiser?',
    message: `Remove ${row.person_name} from this event's organisers?`,
    confirmLabel: 'Remove organiser',
  })
  if (!ok) return
  busyId.value = row.id
  try {
    await api.remove(`/api/events/${props.eventId}/collaborators/${row.id}`)
    notice.value = `Removed ${row.person_name}.`
    await load()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not remove that organiser'
  } finally {
    busyId.value = null
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div>
    <p class="mb-3 text-sm text-gray-500">
      Organisers get scoped access to this programme only, through the areas below. Each
      area can be <strong>Read only</strong> (they see it but cannot change anything) or
      <strong>Read &amp; write</strong>. They sign in with their existing portal account
      (staff or member) and land on the Event organiser workspace at /organiser — no staff
      role is needed.
    </p>
    <p v-if="error !== ''" class="mb-3 text-sm text-red-600">{{ error }}</p>
    <p v-else-if="notice !== ''" class="mb-3 text-sm text-green-700">{{ notice }}</p>

    <UCard v-if="canManage" class="mb-4">
      <template #header>
        <h3 class="font-semibold">Add an organiser</h3>
      </template>
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField label="Add a person">
          <EntitySelect
            v-model="newPerson"
            :items="personOptions"
            placeholder="Type a name to search…"
            :loading="personPending"
            server-search
            class="w-full"
            @update:search-term="onPersonSearch"
          />
        </UFormField>
        <UFormField label="Access level">
          <USelect
            :model-value="preset"
            :items="presetOptions"
            class="w-full"
            @update:model-value="applyPreset(String($event))"
          />
        </UFormField>
      </div>
      <div class="mt-3 grid gap-2 sm:grid-cols-2">
        <div
          v-for="key in AREA_KEYS"
          :key="key"
          class="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-2 py-1 text-sm dark:border-gray-800"
        >
          <span>{{ AREA_LABELS[key] }}</span>
          <USelect
            :model-value="newMode(key)"
            :items="MODE_OPTIONS"
            size="xs"
            class="w-32"
            :aria-label="`${AREA_LABELS[key]} access`"
            @update:model-value="setNewMode(key, String($event))"
          />
        </div>
      </div>
      <UButton
        class="mt-3"
        size="sm"
        icon="i-lucide-plus"
        label="Add organiser"
        :loading="saving"
        :disabled="newPerson === '' || newAreas.length === 0"
        @click="addOrganiser"
      />
    </UCard>

    <p v-if="pending" role="status" aria-live="polite" class="text-sm text-gray-500">
      Loading organisers…
    </p>
    <EmptyState
      v-else-if="rows.length === 0"
      title="No organisers yet"
      description="Add organisers to delegate parts of this programme without sharing full editor access."
    />
    <ul v-else class="space-y-2">
      <li
        v-for="row in rows"
        :key="row.id"
        class="rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">{{ row.person_name }}</span>
          <span class="ml-auto flex gap-1">
            <UButton
              v-if="canManage"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-save"
              label="Save access"
              :loading="busyId === row.id"
              @click="saveAreas(row)"
            />
            <UButton
              v-if="canManage"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              :aria-label="`Remove ${row.person_name}`"
              @click="removeOrganiser(row)"
            />
          </span>
        </div>
        <div v-if="canManage" class="mt-2 grid gap-2 sm:grid-cols-2">
          <div
            v-for="key in AREA_KEYS"
            :key="key"
            class="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-2 py-1 text-xs dark:border-gray-800"
          >
            <span>{{ AREA_LABELS[key] }}</span>
            <USelect
              :model-value="rowMode(row, key)"
              :items="MODE_OPTIONS"
              size="xs"
              class="w-32"
              :aria-label="`${row.person_name} — ${AREA_LABELS[key]} access`"
              @update:model-value="setRowMode(row, key, String($event))"
            />
          </div>
        </div>
        <div v-else class="mt-2 flex flex-wrap gap-1">
          <UBadge
            v-for="key in row.areas"
            :key="key"
            :color="row.read_only_areas.includes(key) ? 'neutral' : 'primary'"
            variant="subtle"
            class="text-xs"
          >
            {{ AREA_LABELS[key] }}
            <span v-if="row.read_only_areas.includes(key)"> · read only</span>
          </UBadge>
        </div>
      </li>
    </ul>
  </div>
</template>
