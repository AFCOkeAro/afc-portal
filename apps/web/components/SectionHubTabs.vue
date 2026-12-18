<script setup lang="ts">
/**
 * Section hub tabs: the PEOPLE pattern, generalised.
 *
 * Every sidebar group (Church Office, Family, Finance, Outreach, Welfare,
 * Worship, People, Youth, Programs, Communications, Admin, Dashboard) gets
 * the same tab bar: Dashboard first, then one tab per permitted
 * NAVIGATION item in that group. The active tab is set by the page via the
 * item route (or 'dashboard'); navigation is plain route links and
 * capability-gating stays in `usePermissions`, never in this component.
 */
import {
  NAVIGATION,
  navigationItemAllowed,
  type NavigationGroup,
} from '~/utils/navigation'

const props = defineProps<{
  group: NavigationGroup
  /** Route `to` of the active tab, or 'dashboard' on the hub dashboard. */
  active: string
}>()

const permissions = usePermissions()

/** Hub dashboard route per group (mirrors the PEOPLE /people/dashboard pattern). */
const SECTION_DASHBOARD_TO: Record<NavigationGroup, string> = {
  dashboard: '/dashboard',
  office: '/office/dashboard',
  family: '/family/dashboard',
  finance: '/finance/dashboard',
  outreach: '/outreach/dashboard',
  welfare: '/welfare/dashboard',
  worship: '/worship/dashboard',
  people: '/people/dashboard',
  youth: '/youth/dashboard',
  events: '/events',
  communications: '/communications/dashboard',
  admin: '/admin/dashboard',
}

const tabs = computed(() => {
  const seen = new Set<string>()
  // Two entries can share one route (Outreach AVS + Outreach List both
  // resolve to /avs): one tab per route, first label wins, so keys stay
  // unique and capability-gating stays per item.
  const items = NAVIGATION.filter(
    (item) => item.group === props.group && item.inSidebar !== false,
  )
    // The group canonical IS the Dashboard tab — an item pointing there
    // (Programmes -> /events) would render the same link twice.
    .filter((item) => item.to !== SECTION_DASHBOARD_TO[props.group])
    .filter((item) => {
      if (seen.has(item.to)) return false
      seen.add(item.to)
      return navigationItemAllowed(item, permissions.can)
    })
    .map((item) => ({ label: item.label, to: item.to, key: item.to }))
  return [
    {
      label: 'Dashboard',
      to: SECTION_DASHBOARD_TO[props.group],
      key: 'dashboard',
    },
    ...items,
  ]
})

function isActive(tab: { to: string; key: string }): boolean {
  if (props.active === 'dashboard') return tab.key === 'dashboard'
  return tab.to === props.active
}
</script>

<template>
  <nav
    :aria-label="`${group} hub`"
    class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
  >
    <UButton
      v-for="tab in tabs"
      :key="tab.key"
      :to="tab.to"
      size="sm"
      :variant="isActive(tab) ? 'soft' : 'ghost'"
      :color="isActive(tab) ? 'primary' : 'neutral'"
      :label="tab.label"
    />
  </nav>
</template>
