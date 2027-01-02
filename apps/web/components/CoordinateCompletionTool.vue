<script setup lang="ts">
interface CoordinateItem {
  kind: 'branch' | 'bsc' | 'school' | 'household' | 'person'
  id: string
  name: string
  code: string | null
  category: string | null
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  address: string
  contact_name: string | null
  phone: string | null
  email: string | null
  missing: boolean
}

interface CoordinatePermissions {
  read: boolean
  update: boolean
}

interface CoordinateImportResult {
  total_rows: number
  updated: number
  errors: number
  results: Array<{
    row: number
    kind: string
    id: string
    status: 'updated' | 'skipped' | 'error'
    message: string
  }>
}

const api = useApi()
const items = ref<CoordinateItem[]>([])
const coordinatePermissions = ref<Record<string, CoordinatePermissions>>({})
const counts = ref({ branch: 0, bsc: 0, school: 0, household: 0, person: 0 })
const loading = ref(false)
const loadingError = ref('')
const selectedFile = ref<File | null>(null)
const importing = ref(false)
const importError = ref('')
const importResult = ref<CoordinateImportResult | null>(null)
const geocodingKey = ref('')
const geocodeErrors = ref<Record<string, string>>({})

const kindLabels: Record<string, string> = {
  branch: 'Churches',
  bsc: 'Bible Study Centres',
  school: 'Schools / outreach',
  household: 'Households',
  person: 'People',
}
const kindShortLabels: Record<string, string> = {
  branch: 'Church',
  bsc: 'BSC',
  school: 'School',
  household: 'Household',
  person: 'Person',
}
const canImport = computed(
  () =>
    Boolean(coordinatePermissions.value.branch?.update) ||
    Boolean(coordinatePermissions.value.bsc?.update) ||
    Boolean(coordinatePermissions.value.school?.update) ||
    Boolean(coordinatePermissions.value.household?.update) ||
    Boolean(coordinatePermissions.value.person?.update),
)
const errorResults = computed(() =>
  (importResult.value?.results ?? [])
    .filter((row: { status: string }) => row.status === 'error')
    .slice(0, 30),
)

async function loadMissing(): Promise<void> {
  loading.value = true
  loadingError.value = ''
  try {
    const res = await api.get<{
      data: {
        items: CoordinateItem[]
        counts: Record<string, number>
        permissions: Record<string, CoordinatePermissions>
      }
    }>('/api/coordinates/missing')
    items.value = res.data.items ?? []
    counts.value = {
      branch: Number(res.data.counts?.branch ?? 0),
      bsc: Number(res.data.counts?.bsc ?? 0),
      school: Number(res.data.counts?.school ?? 0),
      household: Number(res.data.counts?.household ?? 0),
      person: Number(res.data.counts?.person ?? 0),
    }
    coordinatePermissions.value = res.data.permissions ?? {}
  } catch (cause) {
    loadingError.value =
      (cause as { message?: string }).message ?? 'Could not load missing coordinates'
  } finally {
    loading.value = false
  }
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement
  selectedFile.value = input.files?.[0] ?? null
  importError.value = ''
  importResult.value = null
}

async function importCsv(): Promise<void> {
  if (!selectedFile.value) return
  importing.value = true
  importError.value = ''
  importResult.value = null
  try {
    const csv = await selectedFile.value.text()
    const res = await api.post<{ data: CoordinateImportResult }>(
      '/api/coordinates/import',
      { csv },
    )
    importResult.value = res.data
    await loadMissing()
  } catch (cause) {
    importError.value =
      (cause as { message?: string }).message ?? 'Could not import coordinates'
  } finally {
    importing.value = false
  }
}

async function geocodeItem(item: CoordinateItem): Promise<void> {
  const key = `${item.kind}:${item.id}`
  if (!item.address) {
    geocodeErrors.value = {
      ...geocodeErrors.value,
      [key]: 'This record has no address to geocode.',
    }
    return
  }
  geocodingKey.value = key
  geocodeErrors.value = { ...geocodeErrors.value, [key]: '' }
  try {
    const located = await api.post<{
      data: { latitude: number; longitude: number; display_name: string }
    }>('/api/coordinates/geocode', { address: item.address })
    await api.post('/api/coordinates/set', {
      kind: item.kind,
      id: item.id,
      latitude: located.data.latitude,
      longitude: located.data.longitude,
      overwrite: false,
    })
    await loadMissing()
  } catch (cause) {
    geocodeErrors.value = {
      ...geocodeErrors.value,
      [key]: (cause as { message?: string }).message ?? 'Could not geocode that address',
    }
  } finally {
    geocodingKey.value = ''
  }
}

onMounted(() => {
  void loadMissing()
})
</script>

<template>
  <UCard class="mt-4">
    <template #header>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="font-semibold">Coordinate completion</h2>
          <p class="text-xs text-gray-500">
            Records without usable map coordinates, scoped to your branches. Use the phone
            location button on a row, or download the CSV, fill latitude and longitude
            (inside Nigeria), then upload it to bulk-fill only missing coordinates.
            Existing coordinates are never overwritten.
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            :to="'/api/coordinates/missing.csv'"
            external
            target="_blank"
            icon="i-lucide-download"
            label="Download missing CSV"
            size="sm"
            color="neutral"
            variant="outline"
          />
          <UButton
            :to="'/api/coordinates/template.csv'"
            external
            target="_blank"
            icon="i-lucide-file-down"
            label="Import template"
            size="sm"
            color="neutral"
            variant="outline"
          />
          <UButton
            icon="i-lucide-refresh-cw"
            label="Refresh"
            size="sm"
            color="neutral"
            variant="outline"
            :loading="loading"
            @click="loadMissing"
          />
        </div>
      </div>
    </template>

    <UAlert
      v-if="loadingError"
      color="error"
      variant="subtle"
      :description="loadingError"
    />
    <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      <div
        v-for="(label, kind) in kindLabels"
        :key="kind"
        class="rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
      >
        <p class="text-xs uppercase tracking-wide text-gray-500">{{ label }}</p>
        <p class="text-lg font-semibold">
          {{ counts[kind as keyof typeof counts] ?? 0 }}
        </p>
      </div>
    </div>

    <div
      v-if="items.length"
      class="mt-3 max-h-80 overflow-auto rounded-lg border border-gray-200 dark:border-gray-800"
    >
      <table
        v-table-standard
        class="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800"
      >
        <thead class="sticky top-0 bg-gray-50 dark:bg-gray-900">
          <tr class="text-left uppercase tracking-wide text-gray-500">
            <th class="px-2 py-2 font-medium">Type</th>
            <th class="px-2 py-2 font-medium">Name</th>
            <th class="px-2 py-2 font-medium">Branch / zone</th>
            <th class="px-2 py-2 font-medium">Address</th>
            <th class="px-2 py-2 font-medium">Contact</th>
            <th class="px-2 py-2 font-medium">Set location</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
          <tr v-for="item in items" :key="`${item.kind}:${item.id}`">
            <td class="px-2 py-1.5 whitespace-nowrap">
              {{ kindShortLabels[item.kind] ?? item.kind }}
            </td>
            <td class="px-2 py-1.5">
              <span class="font-medium">{{ item.name }}</span>
              <span v-if="item.code" class="block text-gray-500">{{ item.code }}</span>
            </td>
            <td class="px-2 py-1.5">
              {{ item.branch_name || '—' }}
              <span v-if="item.zone_name" class="block text-gray-500">
                {{ item.zone_name }}
              </span>
            </td>
            <td class="px-2 py-1.5">{{ item.address || '—' }}</td>
            <td class="px-2 py-1.5">
              {{ item.contact_name || '—' }}
              <span v-if="item.phone" class="block text-gray-500">{{ item.phone }}</span>
              <span v-if="item.email" class="block text-gray-500">{{ item.email }}</span>
            </td>
            <td class="px-2 py-1.5">
              <div class="flex flex-wrap items-center gap-1">
                <PhoneLocationButton
                  :id="item.id"
                  :kind="item.kind"
                  :overwrite="false"
                  label="Use my location"
                  compact
                  @saved="loadMissing"
                />
                <UButton
                  v-if="item.address"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-map-pin"
                  label="Geocode address"
                  :loading="geocodingKey === `${item.kind}:${item.id}`"
                  @click="geocodeItem(item)"
                />
              </div>
              <p
                v-if="geocodeErrors[`${item.kind}:${item.id}`]"
                class="mt-1 text-[11px] text-red-600"
              >
                {{ geocodeErrors[`${item.kind}:${item.id}`] }}
              </p>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else-if="!loading" class="mt-3 text-xs text-gray-500">
      No missing coordinates in your visible records.
    </p>

    <div
      v-if="canImport"
      class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
    >
      <h3 class="text-sm font-semibold">Upload filled coordinate CSV</h3>
      <p class="mt-0.5 text-xs text-gray-500">
        Keep the downloaded columns; add latitude and longitude for the rows you captured.
        Rows already carrying coordinates, outside your scope or outside Nigeria are
        rejected.
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept=".csv,text/csv"
          class="text-xs file:mr-2 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-xs file:font-medium dark:file:bg-gray-800"
          @change="onFileChange"
        />
        <UButton
          label="Import coordinates"
          icon="i-lucide-upload"
          size="sm"
          :disabled="!selectedFile"
          :loading="importing"
          @click="importCsv"
        />
      </div>
      <UAlert
        v-if="importError"
        class="mt-2"
        color="error"
        variant="subtle"
        :description="importError"
      />
      <div v-if="importResult" class="mt-2 text-xs">
        <p class="text-emerald-700 dark:text-emerald-300">
          Updated {{ importResult.updated }} of {{ importResult.total_rows }} row(s);
          {{ importResult.errors }} error(s).
        </p>
        <ul
          v-if="errorResults.length"
          class="mt-1 max-h-40 list-disc overflow-auto pl-5 text-red-600 dark:text-red-300"
        >
          <li v-for="row in errorResults" :key="`${row.row}:${row.id}`">
            Row {{ row.row }} · {{ row.kind || 'unknown' }} · {{ row.message }}
          </li>
        </ul>
      </div>
    </div>
  </UCard>
</template>
