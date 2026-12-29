import { buildModules, type ModuleDef } from './admin-catalog'

/**
 * Module manager presets: one assignable custom role per module and access
 * level (read-only, write-only, read & write). The role is a normal Directus
 * custom role carrying only the collections the module needs, so the existing
 * RBAC gates and navigation stay the single source of truth.
 */
export const MODULE_EXTRA_COLLECTIONS: Record<string, string[]> = {
  dashboard: [
    'branches',
    'sunday_services',
    'events',
    'announcements',
    'tasks',
    'people',
  ],
  office: [
    'office_minutes',
    'minutes_attendees',
    'office_minute_events',
    'leave_balances',
    'leave_requests',
    'leave_request_events',
    'transfers',
    'transfer_events',
    'tasks',
    'task_events',
    'departments',
    'people',
    'branches',
  ],
  family: [
    'marriage_matters',
    'marriage_matter_events',
    'marriage_cases',
    'marriage_case_events',
    'marriage_case_forms',
    'funeral_cases',
    'people',
    'households',
  ],
  finance: [
    'branch_financial_records',
    'weca_returns',
    'weca_return_formulas',
    'event_expenses',
    'event_budgets',
    'expense_categories',
    'finance_account_codes',
  ],
  outreach: ['outreach_locations', 'outreach_location_secretaries', 'people', 'branches'],
  welfare: [
    'visitors',
    'visitor_follow_ups',
    'visitor_journey_stages',
    'visitor_journey_transitions',
    'celebrations',
    'celebration_events',
    'welfare_cases',
    'welfare_contributions',
    'welfare_case_events',
    'people',
    'households',
  ],
  worship: [
    'sunday_school_classes',
    'sunday_school_registers',
    'sunday_school_attendance',
    'sunday_school_enrolments',
    'branches',
    'departments',
    'attendance_sessions',
    'attendance_records',
    'attendance_sheets',
    'attendance_counts',
    'service_type_definitions',
    'blessings',
    'blessing_events',
    'blessing_recipients',
    'sunday_services',
    'service_assignments',
  ],
  people: ['people', 'people_departments', 'households', 'departments', 'branches'],
  youth: [
    'youth_profiles',
    'youth_profile_events',
    'youth_pocs',
    'youth_officers',
    'celebrations',
    'celebration_events',
    'campus_students',
    'coaching_programmes',
    'coaching_timetable',
    'coaching_facilitators',
    'coaching_students',
    'coaching_class_attendance',
    'coaching_progress',
    'exam_results',
    'coaching_resources',
    'coaching_feedback',
    'campus_financial_support',
  ],
  events: [
    'events',
    'event_registrations',
    'event_departments',
    'event_expenses',
    'event_devices',
    'event_budgets',
    'expense_categories',
    'finance_account_codes',
    'event_invites',
    'event_speakers',
    'event_resources',
    'event_feedback',
    'event_testimonies',
    'event_collaborators',
    'event_referrals',
    'attendance_sessions',
    'session_activities',
    'registration',
  ],
  communications: [
    'communications',
    'communication_recipients',
    'campaigns',
    'campaign_steps',
    'campaign_runs',
    'message_templates',
    'consent_records',
    'announcements',
    'announcement_events',
    'worker_claims',
  ],
  admin: ['people', 'worker_claims'],
}

export const MODULE_ACCESS_LEVELS = [
  { key: 'read', label: 'Read only', description: 'View records only.' },
  {
    key: 'write',
    label: 'Write only',
    description: 'Add and edit records, no list reads.',
  },
  {
    key: 'read_write',
    label: 'Read and write',
    description: 'View, add and edit records.',
  },
] as const

export type ModuleAccessLevel = (typeof MODULE_ACCESS_LEVELS)[number]['key']

export function moduleActions(level: ModuleAccessLevel): string[] {
  if (level === 'read') return ['read']
  if (level === 'write') return ['create', 'update']
  return ['read', 'create', 'update']
}

export function moduleCollections(module: ModuleDef): string[] {
  return [
    ...new Set([...module.collections, ...(MODULE_EXTRA_COLLECTIONS[module.key] ?? [])]),
  ].filter((name) => name !== 'directus_users' && name !== 'registration')
}

/**
 * Focused ministry presets that do not map 1:1 to a navigation group:
 * Ushers record weekly attendance sheets (including special programs) and
 * Welfare/Newcomers follow-up manages visitors without granting finance or
 * other modules. Module managers creates a scoped custom role per level.
 */
export const SERVICE_MODULE_PRESETS: ModuleDef[] = [
  {
    key: 'ushers_attendance',
    label: 'Ushers — weekly attendance & special programs',
    to: '/attendance/weekly',
    icon: 'i-lucide-clipboard-list',
    collections: [
      'attendance_sessions',
      'attendance_sheets',
      'attendance_records',
      'attendance_counts',
      'service_type_definitions',
      'branches',
      'people',
    ],
    roles: [],
  },
  {
    key: 'newcomers',
    label: 'Newcomers — welfare follow-up',
    to: '/visitors',
    icon: 'i-lucide-user-plus',
    collections: [
      'visitors',
      'visitor_follow_ups',
      'visitor_journey_stages',
      'visitor_journey_transitions',
      'people',
      'branches',
    ],
    roles: [],
  },
]

export function moduleManagerCatalog(): ModuleDef[] {
  return [
    ...buildModules().map((module) => ({
      ...module,
      collections: moduleCollections(module),
    })),
    ...SERVICE_MODULE_PRESETS,
  ]
}

export function moduleRoleName(moduleKey: string, level: ModuleAccessLevel): string {
  return `mm_${moduleKey}_${level}`.slice(0, 40)
}
