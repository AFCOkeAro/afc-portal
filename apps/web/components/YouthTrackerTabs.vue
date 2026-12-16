<script setup lang="ts">
/** Grouped sub-navigation across the Youth education trackers (0179, Dec 2026). */
import { computed } from 'vue'

const props = defineProps<{ active: string }>()

const candidateTabs = [
  { label: 'Secondary (JSS/SSS)', to: '/youth/trackers/secondary' },
  { label: 'Exams (WAEC/UTME)', to: '/youth/trackers/exams' },
  { label: 'School Leavers', to: '/youth/trackers/school-leavers' },
  { label: 'Admissions', to: '/youth/trackers/admissions' },
  { label: 'Checklist', to: '/youth/trackers/checklists' },
  { label: 'POCs', to: '/youth/trackers/pocs' },
]
const higherTabs = [
  { label: 'Undergraduates', to: '/youth/trackers/undergraduate' },
  { label: 'Graduates', to: '/youth/trackers/graduates' },
]
const primary = [
  { key: 'overview', label: 'Overview', to: '/youth/trackers' },
  { key: 'candidates', label: 'Candidate pipeline', to: '/youth/trackers/secondary' },
  { key: 'higher', label: 'Higher education', to: '/youth/trackers/undergraduate' },
  { key: 'officers', label: 'Youth officers', to: '/youth/trackers/officers' },
  { key: 'reports', label: 'Reports', to: '/youth/trackers/reports' },
]

const activeGroup = computed(() => {
  if (candidateTabs.some((tab) => tab.to === props.active)) return 'candidates'
  if (higherTabs.some((tab) => tab.to === props.active)) return 'higher'
  if (props.active === '/youth/trackers/officers') return 'officers'
  if (props.active === '/youth/trackers/reports') return 'reports'
  return 'overview'
})
const subTabs = computed(() => {
  if (activeGroup.value === 'candidates') return candidateTabs
  if (activeGroup.value === 'higher') return higherTabs
  return []
})
const subHeading = computed(() =>
  activeGroup.value === 'candidates' ? 'Candidate follow-up' : 'Higher education',
)
</script>

<template>
  <nav aria-label="Youth tracker pages" class="mb-4 space-y-2">
    <div
      class="flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="tab in primary"
        :key="tab.key"
        :to="tab.to"
        size="sm"
        :variant="activeGroup === tab.key ? 'soft' : 'ghost'"
        :color="activeGroup === tab.key ? 'primary' : 'neutral'"
        :label="tab.label"
      />
    </div>

    <div
      v-if="subTabs.length > 0"
      class="flex flex-wrap items-center gap-1 rounded-xl border border-gray-200 bg-gray-50/70 p-1.5 dark:border-gray-800 dark:bg-gray-900/50"
      aria-label="Youth tracker sub pages"
    >
      <span
        class="px-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"
      >
        {{ subHeading }}
      </span>
      <UButton
        v-for="(tab, index) in subTabs"
        :key="tab.to"
        :to="tab.to"
        size="xs"
        :variant="active === tab.to ? 'soft' : 'ghost'"
        :color="active === tab.to ? 'primary' : 'neutral'"
        :label="`${index + 1}. ${tab.label}`"
      />
    </div>
  </nav>
</template>
