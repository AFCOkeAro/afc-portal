import type { CapabilitiesPayload } from '@afc/shared'

/**
 * Client-side route guard for member accounts that only have positional
 * module access (youth role / department-group role). Staff accounts are
 * never restricted here.
 */
const YOUTH_EXACT_PATH_MODULES: Record<string, string> = {
  '/youth': 'youth_profiles',
  '/youth/dashboard': 'youth_dashboard',
  '/youth/trackers': 'youth_secondary',
  '/youth/trackers/officers': 'youth_officers',
  '/youth/purse': 'youth_purse',
  '/youth/monthly-reports': 'youth_monthly_reports',
  '/youth/special-programs': 'youth_special_programs',
  '/youth/documents': 'youth_documents',
  '/youth/trackers/secondary': 'youth_secondary',
  '/youth/trackers/exams': 'youth_exams',
  '/youth/trackers/school-leavers': 'youth_school_leavers',
  '/youth/trackers/coaching': 'campus_coaching',
  '/youth/trackers/pocs': 'youth_pocs',
  '/youth/trackers/admissions': 'youth_admissions',
  '/youth/trackers/checklists': 'youth_checklists',
  '/youth/trackers/undergraduate': 'youth_undergraduate',
  '/youth/trackers/corps-member': 'youth_corps',
  '/youth/trackers/graduates': 'youth_graduates',
  '/youth/trackers/reports': 'youth_academic_reports',
  '/youth/digital-skills': 'youth_digital_skills',
  '/youth/mindshift': 'youth_mindshift',
  '/youth/book-club': 'youth_book_club',
  '/youth/campus-forum': 'youth_campus_forum',
  '/youth/careers': 'youth_careers',
  '/campus/students': 'campus_students',
  '/campus/attendance': 'campus_attendance',
  '/campus/results': 'campus_results',
  '/campus/progress': 'campus_progress',
  '/campus/timetable': 'campus_timetable',
}

export function youthModuleForPath(path: string): string | null {
  const clean = path.replace(/\/+$/, '') || '/'
  if (YOUTH_EXACT_PATH_MODULES[clean]) return YOUTH_EXACT_PATH_MODULES[clean] ?? null
  if (/^\/youth\/[^/]+$/.test(clean)) return 'youth_profiles'
  return null
}

export function positionalRouteAllowed(
  path: string,
  capabilities: Pick<
    CapabilitiesPayload,
    | 'positionalOnly'
    | 'youthModules'
    | 'departmentModules'
    | 'pastoralDepartmentView'
    | 'positionalPaths'
  >,
): boolean {
  if (!capabilities.positionalOnly) return true
  const clean = path.replace(/\/+$/, '') || '/'
  const youthModule = youthModuleForPath(clean)
  if (youthModule) {
    return (capabilities.youthModules ?? []).includes(youthModule)
  }
  if (clean === '/departments') {
    return (
      capabilities.pastoralDepartmentView === true ||
      Object.values(capabilities.departmentModules ?? {}).some(
        (modules) => modules.length > 0,
      )
    )
  }
  const deptMatch = /^\/departments\/([^/]+)/.exec(clean)
  if (deptMatch?.[1]) {
    return (
      capabilities.pastoralDepartmentView === true ||
      (capabilities.departmentModules?.[deptMatch[1]] ?? []).length > 0
    )
  }
  const permittedPaths = capabilities.positionalPaths ?? []
  if (
    permittedPaths.some((allowed) => {
      const base = allowed.split('?')[0] ?? '/'
      return clean === base || clean.startsWith(`${base}/`)
    })
  ) {
    return true
  }
  if (clean === '/member' || clean === '/member/profile' || clean === '/no-access') {
    return true
  }
  return false
}
