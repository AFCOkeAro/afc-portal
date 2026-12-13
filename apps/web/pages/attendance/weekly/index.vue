<script setup lang="ts">
definePageMeta({ layout: 'public' })

const api = useApi()
const route = useRoute()

/**
 * Weekly attendance sheet (board Dec 2026): one simple form per branch
 * Sunday — every service with held/special marks, Adults/Children by
 * male/female (total-only allowed), Sunday School teachers + classes,
 * Prayer Room counts, blessings, and the previous-Wednesday Bible Study
 * + Teachers Conference submission checks. Wednesday Bible Study and
 * special programs (wedding/funeral/concert) are sibling sheet kinds.
 * Access: staff session, or the standing branch PIN (no weekly codes).
 */

interface AccessBranch {
  id: string
  name: string
}
interface SheetRow {
  category: string
  label: string
  male: string
  female: string
  total: string
}
interface ServiceState {
  service_key: string
  label: string
  held: boolean
  is_special: boolean
  special_note: string
  rows: SheetRow[]
}
interface LoadedSheet {
  id: string
  kind: string
  service_date: string
  special_program: string | null
  special_note: string | null
  bible_study_submitted: boolean
  teachers_conference_submitted: boolean
  salvation: number | null
  sanctification: number | null
  baptism_holy_ghost: number | null
  healing: number | null
  reanointing: number | null
  other_count: number | null
  ssClasses: Array<{ id: string; class_name: string }>
  bibleStudyCentres: Array<{ id: string; name: string }>
  services: Array<{
    service_key: string
    held: boolean
    is_special: boolean
    special_note: string | null
    rows: Array<{
      category: string
      label: string
      male: number | null
      female: number | null
      total: number | null
    }>
  }>
}

const accessVia = ref<string | null>(null)
const accessBranches = ref<AccessBranch[]>([])
const probing = ref(true)

const kind = ref<'sunday' | 'bible_study' | 'special'>(
  route.query.kind === 'bible_study' || route.query.kind === 'special'
    ? (route.query.kind as 'bible_study' | 'special')
    : 'sunday',
)

function lastSundayIso(): string {
  const d = new Date()
  d.setDate(d.getDate() - d.getDay())
  return d.toISOString().slice(0, 10)
}
function lastWednesdayIso(): string {
  const d = new Date()
  const delta = (d.getDay() + 4) % 7
  d.setDate(d.getDate() - delta)
  return d.toISOString().slice(0, 10)
}
function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function defaultDateFor(k: string): string {
  if (
    typeof route.query.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(route.query.date)
  ) {
    return route.query.date
  }
  if (k === 'bible_study') return lastWednesdayIso()
  if (k === 'special') return todayIso()
  return lastSundayIso()
}

const branchId = ref('')
const serviceDate = ref(defaultDateFor(kind.value))
const specialProgram = ref('wedding')
const specialNote = ref('')
const bibleStudySubmitted = ref(false)
const teachersConferenceSubmitted = ref(false)
const blessings = ref({
  salvation: '',
  sanctification: '',
  baptism_holy_ghost: '',
  healing: '',
  reanointing: '',
  other_count: '',
})

const services = ref<ServiceState[]>([])
const ssClasses = ref<Array<{ id: string; class_name: string }>>([])
const bibleStudyCentres = ref<Array<{ id: string; name: string }>>([])

function emptyRow(category: string, label: string): SheetRow {
  return { category, label, male: '', female: '', total: '' }
}

function defaultServices(k: string): ServiceState[] {
  if (k === 'bible_study') {
    return [
      {
        service_key: 'bible_study',
        label: 'Bible Study (Wednesday)',
        held: true,
        is_special: false,
        special_note: '',
        rows: [
          emptyRow('centre:church', 'Church'),
          ...bibleStudyCentres.value.map((c: { id: string; name: string }) =>
            emptyRow(`centre:${c.id}`, c.name),
          ),
        ],
      },
    ]
  }
  if (k === 'special') {
    return [
      {
        service_key: 'special',
        label: 'Special Program',
        held: true,
        is_special: true,
        special_note: '',
        rows: [
          emptyRow('adults', 'Adults'),
          emptyRow('children', 'Children'),
          emptyRow('newcomers', 'Newcomers'),
        ],
      },
    ]
  }
  const capability = (
    key: string,
    label: string,
    firstLabel = 'Adults',
  ): ServiceState => ({
    service_key: key,
    label,
    held: true,
    is_special: false,
    special_note: '',
    rows: [
      emptyRow(
        firstLabel === 'Adults / Teachers' ? 'adults_teachers' : 'adults',
        firstLabel,
      ),
      emptyRow('children', 'Children'),
      emptyRow('newcomers', 'Newcomers'),
    ],
  })
  return [
    {
      service_key: 'sunday_school',
      label: 'Sunday School Service',
      held: true,
      is_special: false,
      special_note: '',
      rows: [
        emptyRow('prayer_0730', 'Prayer Room — 7:30 AM'),
        emptyRow('prayer_0830', 'Prayer Room — 8:30 AM'),
        emptyRow('teachers', 'Teachers'),
        ...ssClasses.value.map((c: { id: string; class_name: string }) =>
          emptyRow(`class:${c.id}`, c.class_name),
        ),
        emptyRow('newcomers', 'Newcomers'),
      ],
    },
    capability('elementary', 'Elementary Service'),
    capability('devotional_children', 'Children Devotional Service', 'Adults / Teachers'),
    capability('devotional_adults', 'Adults Devotional Service'),
    capability('youth', 'Young People Service'),
    capability('revival', 'Evening Revival and Evangelistic Service'),
  ]
}

function rowTotal(row: SheetRow): number {
  const male = row.male === '' ? null : Number(row.male)
  const female = row.female === '' ? null : Number(row.female)
  const total = row.total === '' ? null : Number(row.total)
  if (male != null || female != null) return (male ?? 0) + (female ?? 0)
  return total ?? 0
}

function serviceTotal(service: ServiceState): number {
  if (!service.held) return 0
  return service.rows
    .filter((r) => r.category !== 'newcomers')
    .reduce((sum, r) => sum + rowTotal(r), 0)
}

function numOrNull(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  const num = Number(trimmed)
  return Number.isFinite(num) ? Math.round(num) : null
}

const loadingSheet = ref(false)
const saving = ref(false)
const saveError = ref('')
const saveMessage = ref('')
const loadedSheetId = ref<string | null>(null)

async function loadSheet(): Promise<void> {
  services.value = defaultServices(kind.value)
  bibleStudySubmitted.value = false
  teachersConferenceSubmitted.value = false
  blessings.value = {
    salvation: '',
    sanctification: '',
    baptism_holy_ghost: '',
    healing: '',
    reanointing: '',
    other_count: '',
  }
  loadedSheetId.value = null
  if (!branchId.value) return
  loadingSheet.value = true
  try {
    const res = await api.get<{ data: LoadedSheet | null }>('/api/attendance/sheets', {
      query: { branch: branchId.value, date: serviceDate.value, kind: kind.value },
    })
    const sheet = res.data
    if (!sheet) return
    loadedSheetId.value = sheet.id
    ssClasses.value = sheet.ssClasses ?? ssClasses.value
    bibleStudyCentres.value = sheet.bibleStudyCentres ?? bibleStudyCentres.value
    // Rebuild defaults with the catalogues, then merge saved values.
    services.value = defaultServices(kind.value)
    bibleStudySubmitted.value = sheet.bible_study_submitted === true
    teachersConferenceSubmitted.value = sheet.teachers_conference_submitted === true
    specialProgram.value = sheet.special_program ?? specialProgram.value
    specialNote.value = sheet.special_note ?? ''
    blessings.value = {
      salvation: sheet.salvation != null ? String(sheet.salvation) : '',
      sanctification: sheet.sanctification != null ? String(sheet.sanctification) : '',
      baptism_holy_ghost:
        sheet.baptism_holy_ghost != null ? String(sheet.baptism_holy_ghost) : '',
      healing: sheet.healing != null ? String(sheet.healing) : '',
      reanointing: sheet.reanointing != null ? String(sheet.reanointing) : '',
      other_count: sheet.other_count != null ? String(sheet.other_count) : '',
    }
    for (const saved of sheet.services) {
      const target = services.value.find(
        (s: ServiceState) => s.service_key === saved.service_key,
      )
      if (!target) continue
      target.held = saved.held !== false
      target.is_special = saved.is_special === true
      target.special_note = saved.special_note ?? ''
      for (const savedRow of saved.rows) {
        const row = target.rows.find(
          (r: SheetRow) => r.category === savedRow.category && r.label === savedRow.label,
        )
        if (row) {
          row.male = savedRow.male != null ? String(savedRow.male) : ''
          row.female = savedRow.female != null ? String(savedRow.female) : ''
          row.total = savedRow.total != null ? String(savedRow.total) : ''
        }
      }
    }
  } catch {
    // A missing sheet is the normal first-open state; keep defaults.
  } finally {
    loadingSheet.value = false
  }
}

async function refreshCataloguesAndLoad(): Promise<void> {
  if (!branchId.value) return
  // Catalogues ride along on any existing sheet; for a first open, fetch
  // the branch's classes/centres through the sheet probe of any kind.
  await loadSheet()
  if (ssClasses.value.length === 0 && bibleStudyCentres.value.length === 0) {
    try {
      const probe = await api.get<{ data: LoadedSheet | null }>(
        '/api/attendance/sheets',
        { query: { branch: branchId.value, date: serviceDate.value, kind: 'sunday' } },
      )
      ssClasses.value = probe.data?.ssClasses ?? []
      bibleStudyCentres.value = probe.data?.bibleStudyCentres ?? []
      if (!loadedSheetId.value) services.value = defaultServices(kind.value)
    } catch {
      // Catalogues are aids; the form still works with typed labels.
    }
  }
}

async function saveSheet(): Promise<void> {
  saving.value = true
  saveError.value = ''
  saveMessage.value = ''
  try {
    const res = await api.put<{ data: { id: string } }>('/api/attendance/sheets', {
      id: loadedSheetId.value ?? undefined,
      branch: branchId.value,
      service_date: serviceDate.value,
      kind: kind.value,
      special_program: kind.value === 'special' ? specialProgram.value : null,
      special_note: kind.value === 'special' ? specialNote.value || null : null,
      bible_study_submitted: bibleStudySubmitted.value,
      teachers_conference_submitted: teachersConferenceSubmitted.value,
      blessings: {
        salvation: numOrNull(blessings.value.salvation),
        sanctification: numOrNull(blessings.value.sanctification),
        baptism_holy_ghost: numOrNull(blessings.value.baptism_holy_ghost),
        healing: numOrNull(blessings.value.healing),
        reanointing: numOrNull(blessings.value.reanointing),
        other_count: numOrNull(blessings.value.other_count),
      },
      services: services.value.map((s: ServiceState) => ({
        service_key: s.service_key,
        held: s.held,
        is_special: s.is_special,
        special_note: s.special_note.trim() || null,
        rows: s.rows.map((r: SheetRow) => ({
          category: r.category,
          label: r.label,
          male: numOrNull(r.male),
          female: numOrNull(r.female),
          total: numOrNull(r.total),
        })),
      })),
    })
    loadedSheetId.value = res.data.id
    saveMessage.value = 'Attendance saved. Thank you!'
  } catch (error) {
    saveError.value = (error as Error).message
  } finally {
    saving.value = false
  }
}

const blessingsTotal = computed(
  () =>
    (numOrNull(blessings.value.salvation) ?? 0) +
    (numOrNull(blessings.value.sanctification) ?? 0) +
    (numOrNull(blessings.value.baptism_holy_ghost) ?? 0) +
    (numOrNull(blessings.value.healing) ?? 0) +
    (numOrNull(blessings.value.reanointing) ?? 0) +
    (numOrNull(blessings.value.other_count) ?? 0),
)

// PIN gate (no staff session): branch picker + standing PIN.
const pinBranch = ref('')
const pinValue = ref('')
const pinError = ref('')
const pinBusy = ref(false)
const publicBranches = ref<AccessBranch[]>([])
async function unlockWithPin(): Promise<void> {
  pinBusy.value = true
  pinError.value = ''
  try {
    await api.post('/api/attendance/sheets/branch-access', {
      branch: pinBranch.value,
      pin: pinValue.value,
    })
    await probeAccess()
  } catch (error) {
    pinError.value = (error as Error).message
  } finally {
    pinBusy.value = false
  }
}

async function probeAccess(): Promise<void> {
  probing.value = true
  try {
    const res = await api.get<{ data: { via: string | null; branches: AccessBranch[] } }>(
      '/api/attendance/sheets/access',
    )
    accessVia.value = res.data.via
    accessBranches.value = res.data.branches
    const wanted = typeof route.query.branch === 'string' ? route.query.branch : ''
    const preferred = accessBranches.value.find((b: AccessBranch) => b.id === wanted)
    branchId.value = preferred?.id ?? accessBranches.value[0]?.id ?? ''
    if (accessVia.value) await refreshCataloguesAndLoad()
  } catch {
    accessVia.value = null
  } finally {
    probing.value = false
  }
}

onMounted(async () => {
  try {
    const rows =
      await api.get<Array<{ id: string; name: string }>>('/api/public/branches')
    publicBranches.value = Array.isArray(rows) ? rows : []
  } catch {
    publicBranches.value = []
  }
  await probeAccess()
})

watch(kind, async (next: 'sunday' | 'bible_study' | 'special') => {
  serviceDate.value =
    next === 'bible_study'
      ? lastWednesdayIso()
      : next === 'special'
        ? todayIso()
        : lastSundayIso()
  if (accessVia.value) await loadSheet()
})
</script>

<template>
  <div>
    <PageHeader
      title="Weekly attendance"
      description="One simple sheet per branch Sunday: every service, held or not held, with adults and children counted by male and female."
    >
      <template #actions>
        <UButton
          :to="`/attendance/weekly/print?branch=${branchId}&from=${serviceDate}&to=${serviceDate}`"
          color="neutral"
          variant="outline"
          icon="i-lucide-printer"
          label="Print sheet"
          :disabled="!branchId"
        />
      </template>
    </PageHeader>

    <div v-if="probing" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <!-- PIN gate: no staff session -->
    <UCard v-else-if="!accessVia" class="mx-auto max-w-md">
      <template #header>
        <h2 class="font-semibold">Branch attendance</h2>
      </template>
      <p class="text-sm text-gray-500 dark:text-gray-400">
        Enter your branch PIN to open this week’s attendance sheet. Your branch leader can
        set or change the PIN.
      </p>
      <div class="mt-3 space-y-3">
        <UFormField label="Branch">
          <EntitySelect
            v-model="pinBranch"
            :items="
              publicBranches.map((b: AccessBranch) => ({ label: b.name, value: b.id }))
            "
            placeholder="Select branch…"
            class="w-full"
            aria-label="Branch"
          />
        </UFormField>
        <UFormField label="Branch PIN">
          <UInput
            v-model="pinValue"
            type="password"
            class="w-full"
            aria-label="Branch PIN"
            @keyup.enter="unlockWithPin"
          />
        </UFormField>
        <UAlert
          v-if="pinError"
          color="error"
          variant="subtle"
          title="Could not unlock"
          :description="pinError"
        />
        <UButton
          block
          icon="i-lucide-lock-open"
          label="Open attendance sheet"
          :loading="pinBusy"
          :disabled="!pinBranch || !pinValue"
          @click="unlockWithPin"
        />
        <p class="text-xs text-gray-500">
          Staff with a church account can
          <NuxtLink to="/login" class="underline">sign in</NuxtLink> instead.
        </p>
      </div>
    </UCard>

    <template v-else>
      <UCard class="mb-4">
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Branch" class="min-w-52 flex-1">
            <EntitySelect
              v-model="branchId"
              :items="
                accessBranches.map((b: AccessBranch) => ({ label: b.name, value: b.id }))
              "
              placeholder="Select branch…"
              class="w-full"
              aria-label="Branch"
              @update:model-value="refreshCataloguesAndLoad"
            />
          </UFormField>
          <UFormField label="Sheet">
            <USelect
              v-model="kind"
              :items="[
                { label: 'Sunday services', value: 'sunday' },
                { label: 'Bible Study (Wednesday)', value: 'bible_study' },
                { label: 'Special program', value: 'special' },
              ]"
              class="w-52"
              aria-label="Sheet type"
            />
          </UFormField>
          <UFormField
            :label="
              kind === 'bible_study'
                ? 'Wednesday'
                : kind === 'special'
                  ? 'Program date'
                  : 'Sunday'
            "
          >
            <UInput
              v-model="serviceDate"
              type="date"
              aria-label="Sheet date"
              @change="loadSheet"
            />
          </UFormField>
          <UFormField v-if="kind === 'special'" label="Program">
            <USelect
              v-model="specialProgram"
              :items="[
                { label: 'Wedding', value: 'wedding' },
                { label: 'Funeral', value: 'funeral' },
                { label: 'Concert / Night of Music', value: 'concert' },
                { label: 'Other', value: 'other' },
              ]"
              class="w-48"
              aria-label="Special program type"
            />
          </UFormField>
        </div>
        <UFormField v-if="kind === 'special'" label="Program note" class="mt-3">
          <UInput
            v-model="specialNote"
            placeholder="e.g. Apostle’s wedding reception"
            class="w-full"
            aria-label="Special program note"
          />
        </UFormField>
      </UCard>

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

      <div v-if="loadingSheet" class="flex justify-center py-8">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <div v-else class="space-y-4">
        <UCard v-for="service in services" :key="service.service_key">
          <template #header>
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="font-semibold">{{ service.label }}</h2>
              <span class="ms-auto flex flex-wrap items-center gap-4 text-sm">
                <label class="flex items-center gap-1.5">
                  <UCheckbox v-model="service.held" aria-label="Service was held" />
                  Held
                </label>
                <label class="flex items-center gap-1.5">
                  <UCheckbox
                    v-model="service.is_special"
                    aria-label="Mark as special service"
                  />
                  Special service
                </label>
                <UInput
                  v-if="service.is_special"
                  v-model="service.special_note"
                  placeholder="What makes it special?"
                  class="w-56"
                  :aria-label="`Special note for ${service.label}`"
                />
                <span class="tabular-nums font-semibold">
                  Total {{ service.held ? serviceTotal(service) : '—' }}
                </span>
              </span>
            </div>
          </template>

          <p v-if="!service.held" class="text-sm text-gray-500">
            Marked as not held this week — no counts needed.
          </p>
          <div v-else class="overflow-x-auto">
            <table class="min-w-full text-sm">
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-1.5 font-medium">
                    {{
                      service.service_key === 'bible_study'
                        ? 'Centre'
                        : service.service_key === 'sunday_school'
                          ? 'Class'
                          : 'Group'
                    }}
                  </th>
                  <th class="px-2 py-1.5 font-medium">Male</th>
                  <th class="px-2 py-1.5 font-medium">Female</th>
                  <th class="px-2 py-1.5 font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in service.rows"
                  :key="`${service.service_key}:${row.category}`"
                  class="border-t border-gray-100 dark:border-gray-800"
                >
                  <td class="px-2 py-1.5 font-medium">{{ row.label }}</td>
                  <td class="px-2 py-1.5">
                    <UInput
                      v-model="row.male"
                      type="number"
                      min="0"
                      class="w-24"
                      :aria-label="`${row.label} male`"
                    />
                  </td>
                  <td class="px-2 py-1.5">
                    <UInput
                      v-model="row.female"
                      type="number"
                      min="0"
                      class="w-24"
                      :aria-label="`${row.label} female`"
                    />
                  </td>
                  <td class="px-2 py-1.5">
                    <UInput
                      v-model="row.total"
                      type="number"
                      min="0"
                      class="w-24"
                      :disabled="row.male !== '' || row.female !== ''"
                      :aria-label="`${row.label} total`"
                    />
                    <span
                      v-if="row.male !== '' || row.female !== ''"
                      class="ms-2 tabular-nums font-semibold"
                    >
                      {{ rowTotal(row) }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <UCard v-if="kind === 'sunday'">
          <template #header>
            <h2 class="font-semibold">Before you save — weekly checks</h2>
          </template>
          <div class="space-y-2 text-sm">
            <label class="flex items-center gap-2">
              <UCheckbox
                v-model="bibleStudySubmitted"
                aria-label="Previous Wednesday Bible Study submitted"
              />
              Previous Wednesday Bible Study attendance submitted
            </label>
            <p v-if="!bibleStudySubmitted" class="text-amber-600 dark:text-amber-400">
              Not yet — submit the Bible Study sheet for last Wednesday if it was held.
            </p>
            <label class="flex items-center gap-2">
              <UCheckbox
                v-model="teachersConferenceSubmitted"
                aria-label="Sunday School Teachers Conference submitted"
              />
              Sunday School Teachers Conference attendance submitted
            </label>
            <p
              v-if="!teachersConferenceSubmitted"
              class="text-amber-600 dark:text-amber-400"
            >
              Not yet — confirm the Teachers Conference record was submitted this week.
            </p>
          </div>
        </UCard>

        <UCard v-if="kind === 'sunday'">
          <template #header>
            <h2 class="font-semibold">Record of blessings</h2>
          </template>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
            <UFormField label="Salvation">
              <UInput
                v-model="blessings.salvation"
                type="number"
                min="0"
                class="w-full"
                aria-label="Salvation count"
              />
            </UFormField>
            <UFormField label="Sanctification">
              <UInput
                v-model="blessings.sanctification"
                type="number"
                min="0"
                class="w-full"
                aria-label="Sanctification count"
              />
            </UFormField>
            <UFormField label="Baptism Holy Ghost">
              <UInput
                v-model="blessings.baptism_holy_ghost"
                type="number"
                min="0"
                class="w-full"
                aria-label="Baptism of the Holy Ghost count"
              />
            </UFormField>
            <UFormField label="Healing">
              <UInput
                v-model="blessings.healing"
                type="number"
                min="0"
                class="w-full"
                aria-label="Healing count"
              />
            </UFormField>
            <UFormField label="Re-anointing">
              <UInput
                v-model="blessings.reanointing"
                type="number"
                min="0"
                class="w-full"
                aria-label="Re-anointing count"
              />
            </UFormField>
            <UFormField label="Others">
              <UInput
                v-model="blessings.other_count"
                type="number"
                min="0"
                class="w-full"
                aria-label="Other blessings count"
              />
            </UFormField>
            <UFormField label="Total">
              <p class="py-2 text-lg font-bold tabular-nums">{{ blessingsTotal }}</p>
            </UFormField>
          </div>
        </UCard>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            icon="i-lucide-save"
            label="Save attendance"
            size="lg"
            :loading="saving"
            @click="saveSheet"
          />
          <UButton
            to="/attendance"
            color="neutral"
            variant="outline"
            label="Back to attendance"
          />
        </div>
      </div>
    </template>
  </div>
</template>
