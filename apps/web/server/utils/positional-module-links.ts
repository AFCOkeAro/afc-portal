import {
  MANAGEMENT_TEAM_MODULES,
  MINISTRY_POSITION_MODULES,
  OUTREACH_POSITION_MODULES,
  TREASURER_POSITION_MODULES,
  USHER_POSITION_MODULES,
  YOUTH_POSITION_MODULES,
  type PositionModuleDef,
  type PositionalAccess,
} from './position-modules'

export interface PositionalModuleLink {
  key: string
  label: string
  description: string
  icon: string
  group: string
  to: string
}

const YOUTH_ROUTES: Record<string, string> = {
  youth_dashboard: '/youth/dashboard',
  youth_profiles: '/youth',
  youth_officers: '/youth/trackers/officers',
  youth_purse: '/youth/purse',
  youth_monthly_reports: '/youth/monthly-reports',
  youth_special_programs: '/youth/special-programs',
  youth_documents: '/youth/documents',
  youth_secondary: '/youth/trackers/secondary',
  youth_exams: '/youth/trackers/exams',
  youth_school_leavers: '/youth/trackers/school-leavers',
  youth_pocs: '/youth/trackers/pocs',
  youth_admissions: '/youth/trackers/admissions',
  youth_checklists: '/youth/trackers/checklists',
  youth_undergraduate: '/youth/trackers/undergraduate',
  youth_corps: '/youth/trackers/corps-member',
  youth_graduates: '/youth/trackers/graduates',
  youth_academic_reports: '/youth/trackers/reports',
  youth_digital_skills: '/youth/digital-skills',
  youth_mindshift: '/youth/mindshift',
  youth_book_club: '/youth/book-club',
  youth_campus_forum: '/youth/campus-forum',
  youth_careers: '/youth/careers',
  campus_coaching: '/youth/trackers/coaching',
  campus_students: '/campus/students',
  campus_attendance: '/campus/attendance',
  campus_results: '/campus/results',
  campus_progress: '/campus/progress',
  campus_timetable: '/campus/timetable',
}

const OUTREACH_ROUTES: Record<string, string> = {
  outreach_dashboard: '/outreach/dashboard',
  outreach_locations: '/avs?tab=locations',
  outreach_secretaries: '/avs?tab=secretaries',
  outreach_quarterly: '/avs?tab=quarterly',
}

const TREASURER_ROUTES: Record<string, string> = {
  finance_dashboard: '/finance?tab=dashboard',
  finance_weekly: '/finance?tab=weekly',
  finance_summary: '/finance?tab=statements',
  finance_expenses: '/finance?tab=expenses',
  finance_budgets: '/finance?tab=budgets',
  finance_chart: '/finance?tab=chart',
  finance_late_approval: '/finance?tab=weekly',
  finance_intervention: '/finance?tab=branch-settings',
}

const USHER_ROUTES: Record<string, string> = {
  weekly_attendance: '/attendance/weekly',
  special_programmes: '/attendance/weekly?kind=special',
  reports: '/reports/attendance',
}

const MINISTRY_ROUTES: Record<string, string> = {
  reports: '/reports',
}

const MANAGEMENT_ROUTES: Record<string, string> = {
  finance: '/finance',
  reports: '/reports',
  attendance: '/attendance',
  people: '/people/dashboard',
  events: '/events',
  sunday_school: '/sunday-school',
}

function linksFor(
  definitions: readonly PositionModuleDef[],
  moduleKeys: readonly string[],
  routes: Record<string, string>,
  group: string,
): PositionalModuleLink[] {
  const selected = new Set(moduleKeys)
  const links: PositionalModuleLink[] = []
  for (const definition of definitions) {
    const to = routes[definition.key]
    if (!to || !selected.has(definition.key)) continue
    links.push({
      key: definition.key,
      label: definition.label,
      description: definition.description,
      icon: definition.icon,
      group,
      to,
    })
  }
  return links
}

export function positionalModuleLinks(access: PositionalAccess): PositionalModuleLink[] {
  const all = [
    ...linksFor(YOUTH_POSITION_MODULES, access.youthModules, YOUTH_ROUTES, 'Youth'),
    ...linksFor(
      OUTREACH_POSITION_MODULES,
      access.outreachModules,
      OUTREACH_ROUTES,
      'Outreach & AVS',
    ),
    ...linksFor(
      TREASURER_POSITION_MODULES,
      access.treasurerModules,
      TREASURER_ROUTES,
      'Finance',
    ),
    ...linksFor(USHER_POSITION_MODULES, access.usherModules, USHER_ROUTES, 'Attendance'),
    ...linksFor(
      MINISTRY_POSITION_MODULES,
      access.ministryModules,
      MINISTRY_ROUTES,
      'Reports',
    ),
    ...linksFor(
      MANAGEMENT_TEAM_MODULES,
      access.managementModules,
      MANAGEMENT_ROUTES,
      'Ministry team',
    ),
  ]
  const seen = new Set<string>()
  return all.filter((link) => {
    if (seen.has(link.to)) return false
    seen.add(link.to)
    return true
  })
}

export function positionalRoleLabels(access: PositionalAccess): string[] {
  return [
    ...new Set([
      ...access.youthRoleLabels,
      ...access.outreachRoleLabels,
      ...access.treasurerRoleLabels,
      ...access.usherRoleLabels,
      ...access.ministryRoleLabels,
      ...access.departmentRoleLabels,
      ...(access.managementModules.length > 0 ? ['Management team'] : []),
    ]),
  ]
}
