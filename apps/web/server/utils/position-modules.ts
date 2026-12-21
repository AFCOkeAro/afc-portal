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

export type PositionScopeKind = 'youth' | 'department' | 'group'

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
    grants: [
      g('departments', 'read'),
      g('departments', 'create'),
      g('departments', 'update'),
      g('people', 'read'),
    ],
  },
  {
    key: 'guides',
    label: 'Guides',
    description: 'Department or group guides',
    icon: 'i-lucide-book-open',
    grants: [g('departments', 'read'), g('departments', 'update'), g('people', 'read')],
  },
]

export const POSITION_ROLE_CATALOG: Record<PositionScopeKind, PositionRoleDef[]> = {
  youth: [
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
}

const YOUTH_ALL_KEYS = YOUTH_POSITION_MODULES.map((module) => module.key)
const DEPT_ALL_KEYS = DEPARTMENT_POSITION_MODULES.map((module) => module.key)

export const POSITION_DEFAULT_MODULES: Record<
  PositionScopeKind,
  Record<string, string[]>
> = {
  youth: {
    youth_leader: [...YOUTH_ALL_KEYS],
    secretary: [
      'youth_dashboard',
      'youth_profiles',
      'youth_officers',
      'youth_purse',
      'youth_monthly_reports',
      'youth_special_programs',
      'youth_documents',
      'youth_secondary',
      'youth_exams',
      'youth_school_leavers',
      'youth_pocs',
      'youth_admissions',
      'youth_checklists',
      'youth_undergraduate',
      'youth_corps',
      'youth_graduates',
      'youth_academic_reports',
      'youth_digital_skills',
      'youth_mindshift',
      'youth_book_club',
      'youth_campus_forum',
      'youth_careers',
      'campus_students',
      'campus_results',
    ],
    care_empowerment: [
      'youth_dashboard',
      'youth_profiles',
      'youth_pocs',
      'youth_monthly_reports',
      'youth_special_programs',
      'youth_documents',
      'youth_secondary',
      'youth_school_leavers',
      'youth_admissions',
      'youth_checklists',
      'youth_undergraduate',
      'youth_graduates',
      'youth_digital_skills',
      'youth_mindshift',
      'youth_book_club',
      'youth_campus_forum',
      'youth_careers',
      'campus_students',
    ],
    pocs: [
      'youth_dashboard',
      'youth_profiles',
      'youth_pocs',
      'youth_secondary',
      'youth_exams',
      'youth_school_leavers',
      'youth_admissions',
      'youth_checklists',
      'youth_undergraduate',
      'youth_corps',
      'youth_graduates',
      'youth_academic_reports',
      'campus_students',
    ],
  },
  department: {
    leader: [...DEPT_ALL_KEYS],
    assistant: ['overview', 'members', 'celebrations', 'announcements', 'guides'],
    treasurer: ['overview', 'members', 'celebrations', 'purse'],
    secretary: [...DEPT_ALL_KEYS],
    member: ['overview', 'members', 'celebrations'],
  },
  group: {
    leader: [...DEPT_ALL_KEYS],
    assistant: ['overview', 'members', 'celebrations', 'announcements', 'guides'],
    treasurer: ['overview', 'members', 'celebrations', 'purse'],
    secretary: [...DEPT_ALL_KEYS],
    member: ['overview', 'members', 'celebrations'],
  },
}

export function positionModulesFor(
  kind: PositionScopeKind,
): readonly PositionModuleDef[] {
  return kind === 'youth' ? YOUTH_POSITION_MODULES : DEPARTMENT_POSITION_MODULES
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
      if (!['youth', 'department', 'group'].includes(kind)) continue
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

export interface PositionalDepartmentAssignment {
  id: string
  name: string
  kind: 'department' | 'group'
  role: string
  roleLabel: string
  modules: string[]
}

export interface PositionalAccess {
  youthRoles: string[]
  youthRoleLabels: string[]
  youthAreaLeader: boolean
  youthModules: string[]
  departments: PositionalDepartmentAssignment[]
  grants: Grant[]
  scopeBranchIds: string[]
}

const EMPTY_ACCESS: PositionalAccess = {
  youthRoles: [],
  youthRoleLabels: [],
  youthAreaLeader: false,
  youthModules: [],
  departments: [],
  grants: [],
  scopeBranchIds: [],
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
  leader_person?: string | null
  funds_enabled?: boolean | null
  status?: string | null
}

/**
 * Resolve a linked person's positional module access from youth officer/POC
 * rows and active department/group memberships. Area youth leaders and area
 * overseers always receive every Youth module.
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
  const config = await loadPositionModuleConfig(event, token)
  const [officersRes, pocsRes, linksRes, ledDeptRes, areaRes] = await Promise.all([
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
          'id,name,department_type,branch,zone,area,leader_person,funds_enabled,status',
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
              'id,name,department_type,branch,zone,area,leader_person,funds_enabled,status',
            limit: linkDeptIds.length,
          },
        }).catch(() => ({ data: [] as DepartmentRow[] }))
      : { data: [] as DepartmentRow[] }

  const officerRows = officersRes.data ?? []
  const youthRoleSet = new Set<string>()
  for (const officer of officerRows) {
    const role = normalizeRoleKey(officer.role)
    if (role === 'youth_leader' || role === 'youth_head') youthRoleSet.add('youth_leader')
    else if (role === 'secretary') youthRoleSet.add('secretary')
    else if (role === 'care_empowerment' || role === 'c_e' || role === 'ce')
      youthRoleSet.add('care_empowerment')
  }
  if ((pocsRes.data ?? []).length > 0) youthRoleSet.add('pocs')
  const youthRoles = [...youthRoleSet]
  const youthRoleLabels = POSITION_ROLE_CATALOG.youth
    .filter((role) => youthRoleSet.has(role.key))
    .map((role) => role.label)
  const youthAreaLeader =
    officerRows.some((row) => String(row.scope_level ?? '') === 'area') ||
    (areaRes.data ?? []).length > 0
  const youthModules = youthAreaLeader
    ? [...YOUTH_ALL_KEYS]
    : [
        ...new Set(
          youthRoles.flatMap((roleKey) =>
            (
              config.youth[roleKey] ??
              POSITION_DEFAULT_MODULES.youth[roleKey] ??
              []
            ).filter((moduleKey) => isValidPositionModule('youth', moduleKey)),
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
  const departments: PositionalDepartmentAssignment[] = []
  for (const [deptId, rawRole] of roleByDept) {
    const dept = deptRows.get(deptId)
    if (!dept) continue
    if (dept.status && dept.status !== 'active') continue
    const kind: PositionScopeKind =
      String(dept.department_type ?? '') === 'group' ? 'group' : 'department'
    const roleDefs = POSITION_ROLE_CATALOG[kind]
    let roleKey = departmentRoleKey(rawRole, roleDefs)
    if (String(dept.leader_person ?? '') === person && !rawRole) roleKey = 'leader'
    const modules = (
      config[kind][roleKey] ??
      POSITION_DEFAULT_MODULES[kind][roleKey] ??
      POSITION_DEFAULT_MODULES[kind].member ??
      []
    )
      .filter((moduleKey) => isValidPositionModule(kind, moduleKey))
      .filter((moduleKey) => moduleKey !== 'purse' || dept.funds_enabled !== false)
    if (modules.length === 0) continue
    const roleLabel =
      roleDefs.find((role) => role.key === roleKey)?.label ?? roleKey.replace(/_/g, ' ')
    departments.push({
      id: String(dept.id),
      name: String(dept.name ?? 'Department'),
      kind: kind as 'department' | 'group',
      role: roleKey,
      roleLabel,
      modules,
    })
  }
  departments.sort((a, b) => a.name.localeCompare(b.name))

  const grants = [
    ...collectGrants(YOUTH_POSITION_MODULES, youthModules),
    ...collectGrants(
      DEPARTMENT_POSITION_MODULES,
      departments.flatMap((entry) => entry.modules),
    ),
  ]
  const deduped = new Map<string, Grant>()
  for (const grant of grants) deduped.set(`${grant.collection}:${grant.action}`, grant)

  // Scope: include branches under any assigned department/group placement so
  // a leader/member can open their own workspace even if it is not their home
  // branch. (Home branch hints still cover ordinary members.)
  const scopeBranchIds = new Set<string>()
  const placementDepts = departments
    .map((entry) => deptRows.get(entry.id))
    .filter((row): row is DepartmentRow => Boolean(row))
  const needsBranchLookup = placementDepts.some((dept) => dept.zone || dept.area)
  if (needsBranchLookup) {
    const branchRows = await directusFetch<{
      data: Array<{ id: string; zone?: string | null; area?: string | null }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: { fields: 'id,zone,area', limit: -1 },
    }).catch(() => ({
      data: [] as Array<{ id: string; zone?: string | null; area?: string | null }>,
    }))
    for (const dept of placementDepts) {
      for (const branch of branchRows.data ?? []) {
        if (dept.branch && String(branch.id) === String(dept.branch)) {
          scopeBranchIds.add(String(branch.id))
        } else if (dept.zone && String(branch.zone ?? '') === String(dept.zone)) {
          scopeBranchIds.add(String(branch.id))
        } else if (dept.area && String(branch.area ?? '') === String(dept.area)) {
          scopeBranchIds.add(String(branch.id))
        }
      }
    }
  } else {
    for (const dept of placementDepts) {
      if (dept.branch) scopeBranchIds.add(String(dept.branch))
    }
  }

  const resolved: PositionalAccess = {
    youthRoles,
    youthRoleLabels,
    youthAreaLeader,
    youthModules,
    departments,
    grants: [...deduped.values()],
    scopeBranchIds: [...scopeBranchIds],
  }
  accessCache.set(person, { at: Date.now(), value: resolved })
  return resolved
}
