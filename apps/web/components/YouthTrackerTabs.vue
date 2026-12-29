<script setup lang="ts">
/** Sub-navigation inside the Academics group (candidate pipeline / higher education). */
import { computed } from 'vue'

const props = defineProps<{ active: string }>()

const candidateTabs = [
  { label: 'Secondary (JSS/SSS)', to: '/youth/trackers/secondary' },
  { label: 'Exams (WAEC/UTME)', to: '/youth/trackers/exams' },
  { label: 'School Leavers', to: '/youth/trackers/school-leavers' },
  { label: 'Admissions', to: '/youth/trackers/admissions' },
  { label: 'Checklists', to: '/youth/trackers/checklists' },
  { label: 'POCs', to: '/youth/trackers/pocs' },
  { label: 'Coaching', to: '/youth/trackers/coaching' },
]
const higherTabs = [
  { label: 'Undergraduate', to: '/youth/trackers/undergraduate' },
  { label: 'Corps Member', to: '/youth/trackers/corps-member' },
  { label: 'Graduate', to: '/youth/trackers/graduates' },
]

const activeGroup = computed(() => {
  if (candidateTabs.some((tab) => tab.to === props.active)) return 'candidates'
  if (higherTabs.some((tab) => tab.to === props.active)) return 'higher'
  return ''
})
const subTabs = computed(() => {
  if (activeGroup.value === 'candidates') return candidateTabs
  if (activeGroup.value === 'higher') return higherTabs
  return []
})
const subHeading = computed(() =>
  activeGroup.value === 'candidates' ? 'Candidate pipeline' : 'Higher education',
)
</script>

<template>
  <nav v-if="subTabs.length > 0" aria-label="Academics sub pages" class="mb-4">
    <div
      class="flex flex-wrap items-center gap-1 rounded-xl border border-gray-200 bg-gray-50/70 p-1.5 dark:border-gray-800 dark:bg-gray-900/50"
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
