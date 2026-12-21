/**
 * Group-level access sections (board request Dec 2026).
 *
 * A section gate is an extra layer on top of the collection/action matrix:
 * when a role is denied a section, every collection listed here is refused
 * for that role even if the matrix still grants it. The same keys drive the
 * admin Roles & permissions section toggles and the Telegram mini app
 * dashboard groups. Collections are listed by their canonical wire names so
 * this module stays dependency-free and safe to import from both sides.
 */
export interface AccessSectionDef {
  key: string
  label: string
  icon: string
  description: string
  collections: readonly string[]
}

export const ACCESS_SECTIONS: readonly AccessSectionDef[] = [
  {
    key: 'youth',
    label: 'Youth',
    icon: 'i-lucide-sparkles',
    description:
      'Youth profiles, officers, POCs, trackers, campus records and youth celebrations.',
    collections: [
      'youth_profiles',
      'youth_profile_events',
      'youth_pocs',
      'youth_officers',
      'celebrations',
      'celebration_events',
      'campus_students',
      'exam_results',
      'coaching_programmes',
      'coaching_timetable',
      'coaching_facilitators',
      'coaching_students',
      'coaching_class_attendance',
      'coaching_progress',
      'coaching_resources',
      'coaching_feedback',
      'campus_financial_support',
      'nysc_status_transitions',
    ],
  },
  {
    key: 'usher',
    label: 'Usher',
    icon: 'i-lucide-user-check',
    description: 'Attendance capture and newcomer follow-up.',
    collections: [
      'attendance_sessions',
      'attendance_sheets',
      'attendance_records',
      'attendance_counts',
      'visitors',
      'visitor_follow_ups',
      'visitor_journey_transitions',
      'visitor_journey_stages',
    ],
  },
  {
    key: 'office',
    label: 'Church Office',
    icon: 'i-lucide-briefcase',
    description: 'Minutes, leave, tasks, workflows and transfers.',
    collections: [
      'office_minutes',
      'minutes_attendees',
      'office_minute_events',
      'leave_balances',
      'leave_requests',
      'leave_request_events',
      'tasks',
      'task_events',
      'transfers',
      'transfer_events',
    ],
  },
  {
    key: 'events',
    label: 'Events',
    icon: 'i-lucide-calendar-days',
    description: 'Programmes, feedback, speakers, resources, budgets and event settings.',
    collections: [
      'events',
      'event_feedback',
      'event_invites',
      'event_collaborators',
      'event_departments',
      'event_testimonies',
      'event_referrals',
      'event_devices',
      'event_speakers',
      'event_resources',
      'event_expenses',
      'event_budgets',
      'custom_forms',
    ],
  },
  {
    key: 'worship',
    label: 'Worship',
    icon: 'i-lucide-church',
    description: 'Sunday School, services, attendance and blessings.',
    collections: [
      'sunday_school_classes',
      'sunday_school_registers',
      'sunday_school_enrolments',
      'sunday_school_attendance',
      'sunday_services',
      'service_assignments',
      'blessings',
      'blessing_events',
      'blessing_recipients',
      'attendance_sessions',
      'attendance_sheets',
      'attendance_records',
      'attendance_counts',
    ],
  },
  {
    key: 'registration',
    label: 'Registration',
    icon: 'i-lucide-scan-qr-code',
    description: 'Event registration check-in and badge scanning.',
    collections: ['event_registrations', 'event_devices'],
  },
  {
    key: 'profile',
    label: 'Profile',
    icon: 'i-lucide-landmark',
    description: 'Branch, zone and area progress profiles.',
    collections: [],
  },
]

export const ACCESS_SECTION_KEYS = ACCESS_SECTIONS.map((section) => section.key)

export function accessSection(key: string): AccessSectionDef | undefined {
  return ACCESS_SECTIONS.find((section) => section.key === key)
}

/** Section keys whose collection gate includes this collection. */
export function sectionsForCollection(collection: string): string[] {
  return ACCESS_SECTIONS.filter((section) =>
    section.collections.includes(collection),
  ).map((section) => section.key)
}
