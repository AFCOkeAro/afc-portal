<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface Overview {
  secondary: { total: number; assigned: number }
  exams: {
    waec: { total: number; fiveCredits: number }
    utme: { total: number; avgTotal: number }
    resultsTotal: number
  }
  admissions: { total: number; admitted: number }
  undergraduate: { total: number; checkedIn: number }
  graduates: { total: number; afcmfLinked: number }
  checklists: { candidates: number; avgPercent: number }
  pocs: { total: number }
  officers?: { total: number }
  links: { afcf: string; jambites: string }
}

const { data, pending, error } = await useAsyncData('youth-trackers-overview', () =>
  api.get<{ data: Overview }>('/api/youth/trackers/overview'),
)
const o = computed(() => data.value?.data ?? null)

const cards = computed(() => {
  const v = o.value
  if (!v) return []
  return [
    {
      to: '/youth/trackers/secondary',
      title: 'Secondary Tracker',
      value: v.secondary.assigned,
      hint: `of ${v.secondary.total} youth assigned a class/department`,
      icon: 'i-lucide-school',
    },
    {
      to: '/youth/trackers/exams',
      title: 'Exams (WAEC/UTME)',
      value: v.exams.resultsTotal,
      hint: `${v.exams.waec.total} WAEC · ${v.exams.waec.fiveCredits} with 5 credits (Eng+Maths) · ${v.exams.utme.total} UTME`,
      icon: 'i-lucide-award',
    },
    {
      to: '/youth/trackers/admissions',
      title: 'Admissions',
      value: v.admissions.total,
      hint: `${v.admissions.admitted} admitted · ${v.admissions.total - v.admissions.admitted} other`,
      icon: 'i-lucide-check-circle',
    },
    {
      to: '/youth/trackers/undergraduate',
      title: 'Undergraduates',
      value: v.undergraduate.total,
      hint: `${v.undergraduate.checkedIn} with a YDD check-in on record`,
      icon: 'i-lucide-graduation-cap',
    },
    {
      to: '/youth/trackers/graduates',
      title: 'Graduates & NYSC',
      value: v.graduates.total,
      hint: `${v.graduates.afcmfLinked} AFCMF handshake`,
      icon: 'i-lucide-badge-check',
    },
    {
      to: '/youth/trackers/checklists',
      title: 'Candidate Checklist',
      value: `${v.checklists.avgPercent}%`,
      hint: `Average completion across ${v.checklists.candidates} candidates`,
      icon: 'i-lucide-list-checks',
    },
    {
      to: '/youth/trackers/pocs',
      title: 'POCs Portal',
      value: v.pocs.total,
      hint: 'Liaison POCs for checklist follow-up, admission and registration',
      icon: 'i-lucide-contact',
    },
    {
      to: '/youth/trackers/officers',
      title: 'Youth officers',
      value: v.officers?.total ?? 0,
      hint: 'Area, Zone and Branch youth officers',
      icon: 'i-lucide-user-cog',
    },
    {
      to: '/youth/trackers/reports',
      title: 'Reports',
      value: '→',
      hint: 'Summary reporting and CSV exports',
      icon: 'i-lucide-chart-column',
    },
  ]
})
</script>

<template>
  <div>
    <PageHeader
      title="Youth education trackers"
      description="Secondary, WAEC/UTME, admissions, undergraduate and graduate/NYSC tracking — with the candidate checklist, POCs directory and reporting."
    />
    <SectionHubTabs group="youth" active="/youth/trackers" />
    <YouthTrackerTabs active="/youth/trackers" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load tracker overview"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <template v-else-if="o">
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <NuxtLink
          v-for="card in cards"
          :key="card.to"
          :to="card.to"
          class="rounded-xl border border-gray-200 bg-white p-4 shadow-xs transition hover:border-primary-300 hover:shadow-sm dark:border-gray-800 dark:bg-gray-900"
        >
          <div
            class="flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-gray-300"
          >
            <UIcon :name="card.icon" class="size-4 text-primary-600" />
            {{ card.title }}
          </div>
          <p class="mt-3 text-3xl font-bold tabular-nums text-gray-900 dark:text-white">
            {{ card.value }}
          </p>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">{{ card.hint }}</p>
        </NuxtLink>
      </div>

      <UCard class="mt-4">
        <template #header>
          <h2 class="text-sm font-semibold">Official portals & guides</h2>
        </template>
        <div class="flex flex-wrap gap-2">
          <UButton
            :to="o.links.afcf"
            target="_blank"
            external
            icon="i-lucide-external-link"
            label="AFCF portal"
          />
          <UButton
            :to="o.links.jambites"
            target="_blank"
            external
            color="neutral"
            variant="outline"
            icon="i-lucide-external-link"
            label="AFCF Jambites handshake"
          />
          <UButton
            to="https://youth.afmweca.org"
            target="_blank"
            external
            color="neutral"
            variant="outline"
            icon="i-lucide-external-link"
            label="YDD Youth website"
          />
          <UButton
            to="https://drive.google.com/drive/folders/1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk"
            target="_blank"
            external
            color="neutral"
            variant="outline"
            icon="i-lucide-folder-open"
            label="WAEC/UTME checklist, guides & reports"
          />
        </div>
      </UCard>
    </template>
  </div>
</template>
