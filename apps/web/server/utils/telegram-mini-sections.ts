import { canSection } from './portal'
import type { TelegramMiniAccess } from './telegram-mini-access'

/**
 * Telegram mini app dashboard catalog (board request Dec 2026).
 *
 * Sections group related pages (Youth, Usher, Church Office, Events, Worship,
 * Registration) and each tile opens one mini-app page. The catalog is data,
 * so adding a new section or tile is a single entry here; the server filters
 * it against the linked user's role and permissions before sending it to the
 * client, so a tile a role cannot use is never rendered or reachable.
 */
export type MiniTabKey =
  | 'profile'
  | 'attendance'
  | 'sunday_school'
  | 'youth'
  | 'quarterly'
  | 'feedback'
  | 'coverage'
  | 'newcomers'
  | 'scanner'

export interface MiniTileDef {
  key: string
  label: string
  description: string
  icon: string
  tab: MiniTabKey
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
}

export interface MiniSection {
  key: string
  label: string
  description: string
  icon: string
  tiles: MiniTile[]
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
    key: 'youth',
    label: 'Youth',
    description: 'Youth report and officer coverage',
    icon: 'i-lucide-sparkles',
    tiles: [
      {
        key: 'youth_report',
        label: 'Youth Report',
        description: 'Submit the monthly youth report',
        icon: 'i-lucide-clipboard-list',
        tab: 'youth',
        allowed: (access) => access.canSubmitYouthReport,
      },
      {
        key: 'youth_coverage',
        label: 'Coverage',
        description: 'Youth officer coverage by branch',
        icon: 'i-lucide-shield-check',
        tab: 'coverage',
        allowed: (access) => access.canViewCoverage,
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
    key: 'office',
    label: 'Church Office',
    description: 'Quarterly reports and office returns',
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
    ],
  },
  {
    key: 'events',
    label: 'Events',
    description: 'Event feedback',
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
    description: 'Sunday School and worship registers',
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

export function buildMiniSections(access: TelegramMiniAccess): MiniSection[] {
  const sections: MiniSection[] = []
  for (const section of MINI_SECTION_DEFS) {
    const sectionAllowed = canSection(access.scope, section.key)
    const tiles = section.tiles
      .filter((tile) => tile.allowed(access))
      .map((tile) => ({
        key: tile.key,
        label: tile.label,
        description: tile.description,
        icon: tile.icon,
        tab: tile.tab,
      }))
    if (!sectionAllowed) {
      // Linked pastor-leaders may open Sunday School even when the default
      // Worship section would otherwise be hidden for their role.
      if (!(section.key === 'worship' && tiles.length > 0)) continue
    }
    if (tiles.length === 0) continue
    sections.push({
      key: section.key,
      label: section.label,
      description: section.description,
      icon: section.icon,
      tiles,
    })
  }
  return sections
}
