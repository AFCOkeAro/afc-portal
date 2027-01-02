import type { H3Event } from 'h3'
import type { Grant, PermissionAction } from '@afc/shared'
import { directusFetch } from './directus'

/**
 * Positional role module access (Dec 2026).
 *
 * Unlike event organiser areas (per person + event), these grants are keyed
 * by role only: youth roles (Youth Leader, Secretary, C&E, POCs), department
 * workspace roles, and group workspace roles. Admin selects the modules per
 * role in Admin → Role modules; the selected modules drive both the Telegram
 * dashboard tiles and the member account's scoped portal API access.
 */

export type PositionScopeKind =
  'youth' | 'department' | 'group' | 'outreach' | 'treasurer' | 'usher' | 'ministry'

export const POSITION_SCOPE_KINDS: readonly PositionScopeKind[] = [
  'youth',
  'department',
  'group',
  'outreach',
  'treasurer',
  'usher',
  'ministry',
]

export interface PositionModuleDef {
  key: string
  label: string
  description: string
  icon: string
  grants: Array<{ collection: Grant['collection']; action: PermissionAction }>
}

export interface PositionRoleDef {
  key: string
  label: string
  description: string
  custom?: boolean
}

const g = (collection: string, action: PermissionAction) => ({
  collection: collection as Grant['collection'],
  action,
})

const youthModule = (
  key: string,
  label: string,
  description: string,
  icon: string,
  grants: PositionModuleDef['grants'],
): PositionModuleDef => ({ key, label, description, icon, grants })

const yReadWrite = [
  g('youth_profiles', 'read'),
  g('youth_profiles', 'create'),
  g('youth_profiles', 'update'),
]

export const YOUTH_POSITION_MODULES: PositionModuleDef[] = [
  youthModule(
    'youth_dashboard',
    'Youth Dashboard',
    'Youth overview dashboard',
    'i-lucide-layout-dashboard',
    [
      g('youth_profiles', 'read'),
      g('youth_officers', 'read'),
      g('youth_pocs', 'read'),
      g('exam_results', 'read'),
      g('campus_students', 'read'),
    ],
  ),
  youthModule(
    'youth_profiles',
    'Youth Profiles',
    'Youth profiles and records',
    'i-lucide-users',
    [...yReadWrite, g('people', 'read')],
  ),
  youthModule(
    'youth_officers',
    'Youth Officers',
    'Youth officers and coverage',
    'i-lucide-user-cog',
    [
      g('youth_officers', 'read'),
      g('youth_officers', 'create'),
      g('youth_officers', 'update'),
      g('youth_officers', 'delete'),
      g('youth_profiles', 'read'),
      g('people', 'read'),
    ],
  ),
  youthModule(
    'youth_purse',
    'Youth Purse',
    'Youth purse accounts and transactions',
    'i-lucide-wallet',
    yReadWrite,
  ),
  youthModule(
    'youth_monthly_reports',
    'Monthly Reports',
    'Youth monthly reports',
    'i-lucide-clipboard-list',
    yReadWrite,
  ),
  youthModule(
    'youth_special_programs',
    'Special Programs',
    'Youth special programmes',
    'i-lucide-party-popper',
    yReadWrite,
  ),
  youthModule(
    'youth_documents',
    'Youth Documents',
    'Youth document library',
    'i-lucide-folder-open',
    [g('branches', 'read')],
  ),
  youthModule(
    'youth_secondary',
    'Candidate Pipeline',
    'Secondary school candidate pipeline',
    'i-lucide-school',
    [
      g('youth_profiles', 'read'),
      g('youth_profiles', 'update'),
      g('exam_results', 'read'),
    ],
  ),
  youthModule(
    'youth_exams',
    'Exams (WAEC/UTME)',
    'Exam results tracker',
    'i-lucide-file-check',
    [
      g('exam_results', 'read'),
      g('exam_results', 'create'),
      g('exam_results', 'update'),
      g('youth_profiles', 'read'),
      g('people', 'read'),
    ],
  ),
  youthModule(
    'youth_school_leavers',
    'School Leavers',
    'School leavers tracker',
    'i-lucide-door-open',
    [g('people', 'read'), g('youth_profiles', 'read'), g('exam_results', 'read')],
  ),
  youthModule('youth_pocs', 'POCs', 'Youth education POC directory', 'i-lucide-contact', [
    g('youth_pocs', 'read'),
    g('youth_pocs', 'create'),
    g('youth_pocs', 'update'),
    g('youth_pocs', 'delete'),
    g('youth_officers', 'read'),
    g('people', 'read'),
  ]),
  youthModule(
    'youth_admissions',
    'Admissions',
    'Admissions tracker',
    'i-lucide-clipboard-check',
    [
      g('exam_results', 'read'),
      g('exam_results', 'create'),
      g('exam_results', 'update'),
      g('youth_profiles', 'read'),
      g('youth_pocs', 'read'),
      g('people', 'read'),
    ],
  ),
  youthModule(
    'youth_checklists',
    'Candidate Checklists',
    'Candidate follow-up checklists',
    'i-lucide-list-checks',
    [
      g('youth_profiles', 'read'),
      g('youth_profiles', 'update'),
      g('youth_pocs', 'read'),
      g('people', 'read'),
    ],
  ),
  youthModule(
    'youth_undergraduate',
    'Higher Education',
    'Undergraduate tracker',
    'i-lucide-graduation-cap',
    [
      g('campus_students', 'read'),
      g('campus_students', 'create'),
      g('campus_students', 'update'),
      g('people', 'read'),
      g('youth_officers', 'read'),
    ],
  ),
  youthModule(
    'youth_corps',
    'Corps Member',
    'Corps member tracker',
    'i-lucide-badge-check',
    [
      g('campus_students', 'read'),
      g('campus_students', 'create'),
      g('campus_students', 'update'),
      g('people', 'read'),
    ],
  ),
  youthModule('youth_graduates', 'Graduates', 'Graduates tracker', 'i-lucide-award', [
    g('campus_students', 'read'),
    g('campus_students', 'create'),
    g('campus_students', 'update'),
    g('people', 'read'),
  ]),
  youthModule(
    'youth_academic_reports',
    'Academic Reports',
    'Academic reports',
    'i-lucide-chart-column',
    [
      g('youth_profiles', 'read'),
      g('exam_results', 'read'),
      g('campus_students', 'read'),
    ],
  ),
  youthModule(
    'youth_digital_skills',
    'Digital Skills',
    'Digital skills programmes',
    'i-lucide-laptop',
    yReadWrite,
  ),
  youthModule(
    'youth_mindshift',
    'MINDShift',
    'MINDShift programme',
    'i-lucide-calendar-heart',
    yReadWrite,
  ),
  youthModule(
    'youth_book_club',
    'Book Club',
    'Youth book club',
    'i-lucide-book-open',
    yReadWrite,
  ),
  youthModule(
    'youth_campus_forum',
    'Campus Forum',
    'Campus forum',
    'i-lucide-presentation',
    yReadWrite,
  ),
  youthModule(
    'youth_careers',
    'Careers & Entrepreneurship',
    'Careers and entrepreneurship',
    'i-lucide-briefcase',
    yReadWrite,
  ),
  youthModule(
    'campus_coaching',
    'Coaching',
    'Coaching programmes, facilitators, timetable, coverage, attendance and assessments',
    'i-lucide-graduation-cap',
    [
      g('youth_profiles', 'read'),
      g('campus_students', 'read'),
      g('coaching_programmes', 'read'),
      g('coaching_programmes', 'create'),
      g('coaching_programmes', 'update'),
      g('coaching_facilitators', 'read'),
      g('coaching_facilitators', 'create'),
      g('coaching_facilitators', 'update'),
      g('coaching_timetable', 'read'),
      g('coaching_timetable', 'create'),
      g('coaching_timetable', 'update'),
      g('coaching_students', 'read'),
      g('coaching_students', 'create'),
      g('coaching_students', 'update'),
      g('coaching_class_attendance', 'read'),
      g('coaching_class_attendance', 'create'),
      g('coaching_class_attendance', 'update'),
      g('coaching_progress', 'read'),
      g('coaching_progress', 'create'),
      g('coaching_progress', 'update'),
      g('people', 'read'),
    ],
  ),
  youthModule(
    'campus_students',
    'Campus Students',
    'Campus students register',
    'i-lucide-graduation-cap',
    [
      g('campus_students', 'read'),
      g('campus_students', 'create'),
      g('campus_students', 'update'),
      g('people', 'read'),
      g('youth_officers', 'read'),
    ],
  ),
  youthModule(
    'campus_attendance',
    'Campus Attendance',
    'Campus attendance',
    'i-lucide-clipboard-check',
    [
      g('campus_students', 'read'),
      g('coaching_class_attendance', 'read'),
      g('coaching_class_attendance', 'create'),
      g('coaching_class_attendance', 'update'),
    ],
  ),
  youthModule(
    'campus_results',
    'Campus Results',
    'Campus results',
    'i-lucide-chart-column',
    [
      g('campus_students', 'read'),
      g('exam_results', 'read'),
      g('exam_results', 'create'),
      g('exam_results', 'update'),
    ],
  ),
  youthModule(
    'campus_progress',
    'Campus Progress',
    'Campus progress',
    'i-lucide-trending-up',
    [
      g('campus_students', 'read'),
      g('coaching_progress', 'read'),
      g('coaching_progress', 'create'),
      g('coaching_progress', 'update'),
    ],
  ),
  youthModule(
    'campus_timetable',
    'Campus Timetable',
    'Campus timetable',
    'i-lucide-calendar-days',
    [
      g('campus_students', 'read'),
      g('coaching_timetable', 'read'),
      g('coaching_timetable', 'create'),
      g('coaching_timetable', 'update'),
      g('coaching_facilitators', 'read'),
    ],
  ),
]

export const DEPARTMENT_POSITION_MODULES: PositionModuleDef[] = [
  {
    key: 'overview',
    label: 'Overview',
    description: 'Department or group overview and details',
    icon: 'i-lucide-layout-dashboard',
    grants: [g('departments', 'read')],
  },
  {
    key: 'members',
    label: 'Members',
    description: 'Members list, add and remove members',
    icon: 'i-lucide-users',
    grants: [
      g('departments', 'read'),
      g('people', 'read'),
      g('people_departments', 'read'),
      g('people_departments', 'create'),
      g('people_departments', 'update'),
    ],
  },
  {
    key: 'celebrations',
    label: 'Celebrations',
    description: 'Member birthdays and anniversaries',
    icon: 'i-lucide-party-popper',
    grants: [g('departments', 'read'), g('celebrations', 'read'), g('people', 'read')],
  },
  {
    key: 'announcements',
    label: 'Announcements',
    description: 'Prepare announcements with member WhatsApp links',
    icon: 'i-lucide-megaphone',
    grants: [
      g('departments', 'read'),
      g('announcements', 'read'),
      g('announcements', 'create'),
      g('announcements', 'update'),
      g('people', 'read'),
    ],
  },
  {
    key: 'purse',
    label: 'Purse',
    description: 'Group or department purse and transactions',
    icon: 'i-lucide-wallet',
    grants: [g('departments', 'read'), g('people', 'read')],
  },
  {
    key: 'guides',
    label: 'Guides',
    description: 'Department or group guides',
    icon: 'i-lucide-book-open',
    grants: [g('departments', 'read'), g('departments', 'update'), g('people', 'read')],
  },
]

const outreachModule = (
  key: string,
  label: string,
  description: string,
  icon: string,
  grants: PositionModuleDef['grants'],
): PositionModuleDef => ({ key, label, description, icon, grants })

export const OUTREACH_POSITION_MODULES: PositionModuleDef[] = [
  outreachModule(
    'outreach_dashboard',
    'Outreach & AVS Dashboard',
    'Outreach and AVS overview, counts and branch comparison',
    'i-lucide-layout-dashboard',
    [
      g('outreach_locations', 'read'),
      g('outreach_location_secretaries', 'read'),
      g('branches', 'read'),
      g('people', 'read'),
    ],
  ),
  outreachModule(
    'outreach_locations',
    'Outreach List',
    'Mission fields and visited locations register',
    'i-lucide-list-plus',
    [
      g('outreach_locations', 'read'),
      g('outreach_locations', 'create'),
      g('outreach_locations', 'update'),
      g('outreach_locations', 'delete'),
      g('branches', 'read'),
      g('people', 'read'),
    ],
  ),
  outreachModule(
    'outreach_secretaries',
    'Secretaries',
    'AVS secretary assignments and visited schools',
    'i-lucide-clipboard-list',
    [
      g('outreach_locations', 'read'),
      g('outreach_location_secretaries', 'read'),
      g('outreach_location_secretaries', 'create'),
      g('outreach_location_secretaries', 'delete'),
      g('people', 'read'),
    ],
  ),
  outreachModule(
    'outreach_quarterly',
    'Quarterly Report',
    'AVS quarterly report, metrics and CSV export',
    'i-lucide-file-text',
    [
      g('outreach_locations', 'read'),
      g('outreach_location_secretaries', 'read'),
      g('branches', 'read'),
      g('people', 'read'),
    ],
  ),
]

export const OUTREACH_ROLE_CATALOG: PositionRoleDef[] = [
  {
    key: 'area_coordinator',
    label: 'Area Coordinator',
    description: 'Area Outreach & AVS coordinator',
  },
  {
    key: 'zone_strategy_planning',
    label: 'Zone Strategy & Planning',
    description: 'Zone strategy and planning officer',
  },
  {
    key: 'zone_secretariat_services',
    label: 'Zone Secretariat & Services',
    description: 'Zone secretariat and services officer',
  },
  {
    key: 'branch_leader',
    label: 'Branch Leader',
    description: 'Branch leader overseeing outreach and AVS',
  },
]

const treasurerModule = (
  key: string,
  label: string,
  description: string,
  icon: string,
  grants: PositionModuleDef['grants'],
): PositionModuleDef => ({ key, label, description, icon, grants })

export const TREASURER_POSITION_MODULES: PositionModuleDef[] = [
  treasurerModule(
    'finance_dashboard',
    'Finance Dashboard',
    'Finance overview and current WECA formula',
    'i-lucide-layout-dashboard',
    [g('branch_financial_records', 'read')],
  ),
  treasurerModule(
    'finance_weekly',
    'Weekly Remittances',
    'Capture weekly bank/cash Tithes & Offering, other inflows and submission chart',
    'i-lucide-calendar-days',
    [
      g('branch_financial_records', 'read'),
      g('branch_financial_records', 'create'),
      g('branch_financial_records', 'update'),
    ],
  ),
  treasurerModule(
    'finance_summary',
    'Monthly Financial Summary',
    'Automatic monthly summary, attendance flags and XLSX downloads',
    'i-lucide-file-text',
    [g('branch_financial_records', 'read')],
  ),
  treasurerModule(
    'finance_expenses',
    'Expenses & Cash Controls',
    'Expenses by chart code, bank withdrawals, cash lodgements and limits',
    'i-lucide-receipt',
    [
      g('branch_financial_records', 'read'),
      g('branch_financial_records', 'create'),
      g('branch_financial_records', 'update'),
      g('branch_financial_records', 'delete'),
    ],
  ),
  treasurerModule(
    'finance_budgets',
    'Budgets & Variance',
    'Branch/area budgets, actuals, forecast and variance analysis',
    'i-lucide-target',
    [
      g('branch_financial_records', 'read'),
      g('branch_financial_records', 'create'),
      g('branch_financial_records', 'update'),
    ],
  ),
  treasurerModule(
    'finance_chart',
    'Chart of Accounts',
    'Workbook finance chart of accounts and codes',
    'i-lucide-list-tree',
    [
      g('finance_account_codes', 'read'),
      g('finance_account_codes', 'create'),
      g('finance_account_codes', 'update'),
    ],
  ),
  treasurerModule(
    'finance_late_approval',
    'Late Week Approval',
    'Approve or reject delayed past-week remittances after week end',
    'i-lucide-shield-check',
    [g('branch_financial_records', 'read'), g('branch_financial_records', 'update')],
  ),
  treasurerModule(
    'finance_intervention',
    'Intervention Branch Setting',
    'Toggle whether a branch pays intervention funds monthly',
    'i-lucide-percent',
    [g('branch_financial_records', 'read'), g('branch_financial_records', 'update')],
  ),
]

export const TREASURER_ROLE_CATALOG: PositionRoleDef[] = [
  {
    key: 'branch_treasurer',
    label: 'Branch Treasurer',
    description: 'Branch treasurer / financial secretary',
  },
  {
    key: 'zone_treasurer',
    label: 'Zone Treasurer',
    description: 'Zone treasurer reviewing branch remittances and approvals',
  },
  {
    key: 'area_treasurer',
    label: 'Area Treasurer',
    description: 'Area treasurer with area-wide finance and allowance access',
  },
  {
    key: 'witness',
    label: 'Witness',
    description: 'Weekly budget / finance committee witness',
  },
  {
    key: 'assistant_treasurer',
    label: 'Assistant Treasurer',
    description:
      'Assistant for a Treasurer who captures weekly remittances / cash certificates only',
  },
]

const usherModule = (
  key: string,
  label: string,
  description: string,
  icon: string,
  grants: PositionModuleDef['grants'],
): PositionModuleDef => ({ key, label, description, icon, grants })

export const USHER_POSITION_MODULES: PositionModuleDef[] = [
  usherModule(
    'weekly_attendance',
    'Weekly Attendance',
    'View and record weekly branch attendance sheets',
    'i-lucide-clipboard-check',
    [
      g('attendance_sheets', 'read'),
      g('attendance_sheets', 'create'),
      g('attendance_sheets', 'update'),
      g('attendance_sessions', 'read'),
      g('attendance_sessions', 'create'),
      g('attendance_sessions', 'update'),
      g('attendance_records', 'read'),
      g('attendance_records', 'create'),
      g('attendance_counts', 'read'),
      g('attendance_counts', 'create'),
      g('attendance_counts', 'update'),
      g('attendance_counts', 'delete'),
      g('visitors', 'read'),
      g('people', 'read'),
    ],
  ),
  usherModule(
    'special_programmes',
    'Special Programmes',
    'Special programme attendance and follow-up',
    'i-lucide-party-popper',
    [
      g('attendance_sheets', 'read'),
      g('attendance_sheets', 'create'),
      g('attendance_sheets', 'update'),
      g('attendance_sessions', 'read'),
      g('attendance_sessions', 'create'),
      g('attendance_sessions', 'update'),
      g('visitors', 'read'),
      g('visitors', 'create'),
      g('people', 'read'),
    ],
  ),
  usherModule(
    'reports',
    'Attendance Reports',
    'Attendance reports and CSV exports',
    'i-lucide-chart-column',
    [
      g('attendance_sheets', 'read'),
      g('attendance_sessions', 'read'),
      g('attendance_counts', 'read'),
      g('branches', 'read'),
    ],
  ),
]

export const USHER_ROLE_CATALOG: PositionRoleDef[] = [
  { key: 'branch_usher', label: 'Branch Usher', description: 'Usher at branch level' },
  { key: 'zone_usher', label: 'Zone Usher', description: 'Usher at zone level' },
  { key: 'area_usher', label: 'Area Usher', description: 'Usher at area level' },
  {
    key: 'assistant_usher',
    label: 'Assistant Usher',
    description: 'Assistant for an Usher who records weekly attendance only',
  },
]

const ministryModule = (
  key: string,
  label: string,
  description: string,
  icon: string,
  grants: PositionModuleDef['grants'],
): PositionModuleDef => ({ key, label, description, icon, grants })

export const MINISTRY_POSITION_MODULES: PositionModuleDef[] = [
  ministryModule(
    'reports',
    'Reports',
    'Scoped attendance, annual, quarterly and ministry reports with downloads',
    'i-lucide-file-text',
    [
      g('attendance_sessions', 'read'),
      g('attendance_sheets', 'read'),
      g('attendance_counts', 'read'),
      g('attendance_records', 'read'),
      g('branches', 'read'),
      g('zones', 'read'),
      g('areas', 'read'),
      g('blessings', 'read'),
      g('visitors', 'read'),
    ],
  ),
]

export const MANAGEMENT_TEAM_MODULES: PositionModuleDef[] = [
  {
    key: 'finance',
    label: 'Finance',
    description: 'Treasury dashboard, weekly remittances, expenses, budgets and accounts',
    icon: 'i-lucide-landmark',
    grants: TREASURER_POSITION_MODULES.flatMap((module) => module.grants),
  },
  {
    key: 'reports',
    label: 'Reports',
    description: 'Attendance, annual, quarterly and ministry reports',
    icon: 'i-lucide-file-text',
    grants: MINISTRY_POSITION_MODULES.flatMap((module) => module.grants),
  },
  {
    key: 'attendance',
    label: 'Attendance',
    description: 'Weekly attendance, special programmes and Bible Study records',
    icon: 'i-lucide-chart-column',
    grants: USHER_POSITION_MODULES.flatMap((module) => module.grants),
  },
  {
    key: 'people',
    label: 'People',
    description: 'People, households and visitor records',
    icon: 'i-lucide-users',
    grants: [
      g('people', 'read'),
      g('people', 'create'),
      g('people', 'update'),
      g('households', 'read'),
      g('households', 'create'),
      g('households', 'update'),
      g('visitors', 'read'),
      g('visitors', 'create'),
      g('visitors', 'update'),
    ],
  },
  {
    key: 'events',
    label: 'Events',
    description: 'Programme register, registrations and feedback',
    icon: 'i-lucide-calendar-days',
    grants: [
      g('events', 'read'),
      g('events', 'create'),
      g('events', 'update'),
      g('event_registrations', 'read'),
      g('event_registrations', 'update'),
      g('event_feedback', 'read'),
    ],
  },
  {
    key: 'sunday_school',
    label: 'Sunday School',
    description: 'Classes, registers, attendance and enrolments',
    icon: 'i-lucide-book-open',
    grants: [
      g('sunday_school_classes', 'read'),
      g('sunday_school_classes', 'create'),
      g('sunday_school_classes', 'update'),
      g('sunday_school_registers', 'read'),
      g('sunday_school_registers', 'create'),
      g('sunday_school_registers', 'update'),
      g('sunday_school_attendance', 'read'),
      g('sunday_school_attendance', 'create'),
      g('sunday_school_attendance', 'update'),
      g('sunday_school_enrolments', 'read'),
      g('sunday_school_enrolments', 'create'),
      g('sunday_school_enrolments', 'update'),
    ],
  },
]

export const MANAGEMENT_TEAM_MODULE_KEYS = [
  'finance',
  'reports',
  'attendance',
  'people',
  'events',
  'sunday_school',
] as const

export const MINISTRY_ROLE_CATALOG: PositionRoleDef[] = [
  {
    key: 'branch_pastor',
    label: 'Branch Pastor',
    description: 'Pastor of a branch (from the branch pastor pointer)',
  },
  {
    key: 'zone_pastor',
    label: 'Zonal Pastor',
    description: 'Leader of a zone (from the zone leader pointer)',
  },
  {
    key: 'area_overseer',
    label: 'Area Overseer',
    description: 'Overseer of an area (from the area overseer pointer)',
  },
  {
    key: 'branch_secretary',
    label: 'Branch Secretary',
    description: 'Current branch secretary appointment',
  },
  {
    key: 'zone_secretary',
    label: 'Zone Secretary',
    description: 'Current zone secretary appointment',
  },
  {
    key: 'area_secretary',
    label: 'Area Secretary',
    description: 'Current area secretary appointment',
  },
]

export const POSITION_ROLE_CATALOG: Record<PositionScopeKind, PositionRoleDef[]> = {
  youth: [
    { key: 'youth_head', label: 'Youth Head', description: 'Area Youth Head' },
    {
      key: 'outreach',
      label: 'Outreach Head',
      description: 'Area Outreach Head',
    },
    {
      key: 'youth_leader',
      label: 'Youth Leader',
      description: 'Youth Leader / Youth Head',
    },
    { key: 'secretary', label: 'Secretary', description: 'Youth Secretary' },
    { key: 'care_empowerment', label: 'C&E', description: 'Care and Empowerment' },
    { key: 'pocs', label: 'POCs', description: 'Youth education POCs' },
  ],
  department: [
    { key: 'leader', label: 'Leader', description: 'Department leader' },
    { key: 'assistant', label: 'Assistant', description: 'Assistant leader' },
    { key: 'treasurer', label: 'Treasurer', description: 'Department treasurer' },
    { key: 'secretary', label: 'Secretary', description: 'Department secretary' },
    {
      key: 'member',
      label: 'Member',
      description: 'Department member / custom role fallback',
    },
  ],
  group: [
    { key: 'leader', label: 'Leader', description: 'Group leader' },
    { key: 'assistant', label: 'Assistant', description: 'Assistant leader' },
    { key: 'treasurer', label: 'Treasurer', description: 'Group treasurer' },
    { key: 'secretary', label: 'Secretary', description: 'Group secretary' },
    {
      key: 'member',
      label: 'Member',
      description: 'Group member / custom role fallback',
    },
  ],
  outreach: OUTREACH_ROLE_CATALOG,
  treasurer: TREASURER_ROLE_CATALOG,
  usher: USHER_ROLE_CATALOG,
  ministry: MINISTRY_ROLE_CATALOG,
}

const YOUTH_ALL_KEYS = YOUTH_POSITION_MODULES.map((module) => module.key)

const emptyRoleModules = (kind: PositionScopeKind): Record<string, string[]> =>
  Object.fromEntries(POSITION_ROLE_CATALOG[kind].map((role) => [role.key, []]))

/**
 * Every role starts with zero modules. An administrator must explicitly tick
 * each module on Admin → Role modules before it appears in Telegram or opens
 * any embedded portal page/API. Zone and department placements never widen a
 * member's scope on their own.
 */
export const POSITION_DEFAULT_MODULES: Record<
  PositionScopeKind,
  Record<string, string[]>
> = {
  youth: emptyRoleModules('youth'),
  department: emptyRoleModules('department'),
  group: emptyRoleModules('group'),
  outreach: emptyRoleModules('outreach'),
  treasurer: {
    ...emptyRoleModules('treasurer'),
    assistant_treasurer: ['finance_weekly'],
  },
  usher: {
    branch_usher: ['weekly_attendance', 'special_programmes', 'reports'],
    zone_usher: ['weekly_attendance', 'special_programmes', 'reports'],
    area_usher: ['weekly_attendance', 'special_programmes', 'reports'],
    assistant_usher: ['weekly_attendance'],
  },
  ministry: Object.fromEntries(
    MINISTRY_ROLE_CATALOG.map((role) => [role.key, ['reports']]),
  ),
}

export function positionModulesFor(
  kind: PositionScopeKind,
): readonly PositionModuleDef[] {
  if (kind === 'youth') return YOUTH_POSITION_MODULES
  if (kind === 'outreach') return OUTREACH_POSITION_MODULES
  if (kind === 'treasurer') return TREASURER_POSITION_MODULES
  if (kind === 'usher') return USHER_POSITION_MODULES
  if (kind === 'ministry') return MINISTRY_POSITION_MODULES
  return DEPARTMENT_POSITION_MODULES
}

export function isValidPositionModule(
  kind: PositionScopeKind,
  moduleKey: string,
): boolean {
  return positionModulesFor(kind).some((module) => module.key === moduleKey)
}

export type PositionModuleConfig = Record<PositionScopeKind, Record<string, string[]>>

function cloneDefaults(): PositionModuleConfig {
  return {
    youth: Object.fromEntries(
      Object.entries(POSITION_DEFAULT_MODULES.youth).map(([key, list]) => [
        key,
        [...list],
      ]),
    ),
    department: Object.fromEntries(
      Object.entries(POSITION_DEFAULT_MODULES.department).map(([key, list]) => [
        key,
        [...list],
      ]),
    ),
    group: Object.fromEntries(
      Object.entries(POSITION_DEFAULT_MODULES.group).map(([key, list]) => [
        key,
        [...list],
      ]),
    ),
    outreach: Object.fromEntries(
      Object.entries(POSITION_DEFAULT_MODULES.outreach).map(([key, list]) => [
        key,
        [...list],
      ]),
    ),
    treasurer: Object.fromEntries(
      Object.entries(POSITION_DEFAULT_MODULES.treasurer).map(([key, list]) => [
        key,
        [...list],
      ]),
    ),
    usher: Object.fromEntries(
      Object.entries(POSITION_DEFAULT_MODULES.usher).map(([key, list]) => [
        key,
        [...list],
      ]),
    ),
    ministry: Object.fromEntries(
      Object.entries(POSITION_DEFAULT_MODULES.ministry).map(([key, list]) => [
        key,
        [...list],
      ]),
    ),
  }
}

let configCache: { at: number; value: PositionModuleConfig } | null = null
const accessCache = new Map<string, { at: number; value: PositionalAccess }>()
const CONFIG_TTL_MS = 30_000

export function forgetPositionModuleCache(): void {
  configCache = null
  accessCache.clear()
}

export async function loadPositionModuleConfig(
  event: H3Event,
  token: string,
): Promise<PositionModuleConfig> {
  if (configCache && Date.now() - configCache.at < CONFIG_TTL_MS) {
    return configCache.value
  }
  const config = cloneDefaults()
  if (token) {
    const rows = await directusFetch<{
      data: Array<{
        scope_kind?: string | null
        role_key?: string | null
        modules?: unknown
      }>
    }>(event, '/items/position_module_access', {
      accessToken: token,
      query: { fields: 'scope_kind,role_key,modules', limit: -1 },
    }).catch(() => ({
      data: [] as Array<{
        scope_kind?: string | null
        role_key?: string | null
        modules?: unknown
      }>,
    }))
    for (const row of rows.data ?? []) {
      const kind = String(row.scope_kind ?? '') as PositionScopeKind
      if (!POSITION_SCOPE_KINDS.includes(kind)) continue
      const roleKey = String(row.role_key ?? '').trim()
      if (!roleKey) continue
      const modules = Array.isArray(row.modules)
        ? row.modules
            .map(String)
            .filter((moduleKey) => isValidPositionModule(kind, moduleKey))
        : []
      config[kind][roleKey] = [...new Set(modules)]
    }
  }
  configCache = { at: Date.now(), value: config }
  return config
}

export interface CustomPositionRoleRow {
  id?: string
  scope_kind?: string | null
  role_key?: string | null
  label?: string | null
  description?: string | null
}

export function positionRoleKeyFromLabel(label: string): string {
  return String(label ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80)
}

export async function loadCustomPositionRoles(
  event: H3Event,
  token: string,
  kind?: PositionScopeKind,
): Promise<Record<PositionScopeKind, PositionRoleDef[]>> {
  const empty: Record<PositionScopeKind, PositionRoleDef[]> = {
    youth: [],
    department: [],
    group: [],
    outreach: [],
    treasurer: [],
    usher: [],
    ministry: [],
  }
  if (!token) return empty
  const rows = await directusFetch<{ data: CustomPositionRoleRow[] }>(
    event,
    '/items/position_module_roles',
    {
      accessToken: token,
      query: {
        fields: 'id,scope_kind,role_key,label,description',
        sort: 'label',
        limit: -1,
        ...(kind ? { filter: { scope_kind: { _eq: kind } } } : {}),
      },
    },
  ).catch(() => ({ data: [] as CustomPositionRoleRow[] }))
  for (const row of rows.data ?? []) {
    const scopeKind = String(row.scope_kind ?? '') as PositionScopeKind
    if (!POSITION_SCOPE_KINDS.includes(scopeKind)) continue
    const key = String(row.role_key ?? '').trim()
    if (!key) continue
    empty[scopeKind].push({
      key,
      label: String(row.label ?? key),
      description: String(row.description ?? 'Custom positional role'),
      custom: true,
    })
  }
  return empty
}

export async function loadPositionRoleCatalog(
  event: H3Event,
  token: string,
): Promise<Record<PositionScopeKind, PositionRoleDef[]>> {
  const custom = await loadCustomPositionRoles(event, token)
  return {
    youth: [...POSITION_ROLE_CATALOG.youth, ...custom.youth],
    department: [...POSITION_ROLE_CATALOG.department, ...custom.department],
    group: [...POSITION_ROLE_CATALOG.group, ...custom.group],
    outreach: [...POSITION_ROLE_CATALOG.outreach, ...custom.outreach],
    treasurer: [...POSITION_ROLE_CATALOG.treasurer, ...custom.treasurer],
    usher: [...POSITION_ROLE_CATALOG.usher, ...custom.usher],
    ministry: [...POSITION_ROLE_CATALOG.ministry, ...custom.ministry],
  }
}

export async function createCustomPositionRole(
  event: H3Event,
  token: string,
  kind: PositionScopeKind,
  label: string,
  description: string | null,
  createdBy: string | null,
): Promise<PositionRoleDef> {
  if (!POSITION_SCOPE_KINDS.includes(kind)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a valid role module scope',
      data: { code: 'validation_error', fields: { scope_kind: 'Invalid scope' } },
    })
  }
  const cleanLabel = String(label ?? '')
    .trim()
    .slice(0, 120)
  if (!cleanLabel) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Enter a role name',
      data: { code: 'validation_error', fields: { label: 'Required' } },
    })
  }
  const key = positionRoleKeyFromLabel(cleanLabel)
  if (!key) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Role name needs letters or numbers',
      data: { code: 'validation_error', fields: { label: 'Use letters or numbers' } },
    })
  }
  if (POSITION_ROLE_CATALOG[kind].some((role) => role.key === key)) {
    throw createError({
      statusCode: 409,
      statusMessage: `A built-in role already uses "${key}"`,
      data: { code: 'role_exists', fields: { label: 'Choose another name' } },
    })
  }
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/position_module_roles',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [{ scope_kind: { _eq: kind } }, { role_key: { _eq: key } }],
        },
        fields: 'id',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  if ((existing.data ?? []).length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: `The role "${cleanLabel}" already exists`,
      data: { code: 'role_exists', fields: { label: 'Already exists' } },
    })
  }
  const now = new Date().toISOString()
  const created = await directusFetch<{
    data: { id: string; role_key: string; label: string; description?: string | null }
  }>(event, '/items/position_module_roles', {
    method: 'POST',
    accessToken: token,
    body: {
      scope_kind: kind,
      role_key: key,
      label: cleanLabel,
      description: description ? String(description).trim().slice(0, 500) : null,
      created_by: createdBy,
      created_at: now,
      updated_at: now,
    },
  })
  forgetPositionModuleCache()
  return {
    key: String(created.data?.role_key ?? key),
    label: String(created.data?.label ?? cleanLabel),
    description: String(
      created.data?.description ?? description ?? 'Custom positional role',
    ),
    custom: true,
  }
}

export interface PositionalDepartmentAssignment {
  id: string
  name: string
  kind: 'department' | 'group'
  role: string
  roleLabel: string
  modules: string[]
}

export interface TreasurerScopeAssignment {
  role: string
  scope_type: 'branch' | 'zone' | 'area'
  branch: string | null
  zone: string | null
  area: string | null
}

export interface PositionalAccess {
  /** True when the linked person heads an active department or group. */
  departmentHead: boolean
  /** True for a Pastor (worker role or branch/zone/area pastoral pointer). */
  isPastor: boolean
  /** Pastoral leader read-only view of departments/groups in their scope. */
  pastoralDepartmentView: boolean
  youthRoles: string[]
  youthRoleLabels: string[]
  youthAreaLeader: boolean
  youthModules: string[]
  outreachRoles: string[]
  outreachRoleLabels: string[]
  outreachModules: string[]
  treasurerRoles: string[]
  treasurerRoleLabels: string[]
  treasurerModules: string[]
  treasurerScopes: TreasurerScopeAssignment[]
  usherRoles: string[]
  usherRoleLabels: string[]
  usherModules: string[]
  ministryRoles: string[]
  ministryRoleLabels: string[]
  ministryModules: string[]
  managementModules: string[]
  departments: PositionalDepartmentAssignment[]
  departmentRoleLabels: string[]
  grants: Grant[]
}

const EMPTY_ACCESS: PositionalAccess = {
  departmentHead: false,
  isPastor: false,
  pastoralDepartmentView: false,
  youthRoles: [],
  youthRoleLabels: [],
  youthAreaLeader: false,
  youthModules: [],
  outreachRoles: [],
  outreachRoleLabels: [],
  outreachModules: [],
  treasurerRoles: [],
  treasurerRoleLabels: [],
  treasurerModules: [],
  treasurerScopes: [],
  usherRoles: [],
  usherRoleLabels: [],
  usherModules: [],
  ministryRoles: [],
  ministryRoleLabels: [],
  ministryModules: [],
  managementModules: [],
  departments: [],
  departmentRoleLabels: [],
  grants: [],
}

function normalizeRoleKey(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

function departmentRoleKey(role: unknown, roleDefs: readonly PositionRoleDef[]): string {
  const key = normalizeRoleKey(role)
  if (roleDefs.some((entry) => entry.key === key)) return key
  if (key === 'assistant_leader') return 'assistant'
  return 'member'
}

function collectGrants(
  moduleDefs: readonly PositionModuleDef[],
  moduleKeys: Iterable<string>,
): Grant[] {
  const keys = new Set(moduleKeys)
  const merged = new Map<string, Grant>()
  for (const def of moduleDefs) {
    if (!keys.has(def.key)) continue
    for (const entry of def.grants) {
      merged.set(`${entry.collection}:${entry.action}`, {
        collection: entry.collection,
        action: entry.action,
        scope: 'own_branch',
        note: `positional module ${def.key}`,
      })
    }
  }
  return [...merged.values()]
}

interface YouthOfficerRow {
  role?: string | null
  scope_level?: string | null
}

interface PeopleDepartmentRow {
  role?: string | null
  departments?: string | null
}

interface DepartmentRow {
  id: string
  name?: string | null
  department_type?: string | null
  branch?: string | null
  zone?: string | null
  area?: string | null
  parent_department?: string | null
  leader_person?: string | null
  funds_enabled?: boolean | null
  status?: string | null
}

/**
 * Resolve a linked person's positional module access from youth officer/POC
 * rows and active department/group memberships. Area youth leaders and area
 * overseers always receive every Youth module; every other role gets only the
 * modules explicitly configured for it (zero by default).
 */
export async function resolvePositionalAccess(
  event: H3Event,
  token: string,
  personId: string | null | undefined,
): Promise<PositionalAccess> {
  const person = String(personId ?? '').trim()
  if (!person || !token) return EMPTY_ACCESS
  const cached = accessCache.get(person)
  if (cached && Date.now() - cached.at < CONFIG_TTL_MS) return cached.value
  const [config, roleCatalog] = await Promise.all([
    loadPositionModuleConfig(event, token),
    loadPositionRoleCatalog(event, token),
  ])
  const [
    officersRes,
    pocsRes,
    linksRes,
    ledDeptRes,
    areaRes,
    pastorBranchesRes,
    pastorZonesRes,
    personRes,
    appointmentsRes,
    positionsRes,
    managementRes,
  ] = await Promise.all([
    directusFetch<{ data: YouthOfficerRow[] }>(event, '/items/youth_officers', {
      accessToken: token,
      query: {
        filter: {
          person: { _eq: person },
          status: { _in: ['active', 'acting'] },
        },
        fields: 'role,scope_level',
        limit: 50,
      },
    }).catch(() => ({ data: [] as YouthOfficerRow[] })),
    directusFetch<{ data: Array<{ id: string }> }>(event, '/items/youth_pocs', {
      accessToken: token,
      query: {
        filter: { person: { _eq: person }, status: { _eq: 'active' } },
        fields: 'id',
        limit: 20,
      },
    }).catch(() => ({ data: [] as Array<{ id: string }> })),
    directusFetch<{ data: PeopleDepartmentRow[] }>(event, '/items/people_departments', {
      accessToken: token,
      query: {
        filter: { people: { _eq: person }, status: { _eq: 'active' } },
        fields: 'role,departments',
        limit: 100,
      },
    }).catch(() => ({ data: [] as PeopleDepartmentRow[] })),
    directusFetch<{ data: DepartmentRow[] }>(event, '/items/departments', {
      accessToken: token,
      query: {
        filter: { leader_person: { _eq: person } },
        fields:
          'id,name,department_type,branch,zone,area,parent_department,leader_person,funds_enabled,status',
        limit: 100,
      },
    }).catch(() => ({ data: [] as DepartmentRow[] })),
    directusFetch<{ data: Array<{ id: string }> }>(event, '/items/areas', {
      accessToken: token,
      query: {
        filter: { overseer: { _eq: person } },
        fields: 'id',
        limit: 5,
      },
    }).catch(() => ({ data: [] as Array<{ id: string }> })),
    directusFetch<{ data: Array<{ id: string }> }>(event, '/items/branches', {
      accessToken: token,
      query: {
        filter: { pastor: { _eq: person } },
        fields: 'id',
        limit: 5,
      },
    }).catch(() => ({ data: [] as Array<{ id: string }> })),
    directusFetch<{ data: Array<{ id: string }> }>(event, '/items/zones', {
      accessToken: token,
      query: {
        filter: { leader: { _eq: person } },
        fields: 'id',
        limit: 5,
      },
    }).catch(() => ({ data: [] as Array<{ id: string }> })),
    directusFetch<{ data: { worker_roles?: unknown } | null }>(
      event,
      `/items/people/${person}`,
      {
        accessToken: token,
        query: { fields: 'worker_roles' },
      },
    ).catch(() => ({ data: null })),
    directusFetch<{
      data: Array<{
        person?: string | null
        assistant_person?: string | null
        position?: string | null
        scope_type?: string | null
        branch?: string | null
        zone?: string | null
        area?: string | null
      }>
    }>(event, '/items/leadership_appointments', {
      accessToken: token,
      query: {
        filter: {
          status: { _eq: 'current' },
          _or: [{ person: { _eq: person } }, { assistant_person: { _eq: person } }],
        },
        fields: 'person,assistant_person,position,scope_type,branch,zone,area',
        limit: 30,
      },
    }).catch(() => ({
      data: [] as Array<{
        person?: string | null
        assistant_person?: string | null
        position?: string | null
        scope_type?: string | null
        branch?: string | null
        zone?: string | null
        area?: string | null
      }>,
    })),
    directusFetch<{
      data: Array<{ id: string; key?: string | null; name?: string | null }>
    }>(event, '/items/leadership_positions', {
      accessToken: token,
      query: { fields: 'id,key,name', limit: -1 },
    }).catch(() => ({
      data: [] as Array<{ id: string; key?: string | null; name?: string | null }>,
    })),
    directusFetch<{
      data: Array<{ modules?: unknown }>
    }>(event, '/items/management_team_members', {
      accessToken: token,
      query: {
        filter: { person: { _eq: person }, status: { _eq: 'active' } },
        fields: 'modules',
        limit: 50,
      },
    }).catch(() => ({ data: [] as Array<{ modules?: unknown }> })),
  ])
  const linkDeptIds = [
    ...new Set(
      (linksRes.data ?? [])
        .map((row) => (row.departments ? String(row.departments) : ''))
        .filter(Boolean),
    ),
  ]
  const linkDepartments =
    linkDeptIds.length > 0
      ? await directusFetch<{ data: DepartmentRow[] }>(event, '/items/departments', {
          accessToken: token,
          query: {
            filter: { id: { _in: linkDeptIds } },
            fields:
              'id,name,department_type,branch,zone,area,parent_department,leader_person,funds_enabled,status',
            limit: linkDeptIds.length,
          },
        }).catch(() => ({ data: [] as DepartmentRow[] }))
      : { data: [] as DepartmentRow[] }

  const officerRows = officersRes.data ?? []
  const youthCatalogKeys = new Set(roleCatalog.youth.map((role) => role.key))
  const youthRoleSet = new Set<string>()
  for (const officer of officerRows) {
    let role = normalizeRoleKey(officer.role)
    if (role === 'c_e' || role === 'ce' || role === 'care_and_empowerment')
      role = 'care_empowerment'
    else if (role === 'area_youth_head') role = 'youth_head'
    else if (role === 'area_outreach_head') role = 'outreach'
    else if (role === 'youth_head' && !youthCatalogKeys.has('youth_head'))
      role = 'youth_leader'
    if (youthCatalogKeys.has(role)) youthRoleSet.add(role)
  }
  if ((pocsRes.data ?? []).length > 0) youthRoleSet.add('pocs')
  const youthRoles = [...youthRoleSet]
  const youthRoleLabels = roleCatalog.youth
    .filter((role) => youthRoleSet.has(role.key))
    .map((role) => role.label)
  const youthAreaLeader =
    (areaRes.data ?? []).length > 0 ||
    officerRows.some(
      (row) =>
        String(row.scope_level ?? '') === 'area' &&
        [
          'youth_leader',
          'youth_head',
          'outreach',
          'area_youth_head',
          'area_outreach_head',
        ].includes(normalizeRoleKey(row.role)),
    )
  const youthModules = youthAreaLeader
    ? [...YOUTH_ALL_KEYS]
    : [
        ...new Set(
          youthRoles.flatMap((roleKey) =>
            (config.youth[roleKey] ?? []).filter((moduleKey) =>
              isValidPositionModule('youth', moduleKey),
            ),
          ),
        ),
      ]

  // Outreach & AVS roles come from church profile worker role labels.
  const workerRolesRaw = personRes.data?.worker_roles
  const workerRoles = Array.isArray(workerRolesRaw)
    ? workerRolesRaw.map((role) => String(role ?? '').toLowerCase())
    : []
  const outreachRoleSet = new Set<string>()
  for (const role of workerRoles) {
    if (role.includes('area coordinator') || role.includes('area co-ordinator'))
      outreachRoleSet.add('area_coordinator')
    if (role.includes('strategy') && (role.includes('planning') || role.includes('plan')))
      outreachRoleSet.add('zone_strategy_planning')
    if (role.includes('secretariat') && role.includes('services'))
      outreachRoleSet.add('zone_secretariat_services')
    if (role.includes('branch leader')) outreachRoleSet.add('branch_leader')
  }
  const outreachRoles = [...outreachRoleSet].filter((roleKey) =>
    roleCatalog.outreach.some((role) => role.key === roleKey),
  )
  const outreachRoleLabels = roleCatalog.outreach
    .filter((role) => outreachRoles.includes(role.key))
    .map((role) => role.label)
  const outreachModules = [
    ...new Set(
      outreachRoles.flatMap((roleKey) =>
        (config.outreach[roleKey] ?? []).filter((moduleKey) =>
          isValidPositionModule('outreach', moduleKey),
        ),
      ),
    ),
  ]

  // Treasurer roles come from current church-profile leadership appointments
  // (position key "treasurer") at branch, zone or area scope.
  const positionByKey = new Map<string, string>()
  for (const position of positionsRes.data ?? []) {
    const key = String(position.key ?? '')
      .trim()
      .toLowerCase()
    if (key) positionByKey.set(String(position.id), key)
  }
  // Ministry report roles derive from the live hierarchy pointers and current
  // branch/zone/area secretary appointments.
  const ministryRoleSet = new Set<string>()
  if ((pastorBranchesRes.data ?? []).length > 0) ministryRoleSet.add('branch_pastor')
  if ((pastorZonesRes.data ?? []).length > 0) ministryRoleSet.add('zone_pastor')
  if ((areaRes.data ?? []).length > 0) ministryRoleSet.add('area_overseer')
  for (const appointment of appointmentsRes.data ?? []) {
    const key = positionByKey.get(String(appointment.position ?? '')) ?? ''
    if (key !== 'secretary' && !key.includes('secretary')) continue
    if (String(appointment.person ?? '') !== person) continue
    const scopeType = String(appointment.scope_type ?? '')
      .trim()
      .toLowerCase()
    if (scopeType === 'area') ministryRoleSet.add('area_secretary')
    else if (scopeType === 'zone') ministryRoleSet.add('zone_secretary')
    else if (scopeType === 'branch') ministryRoleSet.add('branch_secretary')
  }
  const isPastor =
    ministryRoleSet.has('branch_pastor') ||
    ministryRoleSet.has('zone_pastor') ||
    ministryRoleSet.has('area_overseer') ||
    workerRoles.some((role) => /pastor/i.test(role))
  const pastoralDepartmentView = isPastor
  const treasurerRoleSet = new Set<string>()
  const treasurerScopes: TreasurerScopeAssignment[] = []
  for (const appointment of appointmentsRes.data ?? []) {
    const key = positionByKey.get(String(appointment.position ?? '')) ?? ''
    const rawScope = String(appointment.scope_type ?? '')
      .trim()
      .toLowerCase()
    const isMain = String(appointment.person ?? '') === person
    const isAssistant = !isMain && String(appointment.assistant_person ?? '') === person
    if (!isMain && !isAssistant) continue
    if (key === 'witness' || key.includes('witness')) {
      if (isMain) treasurerRoleSet.add('witness')
      continue
    }
    if (key === 'treasurer' || key.includes('treasurer')) {
      const scopeType: 'branch' | 'zone' | 'area' =
        rawScope === 'area' ? 'area' : rawScope === 'zone' ? 'zone' : 'branch'
      const role = isAssistant
        ? 'assistant_treasurer'
        : scopeType === 'area'
          ? 'area_treasurer'
          : scopeType === 'zone'
            ? 'zone_treasurer'
            : 'branch_treasurer'
      treasurerRoleSet.add(role)
      const branch = appointment.branch ? String(appointment.branch) : null
      const zone = appointment.zone ? String(appointment.zone) : null
      const area = appointment.area ? String(appointment.area) : null
      if (branch || zone || area) {
        treasurerScopes.push({ role, scope_type: scopeType, branch, zone, area })
      }
    }
  }
  for (const role of workerRoles) {
    if (!role.includes('treasurer')) continue
    if (role.includes('area')) treasurerRoleSet.add('area_treasurer')
    else if (role.includes('zone') || role.includes('zonal'))
      treasurerRoleSet.add('zone_treasurer')
    else if (role.includes('branch')) treasurerRoleSet.add('branch_treasurer')
  }
  const treasurerRoles = [...treasurerRoleSet].filter((roleKey) =>
    roleCatalog.treasurer.some((role) => role.key === roleKey),
  )
  const treasurerRoleLabels = roleCatalog.treasurer
    .filter((role) => treasurerRoles.includes(role.key))
    .map((role) => role.label)
  const treasurerModules = [
    ...new Set(
      treasurerRoles.flatMap((roleKey) =>
        (config.treasurer[roleKey] ?? []).filter((moduleKey) =>
          isValidPositionModule('treasurer', moduleKey),
        ),
      ),
    ),
  ]

  // Usher roles come from the church-profile leadership appointment
  // (position key "usher") at branch, zone or area scope; worker-role label
  // "Usher" is a fallback for branch ushers.
  const usherRoleSet = new Set<string>()
  for (const appointment of appointmentsRes.data ?? []) {
    const key = positionByKey.get(String(appointment.position ?? '')) ?? ''
    const scopeType = String(appointment.scope_type ?? '')
      .trim()
      .toLowerCase()
    const isMain = String(appointment.person ?? '') === person
    const isAssistant = !isMain && String(appointment.assistant_person ?? '') === person
    if (!isMain && !isAssistant) continue
    if (key === 'usher' || key.includes('usher')) {
      if (isAssistant) usherRoleSet.add('assistant_usher')
      else if (scopeType === 'area') usherRoleSet.add('area_usher')
      else if (scopeType === 'zone') usherRoleSet.add('zone_usher')
      else usherRoleSet.add('branch_usher')
    }
  }
  if (usherRoleSet.size === 0) {
    for (const role of workerRoles) {
      if (role.startsWith('usher')) usherRoleSet.add('branch_usher')
    }
  }
  const usherRoles = [...usherRoleSet].filter((roleKey) =>
    roleCatalog.usher.some((role) => role.key === roleKey),
  )
  const usherRoleLabels = roleCatalog.usher
    .filter((role) => usherRoles.includes(role.key))
    .map((role) => role.label)
  const usherModules = [
    ...new Set(
      usherRoles.flatMap((roleKey) =>
        (config.usher[roleKey] ?? []).filter((moduleKey) =>
          isValidPositionModule('usher', moduleKey),
        ),
      ),
    ),
  ]

  const ministryRoles = [...ministryRoleSet].filter((roleKey) =>
    roleCatalog.ministry.some((role) => role.key === roleKey),
  )
  const ministryRoleLabels = roleCatalog.ministry
    .filter((role) => ministryRoles.includes(role.key))
    .map((role) => role.label)
  const ministryModules = [
    ...new Set(
      ministryRoles.flatMap((roleKey) =>
        (config.ministry[roleKey] ?? []).filter((moduleKey) =>
          isValidPositionModule('ministry', moduleKey),
        ),
      ),
    ),
  ]

  const managementModules = [
    ...new Set(
      (managementRes.data ?? []).flatMap((row) =>
        (Array.isArray(row.modules) ? row.modules : [])
          .map((moduleKey) => String(moduleKey ?? ''))
          .filter((moduleKey) =>
            MANAGEMENT_TEAM_MODULES.some((module) => module.key === moduleKey),
          ),
      ),
    ),
  ]

  // Department/group assignments: active junction role wins; a department
  // leader_person pointer without a junction row still gets Leader modules.
  const roleByDept = new Map<string, string>()
  for (const link of linksRes.data ?? []) {
    if (!link.departments) continue
    roleByDept.set(String(link.departments), String(link.role ?? ''))
  }
  for (const dept of ledDeptRes.data ?? []) {
    if (!roleByDept.has(String(dept.id))) roleByDept.set(String(dept.id), 'leader')
  }
  const deptRows = new Map<string, DepartmentRow>()
  for (const dept of [...(linkDepartments.data ?? []), ...(ledDeptRes.data ?? [])]) {
    deptRows.set(String(dept.id), dept)
  }
  const parentDepartmentByDept = new Map<string, string>()
  for (const dept of deptRows.values()) {
    if (dept.parent_department) {
      parentDepartmentByDept.set(String(dept.id), String(dept.parent_department))
    }
  }
  const departments: PositionalDepartmentAssignment[] = []
  const departmentRoleLabelSet = new Set<string>()
  let departmentHead = false
  for (const [deptId, rawRole] of roleByDept) {
    const dept = deptRows.get(deptId)
    if (!dept) continue
    if (dept.status && dept.status !== 'active') continue
    const kind: PositionScopeKind =
      String(dept.department_type ?? '') === 'group' ? 'group' : 'department'
    const roleDefs = roleCatalog[kind]
    let roleKey = departmentRoleKey(rawRole, roleDefs)
    if (String(dept.leader_person ?? '') === person && !rawRole) roleKey = 'leader'
    if (roleKey === 'leader') departmentHead = true
    const roleLabel =
      roleDefs.find((role) => role.key === roleKey)?.label ?? roleKey.replace(/_/g, ' ')
    departmentRoleLabelSet.add(roleLabel)
    const modules = (config[kind][roleKey] ?? [])
      .filter((moduleKey) => isValidPositionModule(kind, moduleKey))
      .filter((moduleKey) => moduleKey !== 'purse' || dept.funds_enabled !== false)
    if (modules.length === 0) continue
    departments.push({
      id: String(dept.id),
      name: String(dept.name ?? 'Department'),
      kind: kind as 'department' | 'group',
      role: roleKey,
      roleLabel,
      modules,
    })
  }
  // Branch ministry memberships often exist both on the parent department
  // (e.g. "Teachers") and its branch child ("Teachers — Abule Iroko"). Keep
  // only the branch-specific child module so the parent duplicate disappears
  // from Telegram and the member portal.
  const assignedDepartmentIds = new Set(departments.map((entry) => entry.id))
  const hiddenParentIds = new Set<string>()
  for (const entry of departments) {
    const parentId = parentDepartmentByDept.get(entry.id)
    if (parentId && assignedDepartmentIds.has(parentId)) hiddenParentIds.add(parentId)
  }
  const visibleDepartments = departments.filter((entry) => !hiddenParentIds.has(entry.id))
  visibleDepartments.sort((a, b) => a.name.localeCompare(b.name))

  const grants = [
    ...collectGrants(YOUTH_POSITION_MODULES, youthModules),
    ...collectGrants(OUTREACH_POSITION_MODULES, outreachModules),
    ...collectGrants(TREASURER_POSITION_MODULES, treasurerModules),
    ...collectGrants(USHER_POSITION_MODULES, usherModules),
    ...collectGrants(MINISTRY_POSITION_MODULES, ministryModules),
    ...collectGrants(MANAGEMENT_TEAM_MODULES, managementModules),
    ...collectGrants(
      DEPARTMENT_POSITION_MODULES,
      visibleDepartments.flatMap((entry) => entry.modules),
    ),
    ...(pastoralDepartmentView
      ? [
          {
            ...g('departments', 'read'),
            scope: 'own_branch' as const,
            note: 'pastoral department view',
          },
        ]
      : []),
  ]
  const deduped = new Map<string, Grant>()
  for (const grant of grants) deduped.set(`${grant.collection}:${grant.action}`, grant)

  const resolved: PositionalAccess = {
    departmentHead,
    isPastor,
    pastoralDepartmentView,
    youthRoles,
    youthRoleLabels,
    youthAreaLeader,
    youthModules,
    outreachRoles,
    outreachRoleLabels,
    outreachModules,
    treasurerRoles,
    treasurerRoleLabels,
    treasurerModules,
    treasurerScopes,
    usherRoles,
    usherRoleLabels,
    usherModules,
    ministryRoles,
    ministryRoleLabels,
    ministryModules,
    managementModules,
    departments: visibleDepartments,
    departmentRoleLabels: [...departmentRoleLabelSet].sort(),
    grants: [...deduped.values()],
  }
  accessCache.set(person, { at: Date.now(), value: resolved })
  return resolved
}
