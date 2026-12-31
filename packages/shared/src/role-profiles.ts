import type { PermissionAction } from './permissions'

/**
 * Church role profile templates (batch 63).
 *
 * The first approved template set from the restructure blueprint. Role
 * profiles sit above the existing enforcement: custom-role templates create
 * a dedicated Directus role + portal policy, while structural/positional
 * templates point to the existing owning register (branch pastor pointer,
 * youth officers, department/group leaders, event organisers) so those
 * assignments stay live and scoped in one place.
 */
export type RoleProfileKind =
  | 'branch_pastor'
  | 'custom_role'
  | 'youth_officer'
  | 'department_head'
  | 'group_leader'
  | 'event_organiser'

export type RoleProfileScope =
  'branch' | 'zone' | 'area' | 'department' | 'group' | 'event'

export interface RoleProfileTemplate {
  key: string
  label: string
  kind: RoleProfileKind
  default_scope: RoleProfileScope
  description: string
  modules: readonly string[]
  /** Custom-role templates only: role name created/assigned by the portal. */
  role_name?: string
  collections?: readonly string[]
  actions?: readonly PermissionAction[]
  /** Where structural/positional templates are assigned in the existing UI. */
  assign_href: string
  assign_label: string
}

export const ROLE_PROFILE_TEMPLATES: readonly RoleProfileTemplate[] = [
  {
    key: 'branch_pastor',
    label: 'Branch Pastor',
    kind: 'branch_pastor',
    default_scope: 'branch',
    description:
      'Structural pastoral office. Scope and visibility come from the branch pastor pointer (hierarchy leadership), branch-only; never widened by staff modules.',
    modules: ['Leadership view', 'Church Office', 'Reports', 'Sunday School'],
    assign_href: '/churches',
    assign_label: 'Assign on branch profile',
  },
  {
    key: 'branch_secretary',
    label: 'Branch Secretary',
    kind: 'custom_role',
    default_scope: 'branch',
    description:
      'Branch records and office administration — minutes, leave, tasks, transfers, people, events and Sunday School coordination, without finance.',
    modules: [
      'Church Office',
      'People',
      'Events',
      'Sunday School',
      'Reports',
      'AVS weekly reports',
    ],
    role_name: 'profile_branch_secretary',
    collections: [
      'office_minutes',
      'minutes_attendees',
      'office_minute_events',
      'leave_requests',
      'leave_balances',
      'tasks',
      'task_events',
      'transfers',
      'transfer_events',
      'branches',
      'people',
      'people_departments',
      'sunday_school_classes',
      'sunday_school_registers',
      'sunday_school_enrolments',
      'attendance_sessions',
      'attendance_sheets',
      'attendance_counts',
      'attendance_records',
      'blessings',
      'visitors',
      'zones',
      'areas',
      'events',
      'announcements',
      'custom_forms',
      'outreach_locations',
      'outreach_location_secretaries',
      'outreach_weekly_reports',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/roles',
    assign_label: 'Assign holder below',
  },
  {
    key: 'treasurer',
    label: 'Treasurer / Financial Secretary',
    kind: 'custom_role',
    default_scope: 'branch',
    description:
      'Branch finance capture, returns, event budgets/expenses/income/settlements and finance reports. No people or communications administration.',
    modules: ['Finance', 'Event Finance', 'Reports'],
    role_name: 'profile_treasurer',
    collections: [
      'branch_financial_records',
      'weca_returns',
      'weca_return_formulas',
      'finance_accounts',
      'finance_weekly_remittances',
      'finance_monthly_statements',
      'finance_inflows',
      'finance_expenses',
      'finance_transfers',
      'finance_branch_settings',
      'finance_budgets',
      'finance_budget_lines',
      'event_expenses',
      'event_budgets',
      'expense_categories',
      'finance_account_codes',
      'event_income',
      'event_settlements',
      'event_fund_allocations',
      'branches',
      'events',
      'people',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/roles',
    assign_label: 'Assign holder below',
  },
  {
    key: 'branch_treasurer',
    label: 'Branch Treasurer',
    kind: 'custom_role',
    default_scope: 'branch',
    description:
      'Branch treasurer in the church profile: weekly remittances, automatic monthly summary, expenses and cash/bank controls, budgets and chart.',
    modules: [
      'Finance Dashboard',
      'Weekly Remittances',
      'Monthly Summary',
      'Expenses',
      'Budgets',
    ],
    role_name: 'profile_branch_treasurer',
    collections: [
      'branch_financial_records',
      'weca_return_formulas',
      'finance_accounts',
      'finance_weekly_remittances',
      'finance_inflows',
      'finance_expenses',
      'finance_transfers',
      'finance_branch_settings',
      'finance_budgets',
      'finance_budget_lines',
      'branches',
      'people',
    ],
    actions: ['read', 'create', 'update', 'delete'],
    assign_href: '/admin/role-modules',
    assign_label: 'Tick role modules (Treasurer roles)',
  },
  {
    key: 'zone_treasurer',
    label: 'Zone Treasurer',
    kind: 'custom_role',
    default_scope: 'zone',
    description:
      'Zone treasurer: reviews branch weekly remittances and submission chart, approves delayed past-week lodging, and consolidates zone summaries/budgets.',
    modules: [
      'Finance Dashboard',
      'Weekly Remittances',
      'Submission Chart',
      'Late Approval',
      'Monthly Summary',
      'Budgets',
    ],
    role_name: 'profile_zone_treasurer',
    collections: [
      'branch_financial_records',
      'weca_return_formulas',
      'finance_accounts',
      'finance_weekly_remittances',
      'finance_inflows',
      'finance_expenses',
      'finance_transfers',
      'finance_branch_settings',
      'finance_budgets',
      'finance_budget_lines',
      'branches',
      'zones',
      'people',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/role-modules',
    assign_label: 'Tick role modules (Treasurer roles)',
  },
  {
    key: 'area_treasurer',
    label: 'Area Treasurer',
    kind: 'custom_role',
    default_scope: 'area',
    description:
      'Area treasurer: area-wide branch/zone monthly summaries and XLSX workbooks, expenses/cash controls, budgets, late approvals and allowances.',
    modules: [
      'Finance Dashboard',
      'Weekly Remittances',
      'Monthly Summary',
      'Expenses',
      'Budgets',
      'Allowances',
      'Chart',
    ],
    role_name: 'profile_area_treasurer',
    collections: [
      'branch_financial_records',
      'weca_return_formulas',
      'finance_accounts',
      'finance_weekly_remittances',
      'finance_inflows',
      'finance_expenses',
      'finance_transfers',
      'finance_branch_settings',
      'finance_budgets',
      'finance_budget_lines',
      'finance_allowances',
      'branches',
      'zones',
      'areas',
      'people',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/role-modules',
    assign_label: 'Tick role modules (Treasurer roles)',
  },
  {
    key: 'usher_leader',
    label: 'Usher Leader',
    kind: 'custom_role',
    default_scope: 'branch',
    description:
      'Weekly attendance sheets, special programmes and usher/newcomer follow-up support for one branch. No finance or admin modules.',
    modules: ['Weekly attendance', 'Special programmes', 'Reports'],
    role_name: 'profile_usher_leader',
    collections: [
      'attendance_sessions',
      'attendance_sheets',
      'attendance_records',
      'attendance_counts',
      'service_type_definitions',
      'branches',
      'people',
      'visitors',
      'visitor_follow_ups',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/roles',
    assign_label: 'Assign holder below',
  },
  {
    key: 'sunday_school_superintendent',
    label: 'Sunday School Superintendent',
    kind: 'custom_role',
    default_scope: 'branch',
    description:
      'Sunday School classes, enrolment, weekly registers, Weekly Teaching Roster, Teachers Conference, attendance and Sunday School reports.',
    modules: [
      'Sunday School',
      'Weekly Teaching Roster',
      "Teacher's Conference",
      'Reports',
    ],
    role_name: 'profile_sunday_school_superintendent',
    collections: [
      'sunday_school_classes',
      'sunday_school_registers',
      'sunday_school_attendance',
      'sunday_school_enrolments',
      'attendance_sessions',
      'attendance_sheets',
      'attendance_records',
      'attendance_counts',
      'service_type_definitions',
      'branches',
      'departments',
      'people',
      'blessings',
      'blessing_events',
      'blessing_recipients',
      'sunday_services',
      'service_assignments',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/roles',
    assign_label: 'Assign holder below',
  },
  {
    key: 'youth_leader_officer',
    label: 'Youth Leader / Officer',
    kind: 'youth_officer',
    default_scope: 'branch',
    description:
      'Youth office assigned on the Youth Officers register; module access comes from the configured Youth role modules, and active youth officers get scoped Youth access automatically.',
    modules: ['Youth profiles', 'Trackers', 'Campus Fellowship', 'Role modules (Youth)'],
    assign_href: '/youth/trackers/officers',
    assign_label: 'Assign on Youth Officers',
  },
  {
    key: 'welfare_officer',
    label: 'Welfare Officer',
    kind: 'custom_role',
    default_scope: 'branch',
    description:
      'Newcomers, follow-up, welfare cases, contributions and celebrations for one branch. Separate from Outreach & AVS.',
    modules: ['Newcomers', 'Follow-up', 'Welfare cases', 'Celebrations', 'Reports'],
    role_name: 'profile_welfare_officer',
    collections: [
      'visitors',
      'visitor_follow_ups',
      'visitor_journey_stages',
      'visitor_journey_transitions',
      'welfare_cases',
      'welfare_contributions',
      'welfare_case_events',
      'celebrations',
      'celebration_events',
      'people',
      'households',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/roles',
    assign_label: 'Assign holder below',
  },
  {
    key: 'outreach_avs_secretary',
    label: 'Outreach / AVS Secretary',
    kind: 'custom_role',
    default_scope: 'branch',
    description:
      'Standalone Outreach & AVS register — mission fields/locations, outreach list and secretary assignments. Does not inherit Welfare permissions.',
    modules: [
      'AVS locations',
      'Outreach list',
      'Secretaries',
      'Weekly reports',
      'Reports',
    ],
    role_name: 'profile_outreach_secretary',
    collections: [
      'outreach_locations',
      'outreach_location_secretaries',
      'outreach_weekly_reports',
      'people',
      'branches',
    ],
    actions: ['read', 'create', 'update'],
    assign_href: '/admin/roles',
    assign_label: 'Assign holder below',
  },
  {
    key: 'department_head',
    label: 'Department Head',
    kind: 'department_head',
    default_scope: 'department',
    description:
      'Department workspace head assigned on the department leader pointer/membership; module access follows Role modules → Department roles and stays department-scoped.',
    modules: ['Department workspace', 'Members', 'Purse (if enabled)', 'Announcements'],
    assign_href: '/departments',
    assign_label: 'Assign on Departments',
  },
  {
    key: 'group_leader',
    label: 'Group Leader',
    kind: 'group_leader',
    default_scope: 'group',
    description:
      'Group workspace leader assigned on the group leader pointer/membership; module access follows Role modules → Group roles and stays group-scoped.',
    modules: ['Group workspace', 'Members', 'Purse (if enabled)', 'Announcements'],
    assign_href: '/departments',
    assign_label: 'Assign on Departments & Groups',
  },
  {
    key: 'event_organiser',
    label: 'Event Organiser',
    kind: 'event_organiser',
    default_scope: 'event',
    description:
      'Event-scoped collaborator assigned on the event Organisers tab with explicit areas (read-only or read/write), including Event Drive when granted.',
    modules: ['Assigned event areas', 'Event Drive (if granted)', 'Event reports'],
    assign_href: '/events',
    assign_label: 'Assign on Event Organisers tab',
  },
]

export function roleProfileTemplate(key: string): RoleProfileTemplate | undefined {
  return ROLE_PROFILE_TEMPLATES.find((template) => template.key === key)
}

export const ROLE_PROFILE_KIND_LABELS: Record<RoleProfileKind, string> = {
  branch_pastor: 'Leadership pointer',
  custom_role: 'Role profile',
  youth_officer: 'Youth office',
  department_head: 'Department membership',
  group_leader: 'Group membership',
  event_organiser: 'Event collaborator',
}
