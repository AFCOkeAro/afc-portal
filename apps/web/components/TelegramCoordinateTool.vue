<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { getPhoneLocation } from '~/utils/geolocation'

type CoordinateKind = 'branch' | 'bsc' | 'school' | 'household'
interface CoordinateItem {
  kind: CoordinateKind
  id: string
  name: string
  code: string | null
  category: string | null
  detail: string
  branch: string | null
  branch_name: string | null
}
interface CoordinatePayload {
  items: CoordinateItem[]
  households_allowed: boolean
  counts: Record<CoordinateKind, number>
}

const props = defineProps<{ headers: Record<string, string> }>()
const loading = ref(false)
const error = ref('')
const message = ref('')
const items = ref<CoordinateItem[]>([])
const householdsAllowed = ref(true)
const activeKind = ref<'all' | CoordinateKind>('all')
const search = ref('')
const savingId = ref('')

const kindOptions: Array<{ value: 'all' | CoordinateKind; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'branch', label: 'Churches' },
  { value: 'bsc', label: 'BSC' },
  { value: 'school', label: 'Schools' },
  { value: 'household', label: 'Households' },
]
const kindLabels: Record<CoordinateKind, string> = {
  branch: 'Church',
  bsc: 'Bible Study Centre',
  school: 'School',
  household: 'Household',
}
const counts = computed<Record<'all' | CoordinateKind, number>>(() => ({
  all: items.value.length,
  branch: items.value.filter((item) => item.kind === 'branch').length,
  bsc: items.value.filter((item) => item.kind === 'bsc').length,
  school: items.value.filter((item) => item.kind === 'school').length,
  household: items.value.filter((item) => item.kind === 'household').length,
}))
const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()
  return items.value.filter((item) => {
    if (activeKind.value !== 'all' && item.kind !== activeKind.value) return false
    if (!term) return true
    return [item.name, item.detail, item.branch_name, kindLabels[item.kind]]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(term))
  })
})
const inputClass =
  'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

async function loadCoordinates(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string> },
    ) => Promise<{ data: CoordinatePayload }>
    const res = await fetcher('/api/telegram/mini/coordinates', {
      headers: props.headers,
    })
    items.value = res.data?.items ?? []
    householdsAllowed.value = res.data?.households_allowed !== false
  } catch (cause) {
    const err = cause as { data?: { message?: string }; message?: string }
    error.value =
      err.data?.message ?? err.message ?? 'Could not load missing coordinates.'
  } finally {
    loading.value = false
  }
}

async function saveCoordinate(item: CoordinateItem): Promise<void> {
  savingId.value = `${item.kind}:${item.id}`
  error.value = ''
  message.value = ''
  try {
    const location = await getPhoneLocation()
    const fetcher = $fetch as unknown as (
      url: string,
      options: {
        method: 'POST'
        headers: Record<string, string>
        body: Record<string, unknown>
      },
    ) => Promise<unknown>
    await fetcher('/api/telegram/mini/coordinates', {
      method: 'POST',
      headers: props.headers,
      body: {
        kind: item.kind,
        id: item.id,
        latitude: location.latitude,
        longitude: location.longitude,
      },
    })
    items.value = items.value.filter(
      (entry) => !(entry.kind === item.kind && entry.id === item.id),
    )
    message.value = `${item.name} coordinates saved from your phone location.`
  } catch (cause) {
    const err = cause as { data?: { message?: string }; message?: string }
    error.value =
      err.data?.message ?? err.message ?? 'Could not save this phone location.'
  } finally {
    savingId.value = ''
  }
}

onMounted(() => {
  void loadCoordinates()
})
</script>

<template>
  <div class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 class="text-sm font-semibold">Set missing coordinates</h2>
        <p class="text-xs text-gray-500">
          Stand at the church, Bible Study Centre, school or household with phone location
          turned on, choose it and tap “Use my location”.
        </p>
      </div>
      <button
        type="button"
        class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
        :disabled="loading"
        @click="loadCoordinates"
      >
        {{ loading ? 'Loading…' : 'Refresh' }}
      </button>
    </div>
    <p
      v-if="message"
      class="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
    >
      {{ message }}
    </p>
    <p
      v-if="error"
      class="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-200"
    >
      {{ error }}
    </p>
    <p v-if="loading" role="status" aria-live="polite" class="text-sm text-gray-500">
      Loading missing coordinates…
    </p>
    <template v-else>
      <div class="flex flex-wrap gap-1">
        <button
          v-for="option in kindOptions"
          :key="option.value"
          type="button"
          class="min-h-10 rounded-lg px-3 text-xs font-medium"
          :class="
            activeKind === option.value
              ? 'bg-primary-600 text-white'
              : 'border border-gray-200 text-gray-600 dark:border-gray-800 dark:text-gray-300'
          "
          @click="activeKind = option.value"
        >
          {{ option.label }} ({{ counts[option.value] }})
        </button>
      </div>
      <input
        v-model="search"
        :class="inputClass"
        placeholder="Search name, branch or address…"
        aria-label="Search missing coordinates"
      />
      <p
        v-if="!householdsAllowed"
        class="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500 dark:bg-gray-950"
      >
        Household locations are available to visitation and pastoral roles only.
      </p>
      <p v-if="filtered.length === 0" class="text-sm text-gray-500">
        No missing coordinates in this category.
      </p>
      <ul v-else class="space-y-2">
        <li
          v-for="item in filtered"
          :key="`${item.kind}:${item.id}`"
          class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-sm font-semibold">{{ item.name }}</p>
              <p class="text-xs text-gray-500">
                {{ kindLabels[item.kind]
                }}<span v-if="item.category">
                  · {{ item.category.replace(/_/g, ' ') }}</span
                >
                <span v-if="item.branch_name"> · {{ item.branch_name }}</span>
              </p>
              <p v-if="item.detail" class="mt-1 text-xs text-gray-500">
                {{ item.detail }}
              </p>
            </div>
            <button
              type="button"
              class="min-h-11 rounded-lg bg-primary-600 px-3 text-xs font-semibold text-white disabled:opacity-60"
              :disabled="savingId === `${item.kind}:${item.id}`"
              @click="saveCoordinate(item)"
            >
              {{
                savingId === `${item.kind}:${item.id}`
                  ? 'Getting location…'
                  : 'Use my location'
              }}
            </button>
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>
