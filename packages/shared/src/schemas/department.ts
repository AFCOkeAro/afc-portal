/**
 * Departments and their membership junction.
 *
 * Department rows are board-shaped data (data-model §2.2): the slice builds
 * the staff list, the per-department member view and member link/unlink, but
 * no create/edit form for departments themselves — that stays a board action.
 * Membership is the `people_departments` junction (§2.4): one row per
 * (person, department), unique on the pair, with a `role` and a `status`.
 * A member may have no role (null); additional per-department roles are
 * configured in departments.custom_roles (0239) and validated in the route.
 *
 * Unlink sets the junction row to `inactive` rather than deleting it, so the
 * assignment history survives. Re-linking the same person reactivates the row
 * instead of violating the unique pair index.
 *
 * Group creation (AFC-758) is the one staff-writable department path: only
 * department_type 'group' may be created through the API, and only
 * area-scoped (branch null + area set, the Groups 1-4 precedent). All other
 * department types stay board-managed and are refused with a named code.
 */
import { z } from 'zod'
import { uuidSchema } from './common'

export const DEPARTMENT_MEMBER_ROLES = [
  'member',
  'leader',
  'assistant',
  'treasurer',
  'secretary',
] as const

/** Human labels for the shared member roles + the explicit no-role option. */
export const DEPARTMENT_MEMBER_ROLE_LABELS: Record<string, string> = {
  leader: 'Leader',
  assistant: 'Assistant',
  treasurer: 'Treasurer',
  secretary: 'Secretary',
  member: 'Member',
}

/** Board-managed ministry types from data-model §2.2. Ministries are created
 *  once by the area team and then edited freely in the app (name,
 *  description, status, leader) — placement (branch/zone/area) and type
 *  never move through the app. */
export const DEPARTMENT_MINISTRY_TYPES = [
  'worship',
  'welfare',
  'outreach',
  'children',
  'media',
  'ushering',
  'admin',
  'teens',
  'youth',
] as const

/**
 * Link a person into a department. The department id comes from the route;
 * the body names the person and optionally the junction role. Unlink accepts
 * the same shape minus the role.
 */
export const departmentMemberLinkSchema = z.object({
  person: uuidSchema,
  /** Free role string validated against standard + department.custom_roles;
   *  null (or omitted) means the member has no role. */
  role: z.string().trim().max(60).nullable().optional(),
  /** Area-level department links may name the lower-level (branch/zone)
   *  department the person also belongs to (batch 75). */
  lower_department: uuidSchema.nullable().optional(),
})
export type DepartmentMemberLink = z.infer<typeof departmentMemberLinkSchema>

export const departmentMemberUnlinkSchema = z.object({
  person: uuidSchema,
})
export type DepartmentMemberUnlink = z.infer<typeof departmentMemberUnlinkSchema>

/**
 * Create a group (AFC-758). Staff may create groups only: any other
 * department_type is refused by the route, and area scope (branch null
 * with an area) is required. The leader, when given, is linked as a
 * junction leader row in the same request.
 */
export const departmentGroupCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name the group').max(200),
  /** Branch-based group (Dec 2026): branch xor zone xor area placement. */
  branch: uuidSchema.nullable().optional(),
  zone: uuidSchema.nullable().optional(),
  code: z
    .string()
    .trim()
    .min(1, 'Give the group a code')
    .max(40)
    .regex(/^[A-Z0-9][A-Z0-9-]*$/, 'Code uses capitals, digits and dashes'),
  department_type: z.literal('group'),
  parent_department: uuidSchema.nullable().optional(),
  area: uuidSchema.nullable().optional(),
  description: z.string().trim().max(2000).optional(),
  leader_person: uuidSchema.optional(),
})
export type DepartmentGroupCreate = z.infer<typeof departmentGroupCreateSchema>

/** Create a ministry unit (board-shaped types, app-editable after).
 *  Branch-set or area-wide (branch null); the area team seeds the five
 *  ministry units (Teacher, Usher, AVS, Minister, Chorister) once. */
export const departmentMinistryCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name the ministry').max(200),
  parent_department: uuidSchema.nullable().optional(),
  code: z
    .string()
    .trim()
    .min(1, 'Give the ministry a code')
    .max(40)
    .regex(/^[A-Z0-9][A-Z0-9-]*$/, 'Code uses capitals, digits and dashes'),
  department_type: z.enum(DEPARTMENT_MINISTRY_TYPES),
  branch: uuidSchema.nullable().optional(),
  zone: uuidSchema.nullable().optional(),
  area: uuidSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  leader_person: uuidSchema.optional(),
})
export type DepartmentMinistryCreate = z.infer<typeof departmentMinistryCreateSchema>

/**
 * Edit a group or ministry (AFC-758, category editing Dec 2026).
 * Name/code/description/status/leader/category editable — scope
 * placement (branch/zone/area) never moves through the app.
 */
export const departmentGroupPatchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  /** Placement editing (Dec 2026): branch null = area/zone-wide. */
  branch: uuidSchema.nullable().optional(),
  zone: uuidSchema.nullable().optional(),
  area: uuidSchema.nullable().optional(),
  parent_department: uuidSchema.nullable().optional(),
  department_type: z.enum(['group', ...DEPARTMENT_MINISTRY_TYPES]).optional(),
  code: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Z0-9][A-Z0-9-]*$/, 'Code uses capitals, digits and dashes')
    .optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  leader_person: uuidSchema.nullable().optional(),
  leader_acting: z.boolean().optional(),
  funds_enabled: z.boolean().optional(),
  /** Additional role names configured for this department (0239). */
  custom_roles: z.array(z.string().trim().min(1).max(60)).max(60).optional(),
})
export type DepartmentGroupPatch = z.infer<typeof departmentGroupPatchSchema>

/** Archive (soft-delete) a department: status flip only. Rows never delete. */
export const departmentArchiveSchema = z.object({
  reason: z.string().trim().max(500).optional(),
})
export type DepartmentArchive = z.infer<typeof departmentArchiveSchema>

/**
 * Create a department guide (AFC-800, parent AFC-759). Guides are
 * instructional rows owned by one department, ordered by
 * (sort_order, id). The writer gate lives in the route: departments
 * update grant OR an active leader link on the department. Editable
 * through the app: title/body/sort_order only — placement (department)
 * never moves, and there is no DELETE path (retention posture).
 */
export const departmentGuideCreateSchema = z.object({
  title: z.string().trim().min(1, 'Name the guide').max(200),
  body: z.string().trim().max(20000).default(''),
  sort_order: z.number().int().min(0).max(9999).default(0),
})
export type DepartmentGuideCreate = z.infer<typeof departmentGuideCreateSchema>

/**
 * Edit a department guide (AFC-800). Title/body/sort_order only.
 */
export const departmentGuidePatchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().max(20000).optional(),
  sort_order: z.number().int().min(0).max(9999).optional(),
})
export type DepartmentGuidePatch = z.infer<typeof departmentGuidePatchSchema>
