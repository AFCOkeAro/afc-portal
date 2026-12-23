<script setup lang="ts">
/**
 * Organiser workspace landing: the events this account is assigned to via
 * event_collaborators, with the areas granted on each. Member accounts and
 * staff accounts both reach this page; the server resolves the assignments.
 */
definePageMeta({ layout: 'organiser' })

const api = useApi()

interface OrganiserEvent {
  id: string
  title: string
  summary: string | null
  start_at: string
  end_at: string | null
  location: string | null
  status: string | null
  branch_name: string | null
  areas: string[]
  read_only_areas?: string[]
  access_via?: string
  officer_scope?: string | null
}

const { data, pending, error } = await useAsyncData('organiser-me', () =>
  api.get<{ data: { is_organiser: boolean; events: OrganiserEvent[] } }>(
    '/api/organiser/me',
  ),
)
const events = computed<OrganiserEvent[]>(() => data.value?.data?.events ?? [])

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

function formatDates(row: OrganiserEvent): string {
  const start = new Date(row.start_at)
  if (Number.isNaN(start.getTime())) return row.start_at
  const day = (d: Date): string =>
    d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  if (!row.end_at) return day(start)
  const end = new Date(row.end_at)
  if (Number.isNaN(end.getTime())) return day(start)
  return `${day(start)} – ${day(end)}`
}
</script>

<template>
  <div>
    <div class="mb-4">
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">My events</h1>
      <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Programmes you are listed as an organiser for. You can open each one and work in
        the areas assigned to you.
      </p>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load your organiser events"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-12">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <UCard v-else-if="events.length === 0">
      <div class="py-4 text-center">
        <p class="text-sm font-medium text-gray-700 dark:text-gray-200">
          No programme assignments yet
        </p>
        <p class="mx-auto mt-1 max-w-xl text-sm text-gray-500">
          This account is not listed as an organiser on any programme. Ask the person who
          manages the programme to add you under its <strong>Organisers</strong> tab
          (using the name on your member record), then sign in again.
        </p>
        <UButton
          class="mt-4"
          color="neutral"
          variant="outline"
          label="Go to my member dashboard"
          to="/member"
        />
      </div>
    </UCard>
    <div v-else class="grid gap-4 md:grid-cols-2">
      <NuxtLink
        v-for="row in events"
        :key="row.id"
        :to="`/organiser/events/${row.id}`"
        class="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-xs transition hover:border-primary-300 hover:shadow-sm dark:border-gray-800 dark:bg-gray-900"
      >
        <div class="flex items-start justify-between gap-2">
          <h2 class="min-w-0 text-base font-semibold text-gray-900 dark:text-white">
            {{ row.title }}
          </h2>
          <UBadge color="neutral" variant="subtle">{{ row.status ?? 'draft' }}</UBadge>
        </div>
        <p v-if="row.summary" class="mt-1 line-clamp-2 text-sm text-gray-500">
          {{ row.summary }}
        </p>
        <p class="mt-2 text-xs text-gray-500">
          <UIcon name="i-lucide-calendar" class="mr-1 inline size-3" />{{
            formatDates(row)
          }}
          <span v-if="row.location"> · {{ row.location }}</span>
          <span v-if="row.branch_name"> · {{ row.branch_name }}</span>
        </p>
        <p
          v-if="row.access_via === 'youth_officer'"
          class="mt-2 text-xs text-blue-700 dark:text-blue-300"
        >
          <UIcon name="i-lucide-shield" class="mr-1 inline size-3" />
          {{ row.officer_scope || 'Youth officer' }} — read-only event records for your
          branch/zone/area
        </p>
        <div class="mt-3 flex flex-wrap gap-1">
          <UBadge
            v-for="area in row.areas"
            :key="area"
            :color="(row.read_only_areas ?? []).includes(area) ? 'neutral' : 'primary'"
            variant="subtle"
          >
            {{ AREA_LABELS[area] ?? area }}
            <span v-if="(row.read_only_areas ?? []).includes(area)"> · read only </span>
          </UBadge>
        </div>
        <span
          class="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary-600"
        >
          Open event workspace
          <UIcon name="i-lucide-arrow-right" class="size-4" />
        </span>
      </NuxtLink>
    </div>
  </div>
</template>
