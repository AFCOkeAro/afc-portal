import { DEPARTMENT_MEMBER_ROLES } from '@afc/shared'

const STANDARD_ROLE_SET = new Set(
  DEPARTMENT_MEMBER_ROLES.map((role) => role.toLowerCase()),
)

/** Normalise departments.custom_roles (JSON array) to unique trimmed names. */
export function normalizeCustomRoles(raw: unknown): string[] {
  let list: unknown[] = []
  if (Array.isArray(raw)) list = raw
  else if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) list = parsed
    } catch {
      list = []
    }
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of list) {
    const name = String(entry ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 60)
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

export function isStandardDepartmentRole(role: string): boolean {
  return STANDARD_ROLE_SET.has(role.toLowerCase())
}

/**
 * Resolve a submitted member role against the standard roles and this
 * department's configured extra roles. Null/empty means "no role".
 */
export function resolveDepartmentMemberRole(
  rawRole: string | null | undefined,
  customRolesRaw: unknown,
  globalRoleKeys: readonly string[] = [],
): string | null {
  if (rawRole === null) return null
  // Omitted role keeps the historical default (member) for API callers.
  const source = rawRole === undefined ? 'member' : rawRole
  const trimmed = String(source).trim()
  if (!trimmed) return null
  const lower = trimmed.toLowerCase()
  if (STANDARD_ROLE_SET.has(lower)) return lower
  const match = normalizeCustomRoles(customRolesRaw).find(
    (role) => role.toLowerCase() === lower,
  )
  if (match) return match
  const globalMatch = globalRoleKeys.find((role) => role.toLowerCase() === lower)
  if (globalMatch) return globalMatch.toLowerCase()
  throw createError({
    statusCode: 422,
    statusMessage: 'Choose a role configured for this department',
    data: {
      code: 'unknown_role',
      fields: {
        role: 'Choose a standard role or one configured for this department',
      },
    },
  })
}
