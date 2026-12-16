<script setup lang="ts">
/** Sub-navigation across the Youth education trackers (0179). */
const props = defineProps<{ active: string }>()

const tabs = [
  { label: 'Overview', to: '/youth/trackers' },
  { label: 'Secondary', to: '/youth/trackers/secondary' },
  { label: 'Exams (WAEC/UTME)', to: '/youth/trackers/exams' },
  { label: 'School Leavers', to: '/youth/trackers/school-leavers' },
  { label: 'Admissions', to: '/youth/trackers/admissions' },
  { label: 'Undergraduates', to: '/youth/trackers/undergraduate' },
  { label: 'Graduates', to: '/youth/trackers/graduates' },
  { label: 'Checklist', to: '/youth/trackers/checklists' },
  { label: 'POCs', to: '/youth/trackers/pocs' },
  { label: 'Reports', to: '/youth/trackers/reports' },
]

function isActive(to: string): boolean {
  return props.active === to
}
</script>

<template>
  <nav
    aria-label="Youth tracker pages"
    class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
  >
    <UButton
      v-for="tab in tabs"
      :key="tab.to"
      :to="tab.to"
      size="sm"
      :variant="isActive(tab.to) ? 'soft' : 'ghost'"
      :color="isActive(tab.to) ? 'primary' : 'neutral'"
      :label="tab.label"
    />
  </nav>
</template>
