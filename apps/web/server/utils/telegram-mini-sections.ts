import type { CollectionName, PermissionAction } from '@afc/shared'
import {
  NAVIGATION,
  NAVIGATION_GROUPS,
  type NavigationGroup,
} from '../../utils/navigation'
import { can, canSection } from './portal'
import type { TelegramMiniAccess } from './telegram-mini-access'

/**
 * Telegram mini app dashboard catalog (board request Dec 2026).
 *
 * Sections group related pages (Youth, Usher, Church Office, Events, Worship,
 * Registration) and each tile opens one mini-app page or a portal page. The
 * catalog is data, so adding a new section or tile is a single entry here; the
 * server filters it against the linked user's role and permissions before
 * sending it to the client, so a tile a role cannot use is never rendered or
 * reachable.
 *
 * Dec 2026 follow-up: every web portal module (especially the new Youth
 * registers) is mirrored onto the dashboard as a menu tile that opens the
 * portal page, so newly added modules are visible in Telegram without
 * duplicating each full web screen in the mini app.
 */
export type MiniTabKey =
  | 'overview'
  | 'profile'
  | 'attendance'
  | 'sunday_school'
  | 'youth'
  | 'quarterly'
  | 'avs_weekly'
  | 'feedback'
  | 'coverage'
  | 'leave'
  | 'departments'
  | 'newcomers'
  | 'scanner'
  | 'attendee_updates'
  | 'attendee_resources'
  | 'attendee_scan'
  | 'coordinates'

export interface MiniTileDef {
  key: string
  label: string
  description: string
  icon: string
  tab: MiniTabKey
  /** Relative portal route opened when the tile is tapped. */
  to?: string
  /** Preselect this event when the tile opens the native badge scanner. */
  scannerEventId?: string
  allowed: (access: TelegramMiniAccess) => boolean
}

export interface MiniSectionDef {
  key: string
  label: string
  description: string
  icon: string
  tiles: readonly MiniTileDef[]
}

export interface MiniTile {
  key: string
  label: string
  description: string
  icon: string
  tab: MiniTabKey
  to?: string
  scannerEventId?: string
}

export interface MiniSection {
  key: string
  label: string
  description: string
  icon: string
  tiles: MiniTile[]
}

const YOUTH_REQUIRES: readonly [CollectionName, PermissionAction] = [
  'youth_profiles',
  'read',
]

/**
 * Youth module menu (Secretariat, Academics, Initiatives and Campus) — each
 * tile opens the corresponding portal page. The web navigation items are
 * merged in too, so future Youth modules appear automatically.
 */
const YOUTH_MODULE_LINKS: ReadonlyArray<{
  key: string
  label: string
  to: string
  icon: string
  requires?: readonly [CollectionName, PermissionAction]
}> = [
  {
    key: 'youth_dashboard',
    label: 'Youth Dashboard',
    to: '/youth/dashboard',
    icon: 'i-lucide-layout-dashboard',
  },
  {
    key: 'youth_profiles',
    label: 'Youth Profiles',
    to: '/youth',
    icon: 'i-lucide-users',
  },
  {
    key: 'youth_officers',
    label: 'Youth Officers',
    to: '/youth/trackers/officers',
    icon: 'i-lucide-user-cog',
  },
  {
    key: 'youth_purse',
    label: 'Youth Purse',
    to: '/youth/purse',
    icon: 'i-lucide-wallet',
  },
  {
    key: 'youth_monthly_reports',
    label: 'Monthly Reports',
    to: '/youth/monthly-reports',
    icon: 'i-lucide-clipboard-list',
  },
  {
    key: 'youth_special_programs',
    label: 'Special Programs',
    to: '/youth/special-programs',
    icon: 'i-lucide-party-popper',
  },
  {
    key: 'youth_documents',
    label: 'Youth Documents',
    to: '/youth/documents',
    icon: 'i-lucide-folder-open',
    requires: ['branches', 'read'],
  },
  {
    key: 'youth_secondary',
    label: 'Candidate Pipeline',
    to: '/youth/trackers/secondary',
    icon: 'i-lucide-school',
  },
  {
    key: 'youth_exams',
    label: 'Exams (WAEC/UTME)',
    to: '/youth/trackers/exams',
    icon: 'i-lucide-file-check',
  },
  {
    key: 'youth_school_leavers',
    label: 'School Leavers',
    to: '/youth/trackers/school-leavers',
    icon: 'i-lucide-door-open',
  },
  {
    key: 'youth_pocs',
    label: 'POCs',
    to: '/youth/trackers/pocs',
    icon: 'i-lucide-contact',
  },
  {
    key: 'youth_admissions',
    label: 'Admissions',
    to: '/youth/trackers/admissions',
    icon: 'i-lucide-clipboard-check',
  },
  {
    key: 'youth_checklists',
    label: 'Candidate Checklists',
    to: '/youth/trackers/checklists',
    icon: 'i-lucide-list-checks',
  },
  {
    key: 'youth_undergraduate',
    label: 'Higher Education',
    to: '/youth/trackers/undergraduate',
    icon: 'i-lucide-graduation-cap',
  },
  {
    key: 'youth_corps',
    label: 'Corps Member',
    to: '/youth/trackers/corps-member',
    icon: 'i-lucide-badge-check',
  },
  {
    key: 'youth_graduates',
    label: 'Graduates',
    to: '/youth/trackers/graduates',
    icon: 'i-lucide-award',
  },
  {
    key: 'youth_academic_reports',
    label: 'Academic Reports',
    to: '/youth/trackers/reports',
    icon: 'i-lucide-chart-column',
  },
  {
    key: 'youth_digital_skills',
    label: 'Digital Skills',
    to: '/youth/digital-skills',
    icon: 'i-lucide-laptop',
  },
  {
    key: 'youth_mindshift',
    label: 'MINDShift',
    to: '/youth/mindshift',
    icon: 'i-lucide-calendar-heart',
  },
  {
    key: 'youth_book_club',
    label: 'Book Club',
    to: '/youth/book-club',
    icon: 'i-lucide-book-open',
  },
  {
    key: 'youth_campus_forum',
    label: 'Campus Forum',
    to: '/youth/campus-forum',
    icon: 'i-lucide-presentation',
  },
  {
    key: 'youth_careers',
    label: 'Careers & Entrepreneurship',
    to: '/youth/careers',
    icon: 'i-lucide-briefcase',
  },
  {
    key: 'campus_coaching',
    label: 'Coaching',
    to: '/youth/trackers/coaching',
    icon: 'i-lucide-graduation-cap',
  },
  {
    key: 'campus_students',
    label: 'Campus Students',
    to: '/campus/students',
    icon: 'i-lucide-graduation-cap',
  },
  {
    key: 'campus_attendance',
    label: 'Campus Attendance',
    to: '/campus/attendance',
    icon: 'i-lucide-clipboard-check',
  },
  {
    key: 'campus_results',
    label: 'Campus Results',
    to: '/campus/results',
    icon: 'i-lucide-chart-column',
  },
  {
    key: 'campus_progress',
    label: 'Campus Progress',
    to: '/campus/progress',
    icon: 'i-lucide-trending-up',
  },
  {
    key: 'campus_timetable',
    label: 'Campus Timetable',
    to: '/campus/timetable',
    icon: 'i-lucide-calendar-days',
  },
]

function portalTile(
  access: TelegramMiniAccess,
  item: {
    key?: string
    label: string
    to: string
    icon: string
    requires?: readonly [CollectionName, PermissionAction]
  },
): MiniTileDef | null {
  const requires = item.requires ?? YOUTH_REQUIRES
  if (!can(access.scope, requires[0], requires[1])) return null
  return {
    key: item.key ?? `portal:${item.to}`,
    label: item.label,
    description: `Open ${item.label} inside Telegram`,
    icon: item.icon,
    tab: 'overview',
    to: item.to,
    allowed: () => true,
  }
}

function youthBlockedForPastor(access: TelegramMiniAccess): boolean {
  return access.leaderLevel === 'branch' || access.leaderLevel === 'zone'
}

function youthPortalTiles(access: TelegramMiniAccess): MiniTileDef[] {
  if (youthBlockedForPastor(access)) return []
  const configured = new Set(access.youthModuleKeys ?? [])
  // Youth officers only receive the modules explicitly configured for their
  // youth role (zero by default). Shared collection grants such as
  // youth_profiles:read must not re-open every Youth tile.
  if (access.isYouthOfficer) {
    return YOUTH_MODULE_LINKS.filter((item) => configured.has(item.key)).map((item) => ({
      key: item.key,
      label: item.label,
      description: `Open ${item.label} inside Telegram`,
      icon: item.icon,
      tab: 'overview',
      to: item.to,
      allowed: () => true,
    }))
  }
  const memberOnlyAccount =
    !access.isPastorLeader &&
    (access.roles.length === 0 ||
      access.roles.every((role) => role === 'none' || role === 'member'))
  // Shared lookup grants (branches:read) must not conjure Youth tiles for a
  // member-only secretary/usher account with no youth role.
  if (memberOnlyAccount) return []
  const tiles: MiniTileDef[] = []
  const seen = new Set<string>()
  for (const item of YOUTH_MODULE_LINKS) {
    if (configured.has(item.key)) {
      tiles.push({
        key: item.key,
        label: item.label,
        description: `Open ${item.label} inside Telegram`,
        icon: item.icon,
        tab: 'overview',
        to: item.to,
        allowed: () => true,
      })
      seen.add(item.to)
      continue
    }
    const tile = portalTile(access, item)
    if (tile) {
      tiles.push(tile)
      seen.add(item.to)
    }
  }
  // Future Youth navigation entries appear automatically for staff accounts
  // (same permission gate as the web sidebar) without duplicating paths.
  for (const item of NAVIGATION) {
    if (item.group !== 'youth' || item.inSidebar === false || seen.has(item.to)) continue
    const tile = portalTile(access, {
      key: `portal:${item.to}`,
      label: item.label,
      to: item.to,
      icon: item.icon,
      requires: item.requires,
    })
    if (tile) {
      tiles.push(tile)
      seen.add(item.to)
    }
  }
  return tiles
}

/**
 * Hidden web sidebar entries that still deserve a direct Telegram tile.
 * Board decision Jan 2027: Office registers and Communications workflows are
 * reachable from their hub on the web, but field/staff users asked for direct
 * Telegram tiles for them. Every other `inSidebar: false` entry stays hidden
 * to avoid duplicate navigation (legacy finance redirects, Leave, etc.).
 */
const TELEGRAM_HIDDEN_PORTAL_PATHS: Partial<
  Record<NavigationGroup, ReadonlySet<string>>
> = {
  office: new Set(['/minutes', '/marriage', '/funerals', '/transfers', '/tasks']),
  admin: new Set(['/communications/new', '/communications/chains', '/campaigns']),
}

function webPortalSectionTiles(
  access: TelegramMiniAccess,
  group: NavigationGroup,
): MiniTileDef[] {
  if (group === 'youth') return youthPortalTiles(access)
  const hiddenAllowed = TELEGRAM_HIDDEN_PORTAL_PATHS[group] ?? new Set<string>()
  const tiles: MiniTileDef[] = []
  for (const item of NAVIGATION) {
    if (item.group !== group) continue
    if (item.inSidebar === false && !hiddenAllowed.has(item.to)) continue
    const tile = portalTile(access, {
      key: `portal:${item.to}`,
      label: item.label,
      to: item.to,
      icon: item.icon,
      requires: item.requires,
    })
    if (tile) tiles.push(tile)
  }
  return tiles
}

export const MINI_SECTION_DEFS: readonly MiniSectionDef[] = [
  {
    key: 'profile',
    label: 'Profile',
    description: 'Branch, zone and area progress profile',
    icon: 'i-lucide-landmark',
    tiles: [
      {
        key: 'profile',
        label: 'My church profile',
        description: 'View the branch, zone or area progress report',
        icon: 'i-lucide-landmark',
        tab: 'profile',
        allowed: (access) => access.canViewProfile,
      },
    ],
  },
  {
    key: 'pastor-departments',
    label: 'Departments & Groups',
    description: 'Departments and groups in your branch',
    icon: 'i-lucide-network',
    tiles: [
      {
        key: 'pastor_departments',
        label: 'Departments & Groups',
        description: 'View departments and groups in your branch',
        icon: 'i-lucide-network',
        tab: 'departments',
        allowed: (access) => access.canViewBranchDepartments,
      },
    ],
  },
  {
    key: 'youth',
    label: 'Youth',
    description: 'Youth reports, coverage and all youth modules',
    icon: 'i-lucide-sparkles',
    tiles: [
      {
        key: 'youth_report',
        label: 'Youth Report',
        description: 'Submit the monthly youth report',
        icon: 'i-lucide-clipboard-list',
        tab: 'youth',
        allowed: (access) =>
          access.canSubmitYouthReport &&
          !youthBlockedForPastor(access) &&
          (!access.isYouthOfficer ||
            (access.youthModuleKeys ?? []).includes('youth_monthly_reports')),
      },
      {
        key: 'youth_coverage',
        label: 'Coverage',
        description: 'Youth officer coverage by branch',
        icon: 'i-lucide-shield-check',
        tab: 'coverage',
        allowed: (access) =>
          access.canViewCoverage &&
          !youthBlockedForPastor(access) &&
          (!access.isYouthOfficer ||
            (access.youthModuleKeys ?? []).includes('youth_officers')),
      },
    ],
  },
  {
    key: 'usher',
    label: 'Usher',
    description: 'Attendance capture and newcomer care',
    icon: 'i-lucide-user-check',
    tiles: [
      {
        key: 'attendance',
        label: 'Attendance',
        description: 'Record service attendance',
        icon: 'i-lucide-chart-column',
        tab: 'attendance',
        allowed: (access) => access.canSubmitAttendance,
      },
      {
        key: 'newcomers',
        label: 'Newcomers',
        description: 'Capture and follow up newcomers',
        icon: 'i-lucide-user-plus',
        tab: 'newcomers',
        allowed: (access) => access.canManageNewcomers,
      },
    ],
  },
  {
    key: 'avs',
    label: 'AVS & Outreach',
    description: 'Weekly school visitation reports',
    icon: 'i-lucide-map',
    tiles: [
      {
        key: 'avs_weekly',
        label: 'AVS Weekly Report',
        description: 'Fill the weekly school visitation report',
        icon: 'i-lucide-clipboard-check',
        tab: 'avs_weekly',
        allowed: (access) => access.canSubmitAvsWeekly,
      },
      {
        key: 'coordinates',
        label: 'Set coordinates',
        description:
          'Use phone location for missing churches, Bible Study Centres, schools and households',
        icon: 'i-lucide-map-pin',
        tab: 'coordinates',
        allowed: (access) => access.canSetCoordinates,
      },
    ],
  },
  {
    key: 'office',
    label: 'Church Office',
    description: 'Quarterly reports, office returns and office modules',
    icon: 'i-lucide-briefcase',
    tiles: [
      {
        key: 'quarterly',
        label: 'Quarterly Report',
        description: 'Submit the church quarterly report',
        icon: 'i-lucide-clipboard-check',
        tab: 'quarterly',
        allowed: (access) => access.canSubmitQuarterlyReport,
      },
      {
        key: 'leave',
        label: 'Leave',
        description: 'File and approve Pastor leave requests',
        icon: 'i-lucide-calendar-range',
        tab: 'leave',
        allowed: (access) => access.canViewLeave,
      },
    ],
  },
  {
    key: 'events',
    label: 'Events',
    description: 'Event feedback and programme modules',
    icon: 'i-lucide-calendar-days',
    tiles: [
      {
        key: 'feedback',
        label: 'Feedback',
        description: 'Send event feedback',
        icon: 'i-lucide-message-square',
        tab: 'feedback',
        allowed: (access) => access.canSubmitFeedback,
      },
    ],
  },
  {
    key: 'worship',
    label: 'Worship',
    description: 'Sunday School, worship registers and worship modules',
    icon: 'i-lucide-church',
    tiles: [
      {
        key: 'sunday_school',
        label: 'Sunday School',
        description: 'Mark the register, create a class or enrol students',
        icon: 'i-lucide-book-open',
        tab: 'sunday_school',
        allowed: (access) =>
          access.canSubmitSundaySchool ||
          access.canCreateSundaySchoolClass ||
          access.canEnrolSundaySchool,
      },
    ],
  },
  {
    key: 'registration',
    label: 'Registration',
    description: 'Badge scanner check-in',
    icon: 'i-lucide-scan-qr-code',
    tiles: [
      {
        key: 'badge_scanner',
        label: 'Badge scanner',
        description: 'Scan badges and check in attendees',
        icon: 'i-lucide-qr-code',
        tab: 'scanner',
        allowed: (access) => access.canScanBadges,
      },
    ],
  },
]

const SECTION_WEB_GROUP: Partial<Record<string, NavigationGroup>> = {
  youth: 'youth',
  office: 'office',
  events: 'events',
  worship: 'sunday_school',
  // AVS & Outreach are one module: merge the outreach portal group into the
  // native AVS section instead of rendering a second "Outreach modules" group.
  avs: 'outreach',
}

const ORGANISER_TILE_DEFS: ReadonlyArray<{
  area: string
  label: string
  description: string
  icon: string
  tab:
    | 'overview'
    | 'schedule'
    | 'speakers'
    | 'resources'
    | 'budget'
    | 'registration'
    | 'announcements'
}> = [
  {
    area: 'details',
    label: 'Programme details',
    description: 'Open programme details',
    icon: 'i-lucide-info',
    tab: 'overview',
  },
  {
    area: 'schedule',
    label: 'Schedule & sessions',
    description: 'Open schedule and sessions',
    icon: 'i-lucide-calendar-days',
    tab: 'schedule',
  },
  {
    area: 'speakers',
    label: 'Speakers',
    description: 'Open speaker bookings',
    icon: 'i-lucide-mic',
    tab: 'speakers',
  },
  {
    area: 'resources',
    label: 'Resources',
    description: 'Open programme resources',
    icon: 'i-lucide-folder-open',
    tab: 'resources',
  },
  {
    area: 'budget',
    label: 'Budget & expenses',
    description: 'Open budget, expenses and income',
    icon: 'i-lucide-wallet',
    tab: 'budget',
  },
  {
    area: 'registration',
    label: 'Registrations & check-in',
    description: 'Open registrations and check-in',
    icon: 'i-lucide-clipboard-list',
    tab: 'registration',
  },
  {
    area: 'announcements',
    label: 'Announcements',
    description: 'Post live updates for attendees',
    icon: 'i-lucide-megaphone',
    tab: 'announcements',
  },
]

/** One Telegram section per organiser event with a tile per granted area. */
function organiserEventSections(access: TelegramMiniAccess): MiniSection[] {
  const sections: MiniSection[] = []
  for (const event of access.organiserEvents ?? []) {
    const readOnly = new Set(event.readOnlyAreas ?? [])
    const granted = ORGANISER_TILE_DEFS.filter((entry) =>
      event.areas.includes(entry.area),
    )
    if (granted.length === 0) continue
    const tiles: MiniTile[] = granted.map((entry) => {
      const ro = readOnly.has(entry.area)
      return {
        key: `organiser:${event.id}:${entry.area}`,
        label: `${entry.label}${ro ? ' · read only' : ''}`,
        description: ro ? `${entry.description} (read only)` : entry.description,
        icon: entry.icon,
        tab: 'overview',
        to: `/organiser/events/${event.id}?tab=${entry.tab}`,
      }
    })
    tiles.push({
      key: `organiser:${event.id}:feedback`,
      label: 'Feedback',
      description: 'View and manage event feedback',
      icon: 'i-lucide-message-square-heart',
      tab: 'overview',
      to: `/organiser/events/${event.id}?tab=feedback`,
    })
    if (access.organiserRegistrationEventIds.includes(event.id)) {
      tiles.push({
        key: `organiser:${event.id}:scanner`,
        label: 'Badge scanner',
        description: 'Scan badges and check in attendees',
        icon: 'i-lucide-qr-code',
        tab: 'scanner',
        scannerEventId: event.id,
      })
    }
    const areaNames = granted.map((entry) => entry.label).join(', ')
    sections.push({
      key: `organiser-${event.id}`,
      label: event.title || 'Event organiser',
      description: `Organiser workspace · ${areaNames}`,
      icon: 'i-lucide-calendar-check',
      tiles,
    })
  }
  return sections
}

const DEPARTMENT_MODULE_TILES: ReadonlyArray<{
  key: string
  label: string
  icon: string
}> = [
  { key: 'overview', label: 'Overview', icon: 'i-lucide-layout-dashboard' },
  { key: 'members', label: 'Members', icon: 'i-lucide-users' },
  { key: 'celebrations', label: 'Celebrations', icon: 'i-lucide-party-popper' },
  { key: 'announcements', label: 'Announcements', icon: 'i-lucide-megaphone' },
  { key: 'purse', label: 'Purse', icon: 'i-lucide-wallet' },
  { key: 'guides', label: 'Guides', icon: 'i-lucide-book-open' },
]

function departmentModuleSections(access: TelegramMiniAccess): MiniSection[] {
  const sections: MiniSection[] = []
  for (const assignment of access.departmentAssignments ?? []) {
    const granted = DEPARTMENT_MODULE_TILES.filter((entry) =>
      assignment.modules.includes(entry.key),
    )
    if (granted.length === 0) continue
    const tiles: MiniTile[] = granted.map((entry) => ({
      key: `department:${assignment.id}:${entry.key}`,
      label: entry.label,
      description: `Open ${assignment.name} ${entry.label} inside Telegram`,
      icon: entry.icon,
      tab: 'overview',
      to: `/departments/${assignment.id}?tab=${entry.key}`,
    }))
    sections.push({
      key: `department-${assignment.id}`,
      label: assignment.name,
      description: `${assignment.kind === 'group' ? 'Group' : 'Department'} · ${assignment.roleLabel} · ${granted.map((entry) => entry.label).join(', ')}`,
      icon: assignment.kind === 'group' ? 'i-lucide-users' : 'i-lucide-building-2',
      tiles,
    })
  }
  return sections
}

function toPublicTile(tile: MiniTileDef): MiniTile {
  return {
    key: tile.key,
    label: tile.label,
    description: tile.description,
    icon: tile.icon,
    tab: tile.tab,
    ...(tile.to ? { to: tile.to } : {}),
    ...(tile.scannerEventId ? { scannerEventId: tile.scannerEventId } : {}),
  }
}

/** Attendee area: updates, public resources, badge contact scan and feedback. */
function attendeeEventSection(access: TelegramMiniAccess): MiniSection | null {
  const events = access.attendeeEvents ?? []
  if (events.length === 0) return null
  const tiles: MiniTile[] = [
    {
      key: 'attendee_updates',
      label: 'Live updates',
      description: 'Announcements and schedule for your event',
      icon: 'i-lucide-megaphone',
      tab: 'attendee_updates',
    },
    {
      key: 'attendee_resources',
      label: 'Resources',
      description: 'Public resources for your event',
      icon: 'i-lucide-folder-open',
      tab: 'attendee_resources',
    },
    {
      key: 'attendee_scan',
      label: 'Scan contact',
      description: 'Scan a participant badge and save their contact',
      icon: 'i-lucide-contact',
      tab: 'attendee_scan',
    },
    {
      key: 'attendee_feedback',
      label: 'Event feedback',
      description: 'Send feedback for your event',
      icon: 'i-lucide-message-square',
      tab: 'feedback',
    },
  ]
  const eventNames = events
    .slice(0, 2)
    .map((entry) => entry.title)
    .join(', ')
  const moreCount = Math.max(0, events.length - 2)
  const eventSummary = `${eventNames}${moreCount > 0 ? ` +${moreCount} more` : ''}`
  return {
    key: 'attendee',
    label: 'Attendee access',
    description: `Only for events you are registered to attend · ${eventSummary}`,
    icon: 'i-lucide-ticket',
    tiles,
  }
}

export function buildMiniSections(access: TelegramMiniAccess): MiniSection[] {
  const sections: MiniSection[] = []
  const organiserSections = organiserEventSections(access)
  const organiserHasScanner = organiserSections.some((section) =>
    section.tiles.some((tile) => tile.tab === 'scanner'),
  )
  const memberOnlyAccount =
    !access.isPastorLeader &&
    (access.roles.length === 0 ||
      access.roles.every((role) => role === 'none' || role === 'member'))
  for (const section of MINI_SECTION_DEFS) {
    // Member / No Access accounts only get their configured Youth modules,
    // badge scanner registration, and their assigned organiser/department
    // sections. Shared collection grants (e.g. branches:read from Youth
    // Documents) must not conjure staff Office/Worship/Events/People menus.
    if (
      memberOnlyAccount &&
      section.key !== 'registration' &&
      section.key !== 'youth' &&
      section.key !== 'avs' &&
      section.key !== 'usher'
    )
      continue
    if (
      section.key === 'registration' &&
      organiserHasScanner &&
      !access.staffScanBadges
    ) {
      continue
    }
    const sectionAllowed = canSection(access.scope, section.key)
    const mobileTiles = section.tiles
      .filter((tile) => tile.allowed(access))
      .map(toPublicTile)
    if (!sectionAllowed) continue
    const webGroup = SECTION_WEB_GROUP[section.key]
    const portalTiles =
      sectionAllowed && webGroup
        ? webPortalSectionTiles(access, webGroup).map(toPublicTile)
        : []
    const existingPaths = new Set(mobileTiles.map((tile) => tile.to).filter(Boolean))
    const tiles = [
      ...mobileTiles,
      ...portalTiles.filter((tile) => !tile.to || !existingPaths.has(tile.to)),
    ]
    if (tiles.length === 0) continue
    sections.push({
      key: section.key,
      label: section.label,
      description: section.description,
      icon: section.icon,
      tiles,
    })
  }

  const attendeeSectionDef = attendeeEventSection(access)
  if (attendeeSectionDef) sections.unshift(attendeeSectionDef)

  // Event organisers get their assigned programme areas as Telegram tiles
  // (details/schedule/speakers/resources/budget/registration/announcements),
  // opening the organiser workspace inside the mini app at the requested tab.
  // Badge scanner for writable registration is a tile inside that event
  // section.
  if (organiserSections.length > 0) sections.push(...organiserSections)
  const departmentSections = departmentModuleSections(access)
  if (departmentSections.length > 0) sections.push(...departmentSections)

  // A linked member / No Access account has no staff modules; it only ever
  // receives the badge scanner (when writable registration), positional Youth
  // modules and the Finance/Reports portal menus when a positional appointment
  // grants those module reads (treasurer, pastor, secretary).
  if (memberOnlyAccount) {
    const financeGroup = NAVIGATION_GROUPS.find((group) => group.key === 'finance')
    const financeTiles = webPortalSectionTiles(access, 'finance').map(toPublicTile)
    if (financeGroup && financeTiles.length > 0) {
      sections.push({
        key: 'portal-finance',
        label: `${financeGroup.label} modules`,
        description: `${financeGroup.label} portal pages`,
        icon: financeGroup.icon,
        tiles: financeTiles,
      })
    }
    const reportsGroup = NAVIGATION_GROUPS.find((group) => group.key === 'reports')
    const reportsTiles = webPortalSectionTiles(access, 'reports').map(toPublicTile)
    if (reportsGroup && reportsTiles.length > 0) {
      sections.push({
        key: 'portal-reports',
        label: `${reportsGroup.label} modules`,
        description: `${reportsGroup.label} portal pages and downloads`,
        icon: reportsGroup.icon,
        tiles: reportsTiles,
      })
    }
    return sections
  }

  // Any remaining web navigation group (finance, welfare, people, etc.)
  // becomes its own collapsible menu section so new modules added anywhere
  // in the portal are visible on the Telegram dashboard.
  const alreadyMapped = new Set<string>(
    Object.values(SECTION_WEB_GROUP).filter((value): value is NavigationGroup =>
      Boolean(value),
    ),
  )
  for (const group of NAVIGATION_GROUPS) {
    if (alreadyMapped.has(group.key)) continue
    // Pastors get the native read-only branch departments list instead of the
    // portal departments page (which also needs a linked portal login/profile).
    if (group.key === 'departments' && access.canViewBranchDepartments) continue
    // A shared lookup grant (e.g. branches:read for branch labels) must not
    // conjure a menu group on its own; some real module entry must trigger it.
    const hasTrigger = NAVIGATION.some(
      (item) =>
        item.group === group.key &&
        item.groupTrigger !== false &&
        can(access.scope, item.requires[0], item.requires[1]),
    )
    if (!hasTrigger) continue
    const tiles = webPortalSectionTiles(access, group.key).map(toPublicTile)
    if (tiles.length === 0) continue
    sections.push({
      key: `portal-${group.key}`,
      label: `${group.label} modules`,
      description: `${group.label} portal pages`,
      icon: group.icon,
      tiles,
    })
  }
  return sections
}
