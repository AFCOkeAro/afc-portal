<script setup lang="ts">
/** Grouped Youth hub navigation: Dashboard, Secretariat, Academics, Initiatives. */
import type { CollectionName, PermissionAction } from '@afc/shared'

const props = defineProps<{ active?: string }>()
const route = useRoute()
const permissions = usePermissions()

interface HubItem {
  label: string
  to: string
  requires: readonly [CollectionName, PermissionAction]
}
interface HubGroup {
  key: string
  label: string
  icon: string
  to: string
  requires: readonly [CollectionName, PermissionAction]
  items: HubItem[]
}

const YOUTH: readonly [CollectionName, PermissionAction] = ['youth_profiles', 'read']
const GROUPS: HubGroup[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    icon: 'i-lucide-layout-dashboard',
    to: '/youth/dashboard',
    requires: YOUTH,
    items: [],
  },
  {
    key: 'secretariat',
    label: 'Secretariat',
    icon: 'i-lucide-clipboard-list',
    to: '/youth',
    requires: YOUTH,
    items: [
      { label: 'Youth Profiles', to: '/youth', requires: YOUTH },
      { label: 'Youth Officers', to: '/youth/trackers/officers', requires: YOUTH },
      { label: 'Youth Purse', to: '/youth/purse', requires: YOUTH },
      { label: 'Monthly reports', to: '/youth/monthly-reports', requires: YOUTH },
      { label: 'Special programs', to: '/youth/special-programs', requires: YOUTH },
      { label: 'Documents', to: '/youth/documents', requires: ['branches', 'read'] },
    ],
  },
  {
    key: 'academics',
    label: 'Academics',
    icon: 'i-lucide-graduation-cap',
    to: '/youth/trackers/secondary',
    requires: YOUTH,
    items: [
      { label: 'Candidate pipeline', to: '/youth/trackers/secondary', requires: YOUTH },
      { label: 'Higher education', to: '/youth/trackers/undergraduate', requires: YOUTH },
      { label: 'Campus Fellowship', to: '/youth/campus-fellowship', requires: YOUTH },
      { label: 'Reports', to: '/youth/trackers/reports', requires: YOUTH },
    ],
  },
  {
    key: 'initiatives',
    label: 'Initiatives',
    icon: 'i-lucide-sparkles',
    to: '/youth/mindshift',
    requires: YOUTH,
    items: [
      { label: 'Digital Skills', to: '/youth/digital-skills', requires: YOUTH },
      { label: 'MINDShift', to: '/youth/mindshift', requires: YOUTH },
      { label: 'Book Club', to: '/youth/book-club', requires: YOUTH },
      { label: 'Campus Forum', to: '/youth/campus-forum', requires: YOUTH },
      { label: 'Careers & entrepreneurship', to: '/youth/careers', requires: YOUTH },
    ],
  },
]

function groupForPath(path: string): string {
  if (path === '/youth/dashboard') return 'dashboard'
  if (path.startsWith('/youth/trackers/officers')) return 'secretariat'
  if (
    path === '/youth' ||
    path.startsWith('/youth/monthly-reports') ||
    path.startsWith('/youth/special-programs') ||
    path.startsWith('/youth/purse') ||
    path.startsWith('/youth/documents')
  ) {
    return 'secretariat'
  }
  if (
    path.startsWith('/youth/trackers') ||
    path.startsWith('/campus') ||
    path.startsWith('/youth/campus-fellowship')
  )
    return 'academics'
  if (
    path.startsWith('/youth/digital-skills') ||
    path.startsWith('/youth/mindshift') ||
    path.startsWith('/youth/book-club') ||
    path.startsWith('/youth/campus-forum') ||
    path.startsWith('/youth/careers')
  ) {
    return 'initiatives'
  }
  if (props.active === 'dashboard' || props.active === '/youth/dashboard')
    return 'dashboard'
  return 'secretariat'
}

const visibleGroups = computed(() =>
  GROUPS.map((group) => ({
    ...group,
    visibleItems: group.items.filter((item) => permissions.can(...item.requires)),
  })).filter(
    (group) =>
      permissions.can(...group.requires) &&
      (group.items.length === 0 || group.visibleItems.length > 0),
  ),
)
const currentPath = computed(() => route.path || props.active || '')
const activeGroup = computed(() => groupForPath(currentPath.value))
const activeItems = computed(
  () =>
    visibleGroups.value.find(
      (g: { key: string; visibleItems: HubItem[] }) => g.key === activeGroup.value,
    )?.visibleItems ?? [],
)
const CANDIDATE_PATHS = [
  '/youth/trackers/secondary',
  '/youth/trackers/exams',
  '/youth/trackers/school-leavers',
  '/youth/trackers/coaching',
  '/youth/trackers/pocs',
  '/youth/trackers/admissions',
  '/youth/trackers/checklists',
]
const HIGHER_ED_PATHS = [
  '/youth/trackers/undergraduate',
  '/youth/trackers/corps-member',
  '/youth/trackers/graduates',
]
function isItemActive(item: HubItem): boolean {
  const path = currentPath.value
  if (item.to === '/youth') return path === '/youth'
  if (item.to === '/youth/trackers/secondary') {
    return CANDIDATE_PATHS.some((base) => path === base || path.startsWith(`${base}/`))
  }
  if (item.to === '/youth/trackers/undergraduate') {
    return HIGHER_ED_PATHS.some((base) => path === base || path.startsWith(`${base}/`))
  }
  return path === item.to || path.startsWith(`${item.to}/`)
}
</script>

<template>
  <nav aria-label="Youth pages" class="mb-4 space-y-2">
    <div
      class="flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="(group, index) in visibleGroups"
        :key="group.key"
        :to="group.to"
        size="sm"
        :variant="activeGroup === group.key ? 'soft' : 'ghost'"
        :color="activeGroup === group.key ? 'primary' : 'neutral'"
        :icon="group.icon"
        :label="`${index}. ${group.label}`"
      />
    </div>
    <div
      v-if="activeItems.length > 0"
      class="flex flex-wrap items-center gap-1 rounded-xl border border-gray-200 bg-gray-50/70 p-1.5 dark:border-gray-800 dark:bg-gray-900/50"
      aria-label="Youth group pages"
    >
      <UButton
        v-for="item in activeItems"
        :key="item.to"
        :to="item.to"
        size="xs"
        :variant="isItemActive(item) ? 'soft' : 'ghost'"
        :color="isItemActive(item) ? 'primary' : 'neutral'"
        :label="item.label"
      />
    </div>
  </nav>
</template>
