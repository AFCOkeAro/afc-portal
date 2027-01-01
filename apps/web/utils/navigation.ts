import type { CollectionName, PermissionAction } from '@afc/shared'

/**
 * The portal navigation, declared as data.
 *
 * Each entry names the capability that reveals it, rather than the role that
 * holds it. `usePermissions` filters this list, so adding a role never requires
 * touching a component and adding a capability never requires touching a role
 * name in the UI (data-model §13 rule 7).
 */
/** Submenu entry (AFC-831): rendered nested under its parent item,
 *  filtered by its own capability. One level only, on purpose. */
export interface NavigationChild {
  label: string
  to: string
  icon: string
  requires: readonly [CollectionName, PermissionAction]
}

export interface NavigationItem {
  label: string
  to: string
  icon: string
  requires: readonly [CollectionName, PermissionAction]
  /** Sidebar section this entry renders under. */
  group: NavigationGroup
  /** Shown in the sidebar only; the dashboard lists everything. */
  inSidebar?: boolean
  /**
   * False for lookup-backed entries (generic Documents, Churches): they stay
   * visible when their section is open for a real module capability, but do
   * not create a section on their own from a shared `branches: read` grant.
   */
  groupTrigger?: boolean
  /** Submenu entries (AFC-831). */
  children?: readonly NavigationChild[]
}

/**
 * Sidebar sections in render order. The header of each section links straight
 * to the group's canonical page (a real route, not an index), and the chevron
 * beside it only collapses the section. The old `/sections/<key>` URLs redirect
 * to the same canonical page so bookmarks keep working. A section with no
 * permitted items is dropped, so capability-gating stays per item.
 */
export type NavigationGroup =
  | 'dashboard'
  | 'office'
  | 'events'
  | 'reports'
  | 'sunday_school'
  | 'finance'
  | 'people'
  | 'welfare'
  | 'outreach'
  | 'departments'
  | 'youth'
  | 'admin'

export interface NavigationGroupDef {
  key: NavigationGroup
  label: string
  icon: string
  /** Canonical page the section header links to. */
  to: string
}

export const NAVIGATION_GROUPS: readonly NavigationGroupDef[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    icon: 'i-lucide-layout-dashboard',
    to: '/dashboard',
  },
  {
    key: 'office',
    label: 'Church Office',
    icon: 'i-lucide-briefcase',
    to: '/office/dashboard',
  },
  {
    key: 'events',
    label: 'Events',
    icon: 'i-lucide-calendar-days',
    to: '/events',
  },
  {
    key: 'reports',
    label: 'Reports',
    icon: 'i-lucide-bar-chart-3',
    to: '/reports',
  },
  {
    key: 'sunday_school',
    label: 'Sunday School',
    icon: 'i-lucide-book-open',
    to: '/sunday-school',
  },
  {
    key: 'finance',
    label: 'Finance',
    icon: 'i-lucide-landmark',
    to: '/finance',
  },
  {
    key: 'people',
    label: 'People',
    icon: 'i-lucide-users',
    to: '/people/dashboard',
  },
  {
    key: 'welfare',
    label: 'Welfare',
    icon: 'i-lucide-heart-handshake',
    to: '/welfare/dashboard',
  },
  {
    key: 'outreach',
    label: 'Outreach & AVS',
    icon: 'i-lucide-radar',
    to: '/outreach/dashboard',
  },
  {
    key: 'departments',
    label: 'Departments & Groups',
    icon: 'i-lucide-network',
    to: '/departments',
  },
  {
    key: 'youth',
    label: 'Youth',
    icon: 'i-lucide-sparkles',
    to: '/youth/dashboard',
  },
  {
    key: 'admin',
    label: 'Admin',
    icon: 'i-lucide-shield-check',
    to: '/admin/dashboard',
  },
]

export const NAVIGATION: readonly NavigationItem[] = [
  // Dashboard
  {
    label: 'Map',
    to: '/map',
    icon: 'i-lucide-map',
    requires: ['branches', 'read'],
    group: 'office',
    groupTrigger: false,
    inSidebar: true,
  },
  {
    label: 'Calendar',
    to: '/calendar',
    icon: 'i-lucide-calendar-range',
    requires: ['sunday_services', 'read'],
    group: 'office',
    inSidebar: true,
  },
  {
    // Metabase-style builder (Dec 2026): saved questions over scoped
    // registers + composable custom dashboards built from them.
    label: 'Query builder',
    to: '/builder',
    icon: 'i-lucide-chart-column',
    requires: ['people', 'read'],
    group: 'dashboard',
    inSidebar: true,
  },
  {
    label: 'Custom dashboards',
    to: '/builder/dashboards',
    icon: 'i-lucide-layout-dashboard',
    requires: ['people', 'read'],
    group: 'dashboard',
    inSidebar: true,
  },
  {
    label: 'Search',
    to: '/search',
    icon: 'i-lucide-search',
    requires: ['people', 'read'],
    group: 'dashboard',
    inSidebar: true,
  },
  {
    // Full-page view of the header bell feeds; the page gates each source
    // separately, so it is also directly reachable from the bell.
    label: 'Notifications',
    to: '/notifications',
    icon: 'i-lucide-bell',
    requires: ['people', 'read'],
    group: 'dashboard',
    inSidebar: true,
  },

  // Office Admin
  {
    label: 'Minutes',
    to: '/minutes',
    icon: 'i-lucide-notebook-text',
    requires: ['office_minutes', 'read'],
    group: 'office',
    inSidebar: false,
  },
  {
    // Dec 2026: menu link renamed Leave; requests/approvals stay merged
    // with automatic global/group leave duration balances.
    label: 'Leave',
    to: '/leave',
    icon: 'i-lucide-calendar-range',
    requires: ['leave_balances', 'read'],
    group: 'office',
    inSidebar: false,
  },
  {
    // Single Marriage section (AFC-898): matters, the pipeline and the
    // conducted report are one subject with tabs on /marriage
    // (?tab=matters|pipeline|report). The old /marriage-cases and
    // /marriage-cases/report routes stay as deep-link redirects into their
    // tab. marriage_cases readers reach the pipeline/report tabs through
    // this entry; the tabs gate themselves per collection.
    label: 'Marriage',
    to: '/marriage',
    icon: 'i-lucide-heart',
    requires: ['marriage_matters', 'read'],
    group: 'office',
    inSidebar: false,
  },
  {
    label: 'Funerals',
    to: '/funerals',
    icon: 'i-lucide-cross',
    requires: ['funeral_cases', 'read'],
    group: 'office',
    inSidebar: false,
  },
  {
    // Departments as their own section (AFC-758): ministries plus HQ
    // groups. Group creation lives on the section page itself.
    label: 'Departments & Groups',
    to: '/departments',
    icon: 'i-lucide-network',
    requires: ['departments', 'read'],
    group: 'departments',
    inSidebar: true,
  },
  {
    // Real finance hub (batch 80): workbook chart, weekly remittances,
    // monthly statements, budgets and current 2026 formula.
    label: 'Finance',
    to: '/finance',
    icon: 'i-lucide-landmark',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Weekly remittances',
    to: '/finance?tab=weekly',
    icon: 'i-lucide-calendar-days',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Submission chart',
    to: '/finance?tab=submission',
    icon: 'i-lucide-grid-3x3',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Expenses & cash controls',
    to: '/finance?tab=expenses',
    icon: 'i-lucide-receipt',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Monthly financial summary',
    to: '/finance?tab=statements',
    icon: 'i-lucide-file-text',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Budgets',
    to: '/finance?tab=budgets',
    icon: 'i-lucide-target',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Chart of accounts',
    to: '/finance?tab=chart',
    icon: 'i-lucide-list-tree',
    requires: ['finance_account_codes', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Allowances',
    to: '/finance?tab=allowances',
    icon: 'i-lucide-hand-coins',
    requires: ['finance_allowances', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    label: 'Current formula',
    to: '/finance/formulas',
    icon: 'i-lucide-notebook-text',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    // Legacy simplified routes remain as hidden redirect shims for old
    // bookmarks while old records stay preserved in the database.
    label: 'Legacy records',
    to: '/finance/records',
    icon: 'i-lucide-archive',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: false,
  },
  {
    label: 'Legacy returns',
    to: '/finance/returns',
    icon: 'i-lucide-archive',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: false,
  },
  {
    label: 'Legacy summary',
    to: '/finance/summary',
    icon: 'i-lucide-archive',
    requires: ['branch_financial_records', 'read'],
    group: 'finance',
    inSidebar: false,
  },
  {
    // Legacy Account codes URL now renders the same imported workbook chart
    // as the Chart of accounts tab; hide the duplicate sidebar entry.
    label: 'Account codes',
    to: '/finance/account-codes',
    icon: 'i-lucide-list-tree',
    requires: ['finance_account_codes', 'read'],
    group: 'finance',
    inSidebar: false,
  },
  {
    label: 'Event Finance',
    to: '/finance/event-finance',
    icon: 'i-lucide-receipt',
    requires: ['event_expenses', 'read'],
    group: 'finance',
    inSidebar: true,
  },
  {
    // AFC-839: monetary moves live with the Church Office, not Finance.
    label: 'Transfers',
    to: '/transfers',
    icon: 'i-lucide-arrow-right-left',
    requires: ['transfers', 'read'],
    group: 'office',
    inSidebar: false,
  },
  {
    // Phase 2 consolidation: one tabbed management workspace over the
    // office registers (tasks, transfers, leave, minutes, marriage, funerals).
    label: 'Management',
    to: '/office/management',
    icon: 'i-lucide-briefcase',
    requires: ['tasks', 'read'],
    group: 'office',
    inSidebar: true,
  },
  {
    label: 'Tasks',
    to: '/tasks',
    icon: 'i-lucide-list-checks',
    requires: ['tasks', 'read'],
    group: 'office',
    inSidebar: false,
  },
  // AFC-839: no My tasks entry — /tasks carries the Assigned to me
  // checkbox, so a second entry is a second truth to maintain.
  {
    // AFC-840: dedicated template catalogue; applying a template fans out
    // to ordinary task rows through /api/tasks/from-template.
    label: 'Workflows',
    to: '/workflows',
    icon: 'i-lucide-workflow',
    requires: ['tasks', 'read'],
    group: 'office',
    inSidebar: true,
  },
  {
    // AFC-840: hub of every data-entry point; each card gates on its own
    // create grant, so the hub itself needs only the widest read.
    label: 'Forms',
    to: '/forms',
    icon: 'i-lucide-file-text',
    requires: ['events', 'read'],
    group: 'office',
    inSidebar: true,
  },
  {
    // Dec 2026: Google Drive document library configured per module.
    label: 'Documents',
    to: '/documents',
    icon: 'i-lucide-folder-open',
    requires: ['branches', 'read'],
    group: 'office',
    groupTrigger: false,
    inSidebar: true,
  },

  // Outreach
  {
    // AFC-841: AVS is the outreach mission-fields surface (schools,
    // prisons, skills centres, hospitals) — not Bible Study Centres.
    // AFC-900: the page carries Outreach List + Secretaries tabs; the
    // Outreach List entry below resolves to the same page.
    label: 'AVS & Outreach',
    to: '/avs',
    icon: 'i-lucide-school',
    requires: ['outreach_locations', 'read'],
    group: 'outreach',
    inSidebar: true,
  },
  // AFC-900: no standalone Secretaries entry — secretaries are the
  // Secretaries tab inside AVS (outreach_locations register), not the
  // departments register.
  // AFC-895: the funnel is a tab on /visitors now (deep-link
  // /visitors?tab=funnel); no standalone menu entry. The old
  // /visitors/funnel route redirects to that tab.

  // Welfare
  {
    label: 'Visitors',
    to: '/visitors',
    icon: 'i-lucide-user-plus',
    requires: ['visitors', 'read'],
    group: 'welfare',
    inSidebar: true,
  },
  {
    label: 'Celebrations',
    to: '/celebrations',
    icon: 'i-lucide-party-popper',
    requires: ['celebrations', 'read'],
    group: 'welfare',
    inSidebar: true,
  },
  {
    label: 'Welfare',
    to: '/welfare',
    icon: 'i-lucide-heart-handshake',
    requires: ['welfare_cases', 'read'],
    group: 'welfare',
    inSidebar: true,
  },
  // AFC-895: the welfare report is a tab on /welfare now (deep-link
  // /welfare?tab=reports); no standalone menu entry. The old
  // /welfare/reports route redirects to that tab.

  // Worship
  {
    // AFC-870: dedicated class pages backed by sunday_school_classes;
    // departments stay for groups/management teams only.
    label: 'Sunday School',
    to: '/sunday-school',
    icon: 'i-lucide-book-open',
    requires: ['sunday_school_classes', 'read'],
    group: 'sunday_school',
    inSidebar: true,
  },
  {
    label: 'Weekly Teaching Roster',
    to: '/sunday-school/teaching-roster',
    icon: 'i-lucide-user-check',
    requires: ['sunday_school_registers', 'read'],
    group: 'sunday_school',
    inSidebar: true,
  },
  {
    label: 'Teachers Conference',
    to: '/sunday-school/teachers-conference',
    icon: 'i-lucide-users',
    requires: ['sunday_school_classes', 'read'],
    group: 'sunday_school',
    inSidebar: true,
  },
  {
    label: 'Kiosk',
    to: '/sunday-school/kiosk',
    icon: 'i-lucide-monitor-check',
    requires: ['sunday_school_classes', 'read'],
    group: 'sunday_school',
    inSidebar: true,
  },
  {
    // AFC-672: merged Churches surface (zones + branches + BSC in one menu
    // with kind filter + map). Replaces the worship Branches entry; every
    // staff role holds the branches read grant so the menu resolves for all
    // staff, and the page gates each kind by its own capability.
    label: 'Church Profiles',
    to: '/churches',
    icon: 'i-lucide-church',
    requires: ['branches', 'read'],
    group: 'office',
    groupTrigger: false,
    inSidebar: true,
  },
  {
    // Dec 2026: branch churches quarterly report + submission checks.
    label: 'Quarterly reports',
    to: '/churches/quarterly-reports',
    icon: 'i-lucide-clipboard-list',
    requires: ['branches', 'read'],
    group: 'office',
    groupTrigger: false,
    inSidebar: true,
  },
  {
    // Phase 1 reports: dedicated Attendance and Programme report surfaces.
    label: 'Attendance report',
    to: '/reports/attendance',
    icon: 'i-lucide-chart-column',
    requires: ['attendance_sessions', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    label: 'Programme reports',
    to: '/reports/programmes',
    icon: 'i-lucide-calendar-range',
    requires: ['attendance_sheets', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    label: 'Annual reports',
    to: '/reports/annual',
    icon: 'i-lucide-chart-line',
    requires: ['attendance_sessions', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    label: '2023–2026 comparison',
    to: '/reports/multi-year',
    icon: 'i-lucide-table-2',
    requires: ['attendance_sessions', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    label: 'Church growth 2023–2026',
    to: '/reports/church-growth',
    icon: 'i-lucide-trending-up',
    requires: ['attendance_sessions', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    // Phase 3 report additions: scoped Outreach & AVS report.
    label: 'Outreach & AVS reports',
    to: '/reports/outreach',
    icon: 'i-lucide-radar',
    requires: ['outreach_locations', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    // The combined attendance register (AFC-831 + Dec 2026): report and
    // session list on one page. Blessings reporting stays its own entry.
    label: 'Attendance register',
    to: '/attendance',
    icon: 'i-lucide-clipboard-list',
    requires: ['attendance_sessions', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    label: 'Weekly attendance',
    to: '/attendance/weekly',
    icon: 'i-lucide-clipboard-list',
    requires: ['attendance_sheets', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    // Bulk entry + individual mapping (AFC-671); reports live on the page.
    label: 'Blessings',
    to: '/blessings',
    icon: 'i-lucide-sparkles',
    requires: ['blessings', 'read'],
    group: 'reports',
    inSidebar: true,
  },
  {
    // Dec 2026: Sunday services planning moved from Programs to Worship
    // (services are worship, not programme marketing).
    label: 'Services',
    to: '/services',
    icon: 'i-lucide-church',
    requires: ['sunday_services', 'read'],
    group: 'office',
    inSidebar: true,
  },
  {
    // AFC-870: in-code worship planner templates; planning reuses POST
    // /api/services, so the same read grant reveals the entry.
    label: 'Worship templates',
    to: '/services/templates',
    icon: 'i-lucide-list-music',
    requires: ['sunday_services', 'read'],
    group: 'office',
    inSidebar: true,
  },

  // People hub: one sidebar entry landing on the dashboard; the People /
  // Household tabs on the pages do the rest. Tags and worker claims live
  // under Admin now: governed vocabularies and claim review are
  // administrative surfaces, not the daily roster.
  {
    label: 'People',
    to: '/people/dashboard',
    icon: 'i-lucide-users',
    requires: ['people', 'read'],
    group: 'people',
    inSidebar: true,
  },

  // Youth — grouped in YouthHubTabs: Dashboard, Secretariat, Academics, Initiatives.
  {
    label: 'Youth Dashboard',
    to: '/youth/dashboard',
    icon: 'i-lucide-layout-dashboard',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Youth Profiles',
    to: '/youth',
    icon: 'i-lucide-users',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Campus Fellowship',
    to: '/youth/campus-fellowship',
    icon: 'i-lucide-graduation-cap',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Youth Officers',
    to: '/youth/trackers/officers',
    icon: 'i-lucide-user-cog',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Youth Purse',
    to: '/youth/purse',
    icon: 'i-lucide-wallet',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Monthly reports',
    to: '/youth/monthly-reports',
    icon: 'i-lucide-clipboard-list',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Special programs',
    to: '/youth/special-programs',
    icon: 'i-lucide-party-popper',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    // Dec 2026: Youth documents only — Drive folders configured for youth.
    label: 'Documents',
    to: '/youth/documents',
    icon: 'i-lucide-folder-open',
    requires: ['branches', 'read'],
    group: 'youth',
    groupTrigger: false,
    inSidebar: true,
  },
  {
    label: 'Candidate pipeline',
    to: '/youth/trackers/secondary',
    icon: 'i-lucide-school',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Admissions',
    to: '/youth/trackers/admissions',
    icon: 'i-lucide-check-circle',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Coaching',
    to: '/youth/trackers/coaching',
    icon: 'i-lucide-graduation-cap',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Higher education',
    to: '/youth/trackers/undergraduate',
    icon: 'i-lucide-graduation-cap',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Academic reports',
    to: '/youth/trackers/reports',
    icon: 'i-lucide-chart-column',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Digital Skills',
    to: '/youth/digital-skills',
    icon: 'i-lucide-laptop',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'MINDShift',
    to: '/youth/mindshift',
    icon: 'i-lucide-calendar-heart',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Book Club',
    to: '/youth/book-club',
    icon: 'i-lucide-book-open',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Campus Forum',
    to: '/youth/campus-forum',
    icon: 'i-lucide-presentation',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },
  {
    label: 'Careers & entrepreneurship',
    to: '/youth/careers',
    icon: 'i-lucide-briefcase',
    requires: ['youth_profiles', 'read'],
    group: 'youth',
    inSidebar: true,
  },

  // Events/Programs: invitations live inside each event now
  // (?tab=invitations on the programme page, Dec 2026) and Services +
  // Worship templates moved to the Worship menu. This entry keeps the
  // Programs section itself in the sidebar (sections render only when a
  // permitted item exists) and in search; it lands on the merged
  // dashboard+list page at /events.
  {
    label: 'Programmes',
    to: '/events',
    icon: 'i-lucide-calendar-days',
    requires: ['events', 'read'],
    group: 'events',
    inSidebar: true,
  },
  {
    label: 'Schedule',
    to: '/events/schedule',
    icon: 'i-lucide-calendar-clock',
    requires: ['attendance_sessions', 'read'],
    group: 'events',
    inSidebar: true,
  },
  {
    // Dec 2026: event documents only — Drive folders configured for events.
    label: 'Event Drive',
    to: '/events/documents',
    icon: 'i-lucide-folder-open',
    requires: ['branches', 'read'],
    group: 'events',
    groupTrigger: false,
    inSidebar: true,
  },

  // Communications
  {
    // Automations studio: one page over campaigns (journeys) +
    // trigger-chain timelines + task checklists. Existing catalogue,
    // chain-preview and checklist routes stay as deep links.
    label: 'Automations',
    to: '/automations',
    icon: 'i-lucide-zap',
    requires: ['communications', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    // Restructure Phase 3: central human approval inbox over existing module queues.
    label: 'Approval Flow',
    to: '/admin/approvals',
    icon: 'i-lucide-clipboard-check',
    requires: ['people', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    label: 'New communication',
    to: '/communications/new',
    icon: 'i-lucide-square-pen',
    requires: ['communications', 'create'],
    group: 'admin',
    inSidebar: false,
  },
  {
    label: 'Workflows',
    to: '/communications/chains',
    icon: 'i-lucide-git-branch',
    requires: ['communications', 'read'],
    group: 'admin',
    inSidebar: false,
  },
  {
    label: 'Campaigns',
    to: '/campaigns',
    icon: 'i-lucide-workflow',
    requires: ['communications', 'read'],
    group: 'admin',
    inSidebar: false,
  },
  {
    label: 'Announcements',
    to: '/announcements',
    icon: 'i-lucide-megaphone',
    requires: ['announcements', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    label: 'Templates',
    to: '/communications/templates',
    icon: 'i-lucide-layout-template',
    requires: ['communications', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    // Delivery log + History merged (UX round 4): one Communications hub
    // entry; Messages and Deliveries are tabs on the page itself. The old
    // /communications route redirects to the Messages tab so bookmarks keep
    // working.
    label: 'Communications',
    to: '/communications/history',
    icon: 'i-lucide-send',
    requires: ['communications', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    // System queue/health controls — admin tooling, not a communications tab.
    label: 'Hardening status',
    to: '/hardening/status',
    icon: 'i-lucide-shield-check',
    requires: ['communications', 'read'],
    group: 'admin',
    inSidebar: true,
  },

  // Admin
  {
    label: 'Tags',
    to: '/tags',
    icon: 'i-lucide-tags',
    requires: ['people', 'update'],
    group: 'admin',
    inSidebar: true,
  },
  {
    label: 'Workers',
    to: '/workers',
    icon: 'i-lucide-badge-check',
    requires: ['people', 'read'],
    group: 'office',
    inSidebar: true,
  },
  // AFC-672: the admin Branches / Zones / Bible Study Centres entries are
  // removed — the single worship Churches entry above is the only sidebar
  // path to those registers. The old routes still resolve as deep-link
  // redirects into the filtered Churches view (pages/branches/index.vue,
  // pages/zones/index.vue); the outreach AVS entry is untouched (separate
  // centres register, not the BSC kind filter).
  // AFC-841: no Admin AVS entry — AVS lives under Outreach on the
  // outreach_locations register. /bscs/[id] stays as a deep link.
  {
    label: 'Data quality',
    to: '/admin/data-quality',
    icon: 'i-lucide-clipboard-check',
    requires: ['people', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    // AFC-485: the prior-year CSV templates and their upload page. Reachable
    // by any role that can create people (branch admins and above); each
    // register card is gated again by its own create grant.
    label: 'Data import',
    to: '/imports',
    icon: 'i-lucide-file-up',
    requires: ['people', 'create'],
    group: 'admin',
  },
  {
    // Directus owns roles/policies; the portal redirects to its admin view.
    label: 'Roles and Permission',
    to: '/admin/roles',
    icon: 'i-lucide-shield-check',
    requires: ['directus_users', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    // Role -> module selections (Youth, Department, Group roles).
    label: 'Role modules',
    to: '/admin/role-modules',
    icon: 'i-lucide-layout-grid',
    requires: ['directus_users', 'read'],
    group: 'admin',
    inSidebar: true,
  },
  {
    // AFC-822: staff scope preview; previously reachable only by URL.
    label: 'Preview scope',
    to: '/admin/impersonate',
    icon: 'i-lucide-user-check',
    requires: ['directus_users', 'read'],
    group: 'admin',
    inSidebar: true,
  },
]

export type CapabilityCheck = (
  collection: CollectionName,
  action: PermissionAction,
) => boolean

export function navigationItemAllowed(
  item: Pick<NavigationItem, 'requires'>,
  can: CapabilityCheck,
): boolean {
  return can(...item.requires)
}

/** Flat list of permitted sidebar entries (children filtered too). */
export function visibleNavigationItems(can: CapabilityCheck): NavigationItem[] {
  return NAVIGATION.filter((item) => item.inSidebar !== false)
    .map((item) => ({
      ...item,
      children: (item.children ?? []).filter((child) => can(...child.requires)),
    }))
    .filter(
      (item) => navigationItemAllowed(item, can) || (item.children ?? []).length > 0,
    )
}

/**
 * Whether a section has at least one real module entry (not merely a lookup
 * entry such as Documents/Churches that rides `branches: read`). Dashboard is
 * always the signed-in landing section.
 */
export function navigationGroupAllowed(
  group: NavigationGroup,
  can: CapabilityCheck,
): boolean {
  if (group === 'dashboard') return true
  return visibleNavigationItems(can).some(
    (item) => item.group === group && item.groupTrigger !== false,
  )
}

export function visibleNavigationSections(can: CapabilityCheck) {
  const items = visibleNavigationItems(can)
  return NAVIGATION_GROUPS.map((group) => ({
    ...group,
    items: items.filter((item) => item.group === group.key),
  })).filter(
    (section) =>
      section.key === 'dashboard' ||
      (section.items.some((item) => item.groupTrigger !== false) &&
        navigationGroupAllowed(section.key, can)),
  )
}

const GROUP_ROUTE_PREFIXES: ReadonlyArray<readonly [string, NavigationGroup]> = [
  ['/office', 'office'],
  ['/family', 'office'],
  ['/marriage', 'office'],
  ['/funerals', 'office'],
  ['/reports', 'reports'],
  ['/sunday-school', 'sunday_school'],
  ['/finance', 'finance'],
  ['/outreach', 'outreach'],
  ['/welfare', 'welfare'],
  ['/worship', 'office'],
  ['/people', 'people'],
  ['/youth', 'youth'],
  ['/events', 'events'],
  ['/communications', 'admin'],
  ['/departments', 'departments'],
  ['/admin', 'admin'],
]

export interface NavigationPathMatch {
  item?: NavigationItem
  group?: NavigationGroup
}

/** Longest-prefix nav item match, then group-prefix fallback for hub routes. */
export function navigationMatchForPath(path: string): NavigationPathMatch {
  let best: NavigationItem | undefined
  for (const item of NAVIGATION) {
    if (item.inSidebar === false) continue
    if (path === item.to || path.startsWith(`${item.to}/`)) {
      if (!best || item.to.length > best.to.length) best = item
    }
  }
  if (best) return { item: best, group: best.group }
  let group: NavigationGroup | undefined
  let bestPrefix = -1
  for (const [prefix, key] of GROUP_ROUTE_PREFIXES) {
    if (
      (path === prefix || path.startsWith(`${prefix}/`)) &&
      prefix.length > bestPrefix
    ) {
      group = key
      bestPrefix = prefix.length
    }
  }
  return { group }
}

/**
 * Route-level capability gate: a page not reachable through the session's
 * permitted navigation is never rendered (redirected instead of surfacing a
 * raw API scope error). `/organiser` is checked by its own endpoints.
 */
export function navigationPathAllowed(path: string, can: CapabilityCheck): boolean {
  if (path === '/organiser' || path.startsWith('/organiser/')) return true
  if (
    path === '/no-access' ||
    path === '/settings' ||
    path === '/offline' ||
    path === '/notifications'
  )
    return true
  // A visible section's canonical hub route is always reachable, even when
  // the section is triggered by a narrower module (Finance via Event Finance,
  // Welfare via Celebrations). Prefix matching a register entry must not lock
  // the overview page out for those roles.
  const canonical = NAVIGATION_GROUPS.find((group) => group.to === path)
  if (canonical) return navigationGroupAllowed(canonical.key, can)
  const match = navigationMatchForPath(path)
  if (match.item) {
    if (!navigationItemAllowed(match.item, can)) return false
    return navigationGroupAllowed(match.item.group, can)
  }
  if (match.group) return navigationGroupAllowed(match.group, can)
  return true
}
