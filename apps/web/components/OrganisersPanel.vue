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
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface CollaboratorRow {
  id: string
  person: string
  person_name: string
  areas: string[]
}

const AREA_LABELS: Record<string, string> = {
  details: 'Programme details',
  schedule: 'Schedule & sessions',
  speakers: 'Speakers',
  resources: 'Resources',
  budget: 'Budget & expenses',
  registration: 'Registrations & check-in',
}
const AREA_KEYS = Object.keys(AREA_LABELS)
const PRESETS: Array<{ label: string; areas: string[]; hint: string }> = [
  { label: 'Full access', areas: [...AREA_KEYS], hint: 'Everything on this programme' },
  { label: 'Finance', areas: ['budget'], hint: 'Record expenses and income' },
  {
    label: 'Registration desk',
    areas: ['registration'],
    hint: 'Registrations and check-in',
  },
  {
    label: 'Programme team',
    areas: ['schedule', 'speakers', 'resources'],
    hint: 'Schedule, speakers, resources',
  },
  { label: 'Details only', areas: ['details'], hint: 'Programme details and reports' },
]

const rows = ref<CollaboratorRow[]>([])
const pending = ref(false)
const error = ref('')
const notice = ref('')
const newPerson = ref('')
const newAreas = ref<string[]>(['registration'])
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
  if (found) newAreas.value = [...found.areas]
}

async function load(): Promise<void> {
  pending.value = true
  error.value = ''
  try {
    const res = await api.get<{ data: CollaboratorRow[] }>(
      `/api/events/${props.eventId}/collaborators`,
    )
    rows.value = res.data ?? []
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
    })
    newPerson.value = ''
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
      Organisers get scoped access to this programme only, through the areas ticked below.
      They sign in with their existing portal account (staff or member) and land on the
      Event organiser workspace at /organiser — no staff role is needed.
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
      <div class="mt-3 flex flex-wrap gap-2">
        <label
          v-for="key in AREA_KEYS"
          :key="key"
          class="flex items-center gap-1.5 text-sm"
        >
          <input v-model="newAreas" type="checkbox" :value="key" />
          {{ AREA_LABELS[key] }}
        </label>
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

    <p v-if="pending" class="text-sm text-gray-500">Loading organisers…</p>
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
        <div class="mt-2 flex flex-wrap gap-2">
          <label
            v-for="key in AREA_KEYS"
            :key="key"
            class="flex items-center gap-1.5 text-xs"
          >
            <input
              v-model="row.areas"
              type="checkbox"
              :value="key"
              :disabled="!canManage"
            />
            {{ AREA_LABELS[key] }}
          </label>
        </div>
      </li>
    </ul>
  </div>
</template>
