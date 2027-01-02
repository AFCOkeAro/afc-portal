<script setup lang="ts">
/**
 * The staff shell.
 *
 * Navigation is filtered by `usePermissions`, so what appears here is what the
 * session's capabilities allow. A volunteer sees four links and no Welfare; an
 * area admin sees all six. Nothing in this file names a role.
 */
import {
  navigationItemAllowed,
  visibleNavigationSections,
  type NavigationItem,
} from '~/utils/navigation'
import { positionalRouteAllowed } from '~/utils/positional-modules'

const { user, logout } = useAuth()

/**
 * Update banner flag (AFC-821). Set by the version-check plugin when
 * staging serves a newer build than this page was bundled from.
 */
const updateAvailable = useState<boolean>('afc:update-available', () => false)
/**
 * Board request Dec 2026: the manual banner was ignored, so staff kept
 * working on a stale bundle and hit errors that "needed a hard refresh".
 * A 60s countdown now reloads automatically; Stay cancels it for this page.
 */
let countdownTimer: ReturnType<typeof setInterval> | null = null
const countdown = ref<number | null>(null)
const reloadPaused = ref(false)
const updateDismissed = ref(false)

function hasUnsavedEdits(): boolean {
  if (!import.meta.client) return false
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('form')) return true
  const forms = Array.from(document.querySelectorAll('form'))
  return forms.some((form) =>
    Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        'input, textarea, select',
      ),
    ).some((field) => {
      if (field.disabled || field.type === 'hidden') return false
      if (
        field instanceof HTMLInputElement &&
        (field.type === 'checkbox' || field.type === 'radio')
      ) {
        return field.checked
      }
      return field.value.trim() !== ''
    }),
  )
}

function startCountdown(): void {
  if (countdown.value !== null || updateDismissed.value) return
  countdown.value = 60
  reloadPaused.value = hasUnsavedEdits()
  countdownTimer = setInterval(() => {
    if (countdown.value === null) return
    if (hasUnsavedEdits()) {
      reloadPaused.value = true
      return
    }
    reloadPaused.value = false
    countdown.value -= 1
    if (countdown.value <= 0) {
      if (countdownTimer) clearInterval(countdownTimer)
      window.location.reload()
    }
  }, 1000)
}
function stayOnPage(): void {
  if (countdownTimer) clearInterval(countdownTimer)
  countdown.value = null
  reloadPaused.value = false
  updateDismissed.value = true
}
watch(updateAvailable, (available: boolean) => {
  if (available) {
    updateDismissed.value = false
    startCountdown()
  }
})

function refreshPage(): void {
  window.location.reload()
}
const permissions = usePermissions()
const route = useRoute()
const inIframe = ref(false)
onMounted(() => {
  try {
    inIframe.value = window.self !== window.top
  } catch {
    inIframe.value = true
  }
})
const embeddedTelegram = computed(
  () => route.query.embed === 'telegram' || inIframe.value,
)

/**
 * Sidebar sections (AFC-549). Groups render in NAVIGATION_GROUPS order and
 * groups with no permitted module entry are dropped, so lookup grants such as
 * branches:read do not conjure Worship/Office/Programs sections. An account
 * with event-organiser assignments but no events module still gets a Programs
 * link straight to its organiser workspace.
 */
const sections = computed(() => {
  const organiserOnly = permissions.organiser.value && !permissions.can('events', 'read')
  const base = visibleNavigationSections(permissions.can).map((group) => {
    if (group.key === 'events' && organiserOnly) {
      const organiserItem = {
        label: 'My programmes',
        to: '/organiser',
        icon: 'i-lucide-calendar-days',
        requires: ['events', 'read'],
        group: 'events',
        inSidebar: true,
      } as NavigationItem
      return {
        ...group,
        to: '/organiser',
        items: [
          organiserItem,
          ...group.items.filter((item) => item.groupTrigger !== false),
        ],
      }
    }
    return group
  })
  if (organiserOnly && !base.some((group) => group.key === 'events')) {
    const group = NAVIGATION_GROUPS.find((entry) => entry.key === 'events')
    if (group) {
      base.push({
        ...group,
        to: '/organiser',
        items: [
          {
            label: 'My programmes',
            to: '/organiser',
            icon: 'i-lucide-calendar-days',
            requires: ['events', 'read'],
            group: 'events',
            inSidebar: true,
          } as NavigationItem,
        ],
      })
    }
  }
  const visible = base.filter(
    (section) =>
      section.key === 'dashboard' ||
      section.items.some(
        (item) =>
          item.groupTrigger !== false &&
          (section.key === 'events' && organiserOnly && item.to === '/organiser'
            ? true
            : navigationItemAllowed(item, permissions.can)),
      ) ||
      (section.key === 'events' && organiserOnly),
  )
  if (!permissions.positionalOnly.value) return visible
  const capabilities = {
    positionalOnly: true,
    youthModules: permissions.youthModules.value,
    departmentModules: permissions.departmentModules.value,
    pastoralDepartmentView: permissions.pastoralDepartmentView.value,
    positionalPaths: permissions.positionalPaths.value,
  }
  return visible
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => positionalRouteAllowed(item.to, capabilities)),
    }))
    .filter((group) => group.items.length > 0)
    .map((group) => ({
      ...group,
      to: positionalRouteAllowed(group.to, capabilities)
        ? group.to
        : (group.items[0]?.to ?? group.to),
    }))
})

/**
 * AFC-1460: the sidebar is a SINGLE link per section - the hub dashboard each
 * group already owns, whose tab menu (SectionHubTabs) carries every capability.
 * The old accordion state machine (expanded keys, chevrons, nested children)
 * duplicated the hub tabs one level up and hid routes behind a second click.
 */
/**
 * Mobile drawer state. Below the lg breakpoint the menu lives behind a
 * hamburger button in the brand row instead of pushing content down the
 * page; it closes on every navigation. Desktop is unaffected.
 */
const mobileOpen = ref(false)
const menuToggle = ref<HTMLButtonElement | null>(null)
const drawerClose = ref<HTMLButtonElement | null>(null)
let restoreFocusOnClose = false

/**
 * Icon-rail state. On large screens the sidebar collapses to a narrow rail
 * that shows only item icons (labels remain available as tooltips). Persisted
 * beside the section set; the narrow layout is desktop-only, so mobile keeps
 * the full menu.
 */
const SIDEBAR_RAIL_KEY = 'afc:sidebar-rail-v1'
const railCollapsed = ref(false)

function toggleRail(): void {
  railCollapsed.value = !railCollapsed.value
  try {
    window.localStorage.setItem(SIDEBAR_RAIL_KEY, JSON.stringify(railCollapsed.value))
  } catch {
    // Storage unavailable: the rail still toggles for this page view.
  }
}

/** The section holding a path. Group canonical routes win first (the headers
 *  navigate to those, and two groups share /departments): on an exact group
 *  match the already-open group is kept so a tap never jumps sections.
 *  Otherwise the longest item-prefix match wins, so detail pages like
 *  /tasks/:id keep their section open. */
function sectionForPath(path: string): string | null {
  const exact = NAVIGATION_GROUPS.filter((group) => group.to === path).map(
    (group) => group.key,
  )
  if (exact.length >= 1) return exact[0] ?? null
  let best: { key: string; length: number } | null = null
  const candidates: Array<{ to: string; key: string }> = []
  for (const section of sections.value) {
    for (const item of section.items) {
      candidates.push({ to: item.to, key: section.key })
      for (const child of item.children ?? [])
        candidates.push({ to: child.to, key: section.key })
    }
  }
  for (const { to, key } of candidates) {
    if (path === to || path.startsWith(`${to}/`)) {
      if (!best || to.length > best.length) {
        best = { key, length: to.length }
      }
    }
  }
  return best?.key ?? null
}

// The route change itself is tracked by activeSection (computed above); the
// watcher only closes the mobile drawer on navigation.
watch(
  () => route.path,
  () => {
    mobileOpen.value = false
  },
)

/** The section the current route belongs to - drives the sidebar active state. */
const activeSection = computed(() => sectionForPath(route.path))

/** Escape closes the mobile drawer; Tab is trapped inside while open. The
 *  open drawer locks body scroll and restores focus on close. */
function onEscape(event: KeyboardEvent): void {
  if (!mobileOpen.value) return
  if (event.key === 'Escape') {
    mobileOpen.value = false
    return
  }
  if (event.key !== 'Tab') return
  const drawer = document.getElementById('portal-mobile-drawer')
  if (!drawer) return
  const focusable = Array.from(
    drawer.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.offsetParent !== null)
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(mobileOpen, async (open: boolean) => {
  try {
    document.body.style.overflow = open ? 'hidden' : ''
  } catch {
    // Non-DOM environment: nothing to lock.
  }
  if (!import.meta.client) return
  if (open) {
    restoreFocusOnClose = true
    await nextTick()
    drawerClose.value?.focus()
  } else if (restoreFocusOnClose) {
    restoreFocusOnClose = false
    menuToggle.value?.focus()
  }
})

/**
 * Edge-swipe navigation (mobile only). A swipe right starting at the left
 * edge opens the menu drawer; a swipe left closes it. Thresholds are small
 * on purpose (24px travel, 32px edge zone) so the gesture works one-handed,
 * vertical scrolling always wins (a mostly-vertical gesture is ignored),
 * and desktop widths never trigger — the drawer only exists below lg.
 */
const SWIPE_EDGE_PX = 32
const SWIPE_THRESHOLD_PX = 24
const SWIPE_DESKTOP_MIN_PX = 1024
let swipeStart: { x: number; y: number } | null = null

function onSwipeStart(event: TouchEvent): void {
  const touch = event.changedTouches[0]
  if (!touch) return
  swipeStart = { x: touch.clientX, y: touch.clientY }
}

function onSwipeEnd(event: TouchEvent): void {
  const start = swipeStart
  swipeStart = null
  if (!start) return
  const touch = event.changedTouches[0]
  if (!touch) return
  try {
    if (window.innerWidth >= SWIPE_DESKTOP_MIN_PX) return
  } catch {
    return
  }
  const dx = touch.clientX - start.x
  const dy = touch.clientY - start.y
  // Vertical suppression: scrolling the page never toggles the drawer.
  if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dy) >= Math.abs(dx)) return
  if (dx > 0) {
    if (!mobileOpen.value && start.x <= SWIPE_EDGE_PX) mobileOpen.value = true
  } else if (mobileOpen.value) {
    mobileOpen.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', onEscape)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onEscape)
  try {
    document.body.style.overflow = ''
  } catch {
    // Non-DOM environment: nothing to unlock.
  }
})

onMounted(() => {
  try {
    railCollapsed.value = window.localStorage.getItem(SIDEBAR_RAIL_KEY) === 'true'
  } catch {
    railCollapsed.value = false
  }
})

const initials = computed(() => {
  const name = user.value?.firstName?.trim()
  return name ? name.slice(0, 1).toUpperCase() : '?'
})

/**
 * Account menu (AFC-574). `UDropdownMenu` supplies focus management and
 * Escape-to-close via the kit default; no custom trap is added. The header
 * row renders through `#content-top` so name/email + role stay visible in
 * the open menu. Sign out reuses the existing `useAuth` logout flow.
 */
const displayName = computed(
  () => user.value?.firstName?.trim() || user.value?.email || 'Signed in',
)

const menuItems = computed(() => [
  [
    {
      label: 'My church profile',
      icon: 'i-lucide-landmark',
      to: '/my/church-profile',
    },
    ...(user.value?.personId
      ? [
          {
            label: 'My personal profile',
            icon: 'i-lucide-id-card',
            to: '/member/profile',
          },
        ]
      : []),
    {
      label: 'Settings',
      icon: 'i-lucide-settings',
      to: '/settings',
    },
  ],
  [
    {
      label: 'Sign out',
      icon: 'i-lucide-log-out',
      onSelect(e: Event) {
        e.preventDefault()
        void logout()
      },
    },
  ],
])
</script>

<template>
  <div
    v-if="embeddedTelegram"
    class="min-h-screen overflow-x-hidden bg-gray-50 dark:bg-gray-950"
  >
    <main id="main-content" tabindex="-1" class="min-w-0 p-3 sm:p-4">
      <slot />
    </main>
  </div>
  <div
    v-else
    class="min-h-screen lg:flex"
    @touchstart.passive="onSwipeStart"
    @touchend.passive="onSwipeEnd"
  >
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow-lg focus:underline dark:focus:bg-gray-900"
    >
      Skip to main content
    </a>
    <!-- Mobile drawer backdrop. -->
    <div
      v-if="mobileOpen"
      class="fixed inset-0 z-40 bg-gray-950/50 lg:hidden"
      aria-hidden="true"
      @click="mobileOpen = false"
    />
    <aside
      id="portal-mobile-drawer"
      :role="mobileOpen ? 'dialog' : undefined"
      :aria-modal="mobileOpen ? 'true' : undefined"
      :aria-label="mobileOpen ? 'Portal navigation' : undefined"
      class="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-gray-200 bg-white transition-transform duration-200 ease-out lg:inset-y-0 lg:z-auto dark:border-gray-800 dark:bg-gray-900"
      :class="[
        mobileOpen
          ? 'visible translate-x-0'
          : 'invisible -translate-x-full lg:visible lg:translate-x-0',
        railCollapsed ? 'lg:w-16' : 'lg:w-64',
      ]"
    >
      <div class="flex h-16 shrink-0 items-center justify-between gap-1 px-3">
        <NuxtLink
          to="/dashboard"
          class="flex min-w-0 items-center gap-2 rounded-lg px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
          :class="railCollapsed ? 'lg:mx-auto' : ''"
        >
          <UIcon name="i-lucide-church" class="size-6 shrink-0 text-primary-500" />
          <span v-if="!railCollapsed" class="truncate font-semibold"
            >Apostolic Faith Church Portal</span
          >
        </NuxtLink>
        <button
          ref="drawerClose"
          type="button"
          class="rounded-lg p-2 text-gray-500 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 lg:hidden dark:text-gray-400 dark:hover:bg-gray-800"
          :aria-label="mobileOpen ? 'Close menu' : 'Open menu'"
          :aria-expanded="mobileOpen ? 'true' : 'false'"
          aria-controls="portal-sections-nav"
          @click="mobileOpen = !mobileOpen"
        >
          <UIcon :name="mobileOpen ? 'i-lucide-x' : 'i-lucide-menu'" class="size-5" />
        </button>
      </div>

      <div class="hidden px-3 lg:block">
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-gray-500 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 dark:text-gray-400 dark:hover:bg-gray-800"
          :class="railCollapsed ? 'justify-center px-0' : ''"
          :aria-label="railCollapsed ? 'Expand menu' : 'Collapse menu'"
          :aria-pressed="railCollapsed ? 'true' : 'false'"
          @click="toggleRail"
        >
          <UIcon
            :name="railCollapsed ? 'i-lucide-chevrons-right' : 'i-lucide-chevrons-left'"
            class="size-4 shrink-0"
          />
          <span v-if="!railCollapsed">Collapse menu</span>
        </button>
      </div>

      <nav
        aria-label="Portal sections"
        class="min-h-0 flex-1 overflow-y-auto px-3 pb-4 lg:pb-6"
      >
        <!-- Full menu: overlay drawer on mobile, static sidebar on desktop. -->
        <div id="portal-sections-nav" :class="railCollapsed ? 'lg:hidden' : ''">
          <div v-for="section in sections" :key="section.key" class="mt-1 first:mt-0">
            <!-- AFC-1460: one link per section. The hub dashboard each link
                 opens already carries the tab menu with every capability, so
                 the sidebar no longer nests a second copy of it. -->
            <NuxtLink
              :to="section.to"
              :aria-current="activeSection === section.key ? 'true' : undefined"
              class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:text-gray-200 dark:hover:bg-gray-800"
              active-class="bg-gray-200 font-medium text-gray-900 dark:bg-gray-800 dark:text-white"
              :title="`Open ${section.label}`"
            >
              <UIcon :name="section.icon" class="size-5 shrink-0" />
              <span>{{ section.label }}</span>
            </NuxtLink>
          </div>

          <p
            v-if="sections.length === 0"
            class="px-3 py-4 text-sm text-gray-500 dark:text-gray-400"
          >
            No sections are available to this account yet.
          </p>
        </div>

        <!-- Icon rail: desktop only, flattened items with a divider per section. -->
        <div v-if="railCollapsed" class="hidden lg:block">
          <div
            v-for="(section, index) in sections"
            :key="section.key"
            class="space-y-1"
            :class="{
              'mt-2 border-t border-gray-200 pt-2 dark:border-gray-800': index > 0,
            }"
          >
            <!-- AFC-1460: one icon per section (the hub the tabs live in). -->
            <NuxtLink
              :to="section.to"
              :title="section.label"
              :aria-label="section.label"
              :aria-current="activeSection === section.key ? 'true' : undefined"
              class="flex items-center justify-center rounded-lg p-2 text-gray-700 hover:bg-gray-200 dark:text-gray-200 dark:hover:bg-gray-800"
              active-class="bg-gray-200 text-gray-900 dark:bg-gray-800 dark:text-white"
            >
              <UIcon :name="section.icon" class="size-5 shrink-0" />
            </NuxtLink>
          </div>
        </div>
      </nav>
    </aside>

    <div
      class="flex min-w-0 flex-1 flex-col"
      :class="railCollapsed ? 'lg:pl-16' : 'lg:pl-64'"
    >
      <header
        class="afc-app-header sticky top-0 z-10 flex h-16 items-center justify-between gap-2 border-b border-gray-200 bg-white/80 px-3 backdrop-blur sm:px-5 dark:border-gray-800 dark:bg-gray-950/80"
      >
        <div class="flex min-w-0 flex-1 items-center gap-1">
          <button
            ref="menuToggle"
            type="button"
            class="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 lg:hidden dark:text-gray-400 dark:hover:bg-gray-800"
            aria-label="Open menu"
            :aria-expanded="mobileOpen ? 'true' : 'false'"
            aria-controls="portal-sections-nav"
            @click="mobileOpen = true"
          >
            <UIcon name="i-lucide-menu" class="size-5" />
          </button>
          <NuxtLink
            to="/dashboard"
            class="flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 lg:hidden"
          >
            <UIcon name="i-lucide-church" class="size-6 shrink-0 text-primary-500" />
          </NuxtLink>
          <div class="hidden min-w-0 shrink-0 lg:block">
            <p class="truncate text-sm font-medium text-gray-900 dark:text-white">
              {{ user?.email ?? 'Not signed in' }}
            </p>
            <p class="truncate text-xs text-gray-500 dark:text-gray-400">
              {{ user?.staffRole?.replace(/_/g, ' ') ?? '' }}
            </p>
          </div>
        </div>

        <!-- Header search (AFC-585): desktop field, mobile icon-expands. -->
        <HeaderSearch />

        <div class="flex shrink-0 items-center gap-1">
          <!-- Notification bell (AFC-585): client-aggregated from endpoints
            the session may already load; no new backend. Sits next to the
            AFC-574 avatar menu. -->
          <NotificationBell />

          <UDropdownMenu :items="menuItems" :content="{ align: 'end' }">
            <UButton
              color="neutral"
              variant="ghost"
              square
              :aria-label="`Account menu for ${displayName}`"
              class="rounded-full"
            >
              <UAvatar :alt="initials" size="sm" />
            </UButton>

            <template #content-top>
              <div class="min-w-0 px-3 py-2">
                <p class="truncate text-sm font-medium text-gray-900 dark:text-white">
                  {{ displayName }}
                </p>
                <p class="truncate text-xs text-gray-500 dark:text-gray-400">
                  {{ user?.staffRole?.replace(/_/g, ' ') ?? '' }}
                </p>
              </div>
              <USeparator />
            </template>
          </UDropdownMenu>
        </div>
      </header>

      <!-- Impersonation preview marker (AFC-684): visible on every staff page
        while a preview is active, with a one-click exit. -->
      <ImpersonationBanner />

      <!-- Offline / pending-sync banner (AFC-959 P2): hidden while online
        with an empty outbox. -->
      <AfcOfflineBanner />

      <main id="main-content" tabindex="-1" class="min-w-0 flex-1 p-3 sm:p-5 lg:p-8">
        <slot />
      </main>

      <!-- Update banner (AFC-821): the open page runs an older build than
        staging serves. One click replaces the logout-and-hard-reset dance
        for code updates. -->
      <div
        v-if="updateAvailable && !updateDismissed"
        class="afc-update-banner fixed bottom-4 left-4 right-4 z-[60] max-w-sm rounded-xl border border-primary-200 bg-white p-4 shadow-lg sm:left-auto dark:border-primary-900 dark:bg-gray-900"
        role="region"
        aria-label="Update notice"
      >
        <p class="sr-only" role="status">
          A new version of the portal is available. Save any edits, then refresh.
        </p>
        <p class="text-sm font-semibold">A new version is available</p>
        <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
          <template v-if="reloadPaused">
            Auto-refresh is paused while you have unsaved changes. Save or close the form,
            then refresh.
          </template>
          <template v-else-if="countdown !== null">
            The portal was updated since this page loaded — reloading in {{ countdown }}s.
            Finish and save any edits, or stay here.
          </template>
          <template v-else>
            The portal was updated since this page loaded — refresh to load it. No
            sign-out needed.
          </template>
        </p>
        <div class="mt-3 flex items-center gap-2">
          <UButton
            size="sm"
            label="Refresh now"
            icon="i-lucide-refresh-cw"
            @click="refreshPage"
          />
          <UButton
            v-if="countdown !== null || reloadPaused"
            size="sm"
            color="neutral"
            variant="ghost"
            label="Stay on this page"
            @click="stayOnPage"
          />
        </div>
      </div>
    </div>
  </div>
</template>
