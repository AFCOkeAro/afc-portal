<script setup lang="ts">
import { COLLECTIONS, outreachWeekStartKey } from '@afc/shared'

interface LocationRow {
  id: string
  name: string
  branch_name?: string | null
  status?: string | null
}
interface ReportRow {
  id: string
  location: string
  location_name: string
  branch_name: string | null
  secretary_person: string | null
  secretary_name: string | null
  week_start: string
  visited: boolean
  nothing_to_report: boolean
  challenges: string | null
  victories: string | null
  notes: string | null
  updated_at: string | null
}

const api = useApi()
const permissions = usePermissions()
const { personOptions, onPersonSearch } = usePersonSearch()
const canCreate = computed(() =>
  permissions.can(COLLECTIONS.outreachWeeklyReports, 'create'),
)
const canDelete = computed(() =>
  permissions.can(COLLECTIONS.outreachWeeklyReports, 'delete'),
)

function currentWeekStart(): string {
  return outreachWeekStartKey(new Date())
}
const locations = ref<LocationRow[]>([])
const reports = ref<ReportRow[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const filterLocation = ref('all')
const filterWeek = ref('')

const form = ref({
  location: '',
  secretary_person: '',
  week_start: currentWeekStart(),
  visited: true,
  nothing_to_report: false,
  challenges: '',
  victories: '',
  notes: '',
})

const locationOptions = computed(() =>
  locations.value
    .filter((row: LocationRow) => !row.status || row.status === 'active')
    .map((row: LocationRow) => ({
      label: row.branch_name ? `${row.name} — ${row.branch_name}` : row.name,
      value: row.id,
    })),
)
const query = computed(() => ({
  ...(filterLocation.value !== 'all' ? { location: filterLocation.value } : {}),
  ...(filterWeek.value ? { week_start: filterWeek.value } : {}),
}))

async function loadLocations(): Promise<void> {
  try {
    const res = await api.get<{ data: LocationRow[] }>('/api/outreach-locations')
    locations.value = res.data ?? []
    if (!form.value.location && locations.value[0]) {
      form.value.location = locations.value[0].id
    }
  } catch {
    locations.value = []
  }
}
async function loadReports(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const res = await api.get<{ data: ReportRow[] }>('/api/outreach-weekly-reports', {
      query: query.value,
    })
    reports.value = res.data ?? []
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not load weekly reports'
  } finally {
    loading.value = false
  }
}
async function save(): Promise<void> {
  error.value = ''
  notice.value = ''
  if (!form.value.location) {
    error.value = 'Choose the school or outreach location.'
    return
  }
  if (
    form.value.visited &&
    !form.value.nothing_to_report &&
    !form.value.challenges.trim() &&
    !form.value.victories.trim() &&
    !form.value.notes.trim()
  ) {
    error.value = 'Add a challenge or victory, or tick “Visited — nothing to report”.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/outreach-weekly-reports', {
      location: form.value.location,
      secretary_person: form.value.secretary_person || null,
      week_start: form.value.week_start,
      visited: form.value.visited,
      nothing_to_report: form.value.nothing_to_report,
      challenges: form.value.challenges.trim() || null,
      victories: form.value.victories.trim() || null,
      notes: form.value.notes.trim() || null,
    })
    notice.value = 'Weekly outreach report saved.'
    form.value.challenges = ''
    form.value.victories = ''
    form.value.notes = ''
    form.value.nothing_to_report = false
    await loadReports()
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not save the report'
  } finally {
    saving.value = false
  }
}
async function removeReport(row: ReportRow): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `Delete the weekly report for ${row.location_name} (${row.week_start})?`,
    )
  ) {
    return
  }
  try {
    await api.remove(`/api/outreach-weekly-reports/${row.id}`)
    await loadReports()
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not delete the report'
  }
}
function formatDate(value: string): string {
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
}
onMounted(async () => {
  await loadLocations()
  await loadReports()
})
watch([filterLocation, filterWeek], () => {
  void loadReports()
})
</script>

<template>
  <div class="space-y-4">
    <UCard v-if="canCreate">
      <template #header>
        <div>
          <h2 class="text-sm font-semibold">Log weekly school visitation report</h2>
          <p class="text-xs text-gray-500">
            Secretaries record weekly challenges and victories from school visitation, or
            mark a school as visited with nothing to report.
          </p>
        </div>
      </template>
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField label="School / outreach location" required>
          <USelect v-model="form.location" :items="locationOptions" class="w-full" />
        </UFormField>
        <UFormField label="Week starting (Monday)" required>
          <UInput v-model="form.week_start" type="date" class="w-full" />
        </UFormField>
        <UFormField label="Secretary person (optional)" class="sm:col-span-2">
          <EntitySelect
            v-model="form.secretary_person"
            :items="personOptions"
            placeholder="Search the secretary…"
            class="w-full"
            aria-label="Secretary person"
            @update:search-term="onPersonSearch"
          />
        </UFormField>
        <label class="flex items-center gap-2 text-sm">
          <UCheckbox v-model="form.visited" aria-label="School visited" />
          School visited this week
        </label>
        <label class="flex items-center gap-2 text-sm">
          <UCheckbox
            v-model="form.nothing_to_report"
            :disabled="!form.visited"
            aria-label="Visited but nothing to report"
          />
          Visited — nothing to report
        </label>
        <UFormField label="Challenges" class="sm:col-span-2">
          <UTextarea
            v-model="form.challenges"
            :rows="3"
            class="w-full"
            :disabled="form.nothing_to_report || !form.visited"
            placeholder="What challenges came up during visitation?"
          />
        </UFormField>
        <UFormField label="Victories / testimonies" class="sm:col-span-2">
          <UTextarea
            v-model="form.victories"
            :rows="3"
            class="w-full"
            :disabled="form.nothing_to_report || !form.visited"
            placeholder="What victories or testimonies came from the visit?"
          />
        </UFormField>
        <UFormField label="Additional notes" class="sm:col-span-2">
          <UInput v-model="form.notes" class="w-full" placeholder="Optional note" />
        </UFormField>
      </div>
      <UAlert
        v-if="error"
        class="mt-3"
        color="error"
        variant="subtle"
        :description="error"
      />
      <UAlert
        v-if="notice"
        class="mt-3"
        color="success"
        variant="subtle"
        :title="notice"
      />
      <div class="mt-3 flex justify-end">
        <UButton
          icon="i-lucide-save"
          label="Save weekly report"
          :loading="saving"
          @click="save"
        />
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold">Weekly outreach reports</h2>
            <p class="text-xs text-gray-500">
              Challenges, victories and visited-no-report entries by school and week.
            </p>
          </div>
          <div class="flex flex-wrap items-end gap-2">
            <UFormField label="School">
              <USelect
                v-model="filterLocation"
                :items="[{ label: 'All schools', value: 'all' }, ...locationOptions]"
                class="w-56"
              />
            </UFormField>
            <UFormField label="Week">
              <UInput v-model="filterWeek" type="date" class="w-40" />
            </UFormField>
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              label="Public secretary form"
              to="/avs-weekly-report"
              target="_blank"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-refresh-cw"
              label="Refresh"
              :loading="loading"
              @click="loadReports"
            />
          </div>
        </div>
      </template>
      <UAlert
        v-if="error && !canCreate"
        class="mb-3"
        color="error"
        variant="subtle"
        :description="error"
      />
      <p v-if="loading" role="status" aria-live="polite" class="text-sm text-gray-500">
        Loading weekly reports…
      </p>
      <EmptyState
        v-else-if="reports.length === 0"
        title="No weekly outreach reports yet"
        description="Secretaries can log a weekly report for each school above."
      />
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Week</th>
              <th class="px-2 py-2 font-medium">School</th>
              <th class="px-2 py-2 font-medium">Branch</th>
              <th class="px-2 py-2 font-medium">Secretary</th>
              <th class="px-2 py-2 font-medium">Visited</th>
              <th class="px-2 py-2 font-medium">Challenges</th>
              <th class="px-2 py-2 font-medium">Victories</th>
              <th class="px-2 py-2 font-medium">Notes</th>
              <th v-if="canDelete" class="px-2 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in reports" :key="row.id">
              <td class="px-2 py-2 whitespace-nowrap text-xs">
                {{ formatDate(row.week_start) }}
              </td>
              <td class="px-2 py-2 font-medium">{{ row.location_name }}</td>
              <td class="px-2 py-2 text-xs">{{ row.branch_name || 'Area-wide' }}</td>
              <td class="px-2 py-2 text-xs">{{ row.secretary_name || '—' }}</td>
              <td class="px-2 py-2">
                <UBadge
                  :color="
                    row.nothing_to_report ? 'info' : row.visited ? 'success' : 'neutral'
                  "
                  variant="subtle"
                  size="xs"
                >
                  {{
                    row.nothing_to_report
                      ? 'Visited — nothing to report'
                      : row.visited
                        ? 'Visited'
                        : 'Not visited'
                  }}
                </UBadge>
              </td>
              <td class="px-2 py-2 text-xs">{{ row.challenges || '—' }}</td>
              <td class="px-2 py-2 text-xs">{{ row.victories || '—' }}</td>
              <td class="px-2 py-2 text-xs">{{ row.notes || '—' }}</td>
              <td v-if="canDelete" class="px-2 py-2">
                <UButton
                  size="xs"
                  color="error"
                  variant="ghost"
                  icon="i-lucide-trash-2"
                  :aria-label="`Delete report for ${row.location_name}`"
                  @click="removeReport(row)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
