/**
 * Identity and session shapes.
 *
 * `StaffRole` mirrors `directus_users.staff_role` (data-model §7.1). The portal
 * never branches on it in the browser: the server turns a role into a
 * capability list (see `permissions.ts`) and the UI branches on capabilities
 * only. That is data-model §13 rule 7, and it is what keeps a future swap of
 * the governance layer a deployment change rather than a UI rewrite.
 */
import { z } from 'zod'

export const STAFF_ROLES = [
  'super_admin',
  'area_admin',
  'zone_admin',
  'branch_admin',
  'registration_assistant',
  'registration_desk',
  'department_leader',
  'volunteer',
  'none',
] as const

export type StaffRole = (typeof STAFF_ROLES)[number]

export const staffRoleSchema = z.enum(STAFF_ROLES)

/** Higher privileged roles first; used to pick the primary Directus role. */
export const STAFF_ROLE_PRIORITY = [
  'super_admin',
  'area_admin',
  'zone_admin',
  'branch_admin',
  'registration_assistant',
  'registration_desk',
  'department_leader',
  'volunteer',
  'none',
] as const

/** Normalise a session user's effective staff roles (staff_roles array wins). */
export function userStaffRoles(user: {
  staffRole?: string | null
  staffRoles?: string[] | null
}): StaffRole[] {
  const raw =
    Array.isArray(user.staffRoles) && user.staffRoles.length > 0
      ? user.staffRoles
      : [user.staffRole ?? 'none']
  const cleaned = raw.map((role) => String(role ?? '').trim()).filter(Boolean)
  const unique = [...new Set(cleaned.length > 0 ? cleaned : ['none'])]
  if (unique.length > 1) {
    const withoutNone = unique.filter((role) => role !== 'none')
    if (withoutNone.length > 0) return withoutNone as StaffRole[]
  }
  return unique as StaffRole[]
}

export function userHasStaffRole(
  user: { staffRole?: string | null; staffRoles?: string[] | null },
  role: string,
): boolean {
  return userStaffRoles(user).includes(role as StaffRole)
}

export function isMemberOnlyStaffRoles(roles: readonly string[]): boolean {
  return roles.every((role) => role === 'none' || role === 'member')
}

export function primaryStaffRole(roles: readonly string[]): StaffRole {
  for (const role of STAFF_ROLE_PRIORITY) {
    if (roles.includes(role)) return role
  }
  return (roles[0] ?? 'none') as StaffRole
}

/**
 * The signed-in user as the portal needs it. Directus's own user row carries far
 * more; this is the reduced projection the server hands to the browser.
 *
 * `branchIds` and `departmentIds` come from the JSON array fields the sync Flow
 * maintains (data-model §7.1). They are included so the UI can scope a view —
 * never to authorise one. The Directus policy is the only authoritative control
 * (data-model §9).
 */
export interface PortalUser {
  id: string
  email: string
  firstName: string | null
  staffRole: StaffRole
  /** All assigned staff roles (multi-role support; primary is staffRole). */
  staffRoles?: string[]
  /** Home branch. Null for area admins. */
  branchId: string | null
  /** Multi-branch scope, maintained by the sync Flow. */
  branchIds: string[]
  /** Department scope, derived from `users_departments`. */
  departmentIds: string[]
  /** Linked person profile, when the login maps to one. */
  personId: string | null
  /**
   * Hierarchy scopes (data-model-expansion §8.5, AFC-461a). Optional so
   * sessions issued before the hierarchy lands still validate; absent
   * means "no grant at that level", never "all".
   */
  areaId?: string | null
  zoneId?: string | null
  zoneIds?: string[]
}

export const loginCredentialsSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
})
export type LoginCredentials = z.infer<typeof loginCredentialsSchema>

/**
 * Session envelope. `expiresAt` is an ISO timestamp so the client does not have
 * to agree with the server about clock units.
 */
export interface AuthSession {
  user: PortalUser
  issuedAt: string
  expiresAt: string
}

export const authSessionSchema: z.ZodType<AuthSession> = z.object({
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    firstName: z.string().nullable(),
    staffRole: staffRoleSchema,
    staffRoles: z.array(z.string()).optional(),
    branchId: z.string().uuid().nullable(),
    branchIds: z.array(z.string().uuid()),
    departmentIds: z.array(z.string().uuid()),
    personId: z.string().uuid().nullable(),
    areaId: z.string().uuid().nullable().optional(),
    zoneId: z.string().uuid().nullable().optional(),
    zoneIds: z.array(z.string().uuid()).optional(),
  }),
  issuedAt: z.string(),
  expiresAt: z.string(),
})

/** Name of the httpOnly cookie that carries the session token. */
export const SESSION_COOKIE_NAME = 'afc_session'
